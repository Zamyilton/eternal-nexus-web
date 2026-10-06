// Aetheria hub room: the capital, shared by up to MAX_LEGENDS Legends.
//
// - Players join with their Firebase ID token; the server verifies it and loads
//   their Legend (name, class, look) from Firestore.
// - On first join the server pays the one-time starting Nexium (canon "Initial
//   Spawn"); existing Legends get it the same way, once.
// - Positions are shared through the room state. The server checks every move:
//   no faster than sprinting, no higher than a jump, no longer in the air than
//   a jump lasts (no flying), and never through the town's walls.
// - Chat goes through the server only: length and rate limits, links refused,
//   emails and phone numbers masked, word list filtered (chat/). Players can
//   report a line; reports are saved for moderators. Lines are never shown
//   between Legends who blocked each other.
// - Whispers, party chat, invites and blocks go through the social hub
//   (social/), which works across rooms. The party leader starts the party's
//   Terra run from here, at the Portal Gate.
// - Learning skills, buying items and equipping gear are requests the server
//   checks (class lock, standing next to the right NPC, enough Nexium) and
//   saves in a Firestore transaction. The client never writes any of it.

import { CloseCode, Room, matchMaker, type AuthContext, type Client } from "@colyseus/core";
import { schema, t, type SchemaType } from "@colyseus/schema";
import {
  ADMIN_MESSAGES,
  BUILT_FLOORS,
  GEAR,
  GROWTH_MESSAGES,
  HUB_MESSAGES,
  INTERACT_RADIUS,
  ITEMS,
  MATERIALS,
  NPCS,
  NPC_TALK_MESSAGES,
  REQUEST_ID_PATTERN,
  SKILLS,
  SOCIAL_MESSAGES,
  aetheriaTown,
  buildOf,
  gearLookOf,
  isWalkable,
  maxVitals,
  partyStartFloors,
  visitSpot,
  type AdminFloorRequest,
  type AdminGrantRequest,
  type AdminKitRequest,
  type AllocateRequest,
  type BuyGearRequest,
  type PanelMessage,
  type PeekRequest,
  type PeekResponse,
  type ReallocateRequest,
  type SellRequest,
  type UpgradeRequest,
  type BuyItemRequest,
  type ChatResponse,
  type ChatSendRequest,
  type ClassId,
  type EquipRequest,
  type HubJoinOptions,
  type HubResponse,
  type LearnSkillRequest,
  type MoveMessage,
  type NpcId,
  type NpcTalkRequest,
  type NpcTalkResponse,
  type PartyRunRequest,
  type TerraJoinOptions,
  type PartyTravelMessage,
  type ProgressDoc,
  type ReportRequest,
  type ReportResponse,
  type SnapMessage,
  type SocialResponse,
  type TravelRequest,
  type WelcomeMessage,
  SKY_MESSAGES,
} from "@eternal-nexus/shared";
import { grantDetails, grantNexium, registerAdminAccountHandlers, runAdmin, testKit } from "../admin/tools";
import { trackMissions } from "../missions";
import { buyItem, grantStartingNexium, learnSkill, markControlsSeen, readOnly } from "../economy/rules";
import { allocatePoints, buyGear, equipGear, grantLevels, reallocatePoints, sellToMarket, upgradeGear } from "../economy/growth";
import { classChangeListeners, progressListeners, type ClassChangeListener, type ProgressListener } from "./live";
import { checkMove, MOVE_BUDGET_CAP, resetMoveTracker } from "../movement";
import { forgetTalker, talk } from "../npc/talk";
import { getServices, type LegendIdentity, type MutationResult } from "../services";
import { socialHub } from "../social/hub";
import { sky, type SkyListener } from "../world/sky";
import { monitorSessions } from "../security/sessions";
import { ABUSE_ERROR, allowEconomy } from "../security/limits";
import { RoomChat, registerSocialHandlers } from "../social/rooms";

export const LegendPresence = schema(
  {
    name: t.string(),
    classId: t.string(),
    /** Compact appearance recipe, JSON-encoded. */
    appearance: t.string(),
    x: t.float32(),
    z: t.float32(),
    /** Height above the ground (jumps). */
    y: t.float32(),
    rotY: t.float32(),
    /** 0 standing, 1 walking, 2 sprinting. */
    gait: t.uint8(),
    /** In the air (jumping). */
    air: t.boolean(),
    level: t.uint16(),
    /** Stats panel: 0 closed, 1 open (private), 2 open and shared. Others see the gesture. */
    panel: t.uint8(),
    /** Equipped gear's look (growth/protocol.ts GearLookRecipe), JSON-encoded. */
    gear: t.string(),
  },
  "LegendPresence",
);
export type LegendPresence = SchemaType<typeof LegendPresence>;

export const AetheriaState = schema(
  {
    legends: t.map(LegendPresence),
  },
  "AetheriaState",
);
export type AetheriaState = SchemaType<typeof AetheriaState>;

interface AuthData {
  uid: string;
  token: string;
  legend: LegendIdentity;
  progress: ProgressDoc;
}

/** Per-connection bookkeeping that other players never see. */
interface Session {
  uid: string;
  token: string;
  name: string;
  classId: ClassId;
  /** Metres this Legend may still move right now (refills at walking speed). */
  moveBudget: number;
  lastMoveAt: number;
  lastSnapAt: number;
  lastTravelAt: number;
  /** When the Legend left the ground (null on the ground). */
  airSince: number | null;
  /** One economy request at a time per Legend. */
  busy: boolean;
  /** Where they arrived and their progress at join, for the "hello" reply. */
  welcome: WelcomeMessage;
  /** Their latest saved progress (refreshed by every request that changes it). */
  progress: ProgressDoc;
}

export const MAX_LEGENDS = 60;
/** How many chat lines a newcomer sees. */
const CHAT_ON_ARRIVAL = 20;
/** The server's collision radius is a little smaller than the client's, so honest moves never fail. */
const SERVER_WALK_RADIUS = 0.25;
const TRAVEL_COOLDOWN_MS = 2000;

const town = aetheriaTown();
const npcStand = (id: NpcId) => town.npcs.find((n) => n.id === id);

export class AetheriaRoom extends Room<{ state: AetheriaState }> {
  override maxClients = MAX_LEGENDS;
  override maxMessagesPerSecond = 40;
  override state = new AetheriaState();
  private sessions = new Map<string, Session>();
  private chat = new RoomChat(this, HUB_MESSAGES.chatLine);

  override onCreate() {
    monitorSessions(this, (client) => this.sessions.get(client.sessionId));
    sky().listeners.add(this.onSky);
    this.onMessage(HUB_MESSAGES.hello, (client) => {
      const welcome = this.sessions.get(client.sessionId)?.welcome ?? null;
      // The sky (clock and weather) once the client is listening; changes follow as they happen.
      if (welcome) client.send(SKY_MESSAGES.state, sky().state("aetheria"));
      return welcome;
    });
    this.onMessage(HUB_MESSAGES.move, (client, message: MoveMessage) => this.handleMove(client, message));

    this.onMessage(HUB_MESSAGES.learn, (client, message: LearnSkillRequest) =>
      this.economy(client, async (s) => {
        const skill = typeof message?.skillId === "string" ? SKILLS[message.skillId] : undefined;
        if (!skill) return { ok: false, error: "That skill isn't taught here." };
        if (!validRequestId(message.requestId)) return { ok: false, error: "Bad request." };
        if (!this.isNear(client, skill.trainer)) return { ok: false, error: `Stand next to ${NPCS[skill.trainer].name} to train.` };
        const out = await getServices().store.mutate(s.uid, `skill-${message.requestId}`, (p) => learnSkill(p, s.classId, skill.id));
        if (out.ok && !out.duplicate) void trackMissions(s.uid, [{ kind: "purchase" }]);
        return out;
      }),
    );

    this.onMessage(HUB_MESSAGES.buy, (client, message: BuyItemRequest) =>
      this.economy(client, async (s) => {
        const id = typeof message?.itemId === "string" ? message.itemId : "";
        const item = ITEMS[id];
        const seller = item?.seller ?? (MATERIALS[id]?.price != null ? "market-trader" : undefined);
        if (!seller) return { ok: false, error: "That item isn't sold here." };
        if (!validRequestId(message.requestId)) return { ok: false, error: "Bad request." };
        if (!this.isNear(client, seller)) return { ok: false, error: `Visit the ${NPCS[seller].name} to buy this.` };
        const out = await getServices().store.mutate(s.uid, `item-${message.requestId}`, (p) => buyItem(p, id, Number(message.quantity)));
        if (out.ok && !out.duplicate) void trackMissions(s.uid, [{ kind: "purchase" }]);
        return out;
      }),
    );

    this.onMessage(HUB_MESSAGES.controlsSeen, (client) =>
      this.economy(client, (s) => getServices().store.mutate(s.uid, null, markControlsSeen)),
    );

    this.onMessage(HUB_MESSAGES.equip, (client, message: EquipRequest) =>
      this.economy(client, async (s) => {
        if (!message || typeof message !== "object") return { ok: false, error: "Bad request." };
        return getServices().store.mutate(s.uid, null, (p) => equipGear(p, s.classId, message));
      }),
    );

    /* Growth: gear from Denizens, the market buying it back, the Blacksmith, stat points, the Stat Reallocator. */
    this.onMessage(GROWTH_MESSAGES.buyGear, (client, m: BuyGearRequest) =>
      this.economy(client, async (s) => {
        const base = typeof m?.baseId === "string" ? GEAR[m.baseId] : undefined;
        if (!base?.seller) return { ok: false, error: "That isn't for sale." };
        if (!validRequestId(m.requestId)) return { ok: false, error: "Bad request." };
        if (!this.isNear(client, base.seller)) return { ok: false, error: `Visit ${NPCS[base.seller].name} to buy this.` };
        const out = await getServices().store.mutate(s.uid, `gear-${m.requestId}`, (p) => buyGear(p, s.classId, base.id, m.rarity));
        if (out.ok && !out.duplicate) void trackMissions(s.uid, [{ kind: "purchase" }]);
        return out;
      }),
    );
    this.onMessage(GROWTH_MESSAGES.sell, (client, m: SellRequest) =>
      this.economy(client, async (s) => {
        if (!validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
        if (!this.isNear(client, "market-trader")) return { ok: false, error: "Visit the Market Trader to sell." };
        return getServices().store.mutate(s.uid, `sell-${m.requestId}`, (p) => sellToMarket(p, m.gear, m.items));
      }),
    );
    this.onMessage(GROWTH_MESSAGES.upgrade, (client, m: UpgradeRequest) =>
      this.economy(client, async (s) => {
        if (typeof m?.gearId !== "string" || !validRequestId(m.requestId)) return { ok: false, error: "Bad request." };
        if (!this.isNear(client, "blacksmith")) return { ok: false, error: "Visit the Blacksmith to upgrade gear." };
        return getServices().store.mutate(s.uid, `upgrade-${m.requestId}`, (p) => upgradeGear(p, m.gearId));
      }),
    );
    this.onMessage(GROWTH_MESSAGES.allocate, (client, m: AllocateRequest) =>
      this.economy(client, async (s) => {
        if (!validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
        return getServices().store.mutate(s.uid, `alloc-${m.requestId}`, (p) => allocatePoints(p, s.classId, m.points));
      }),
    );
    this.onMessage(GROWTH_MESSAGES.reallocate, (client, m: ReallocateRequest) =>
      this.economy(client, async (s) => {
        if (!validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
        if (!this.isNear(client, "reallocator")) return { ok: false, error: "Visit the Stat Reallocator at the Grand Library." };
        return getServices().store.mutate(s.uid, `realloc-${m.requestId}`, reallocatePoints);
      }),
    );
    this.onMessage(GROWTH_MESSAGES.panel, (client, m: PanelMessage) => {
      const s = this.sessions.get(client.sessionId);
      const p = this.state.legends.get(client.sessionId);
      if (!s || !p) return;
      // The room's message limit keeps this from flooding; only the latest state matters.
      p.panel = m?.state === 1 || m?.state === 2 ? m.state : 0;
    });
    this.onMessage(GROWTH_MESSAGES.peek, (client, m: PeekRequest): PeekResponse => {
      const other = typeof m?.id === "string" ? this.sessions.get(m.id) : undefined;
      const presence = typeof m?.id === "string" ? this.state.legends.get(m.id) : undefined;
      if (!other || !presence || !this.sessions.has(client.sessionId)) return { ok: false, error: "They're not here." };
      if (presence.panel !== 2) return { ok: false, error: `${other.name} keeps their stats to themselves.` };
      const b = buildOf(other.progress);
      return { ok: true, name: other.name, classId: other.classId, level: other.progress.level, stats: b.stats, power: b.power };
    });

    this.onMessage(HUB_MESSAGES.travel, (client, message: TravelRequest) => this.handleTravel(client, message));
    this.onMessage(NPC_TALK_MESSAGES.talk, (client, message: NpcTalkRequest) => this.handleTalk(client, message));
    this.onMessage(HUB_MESSAGES.chat, (client, message: ChatSendRequest): ChatResponse => this.chat.say(client, message?.text));
    this.onMessage(
      HUB_MESSAGES.report,
      (client, message: ReportRequest): Promise<ReportResponse> => this.chat.report(client, message?.messageId, message?.reason),
    );
    registerSocialHandlers(this, (client) => this.sessions.get(client.sessionId)?.uid);
    this.onMessage(SOCIAL_MESSAGES.partyRun, (client, message: PartyRunRequest) => this.handlePartyRun(client, message));

    // Owner tools: checked against the `admin` claim, logged, invisible to everyone else.
    this.onMessage(ADMIN_MESSAGES.floor, (client, m: AdminFloorRequest) =>
      runAdmin(this.actor(client), "floor", { floor: Number(m?.floor) || 0 }, "aetheria", () => {
        const floor = Number(m?.floor);
        if (!Number.isInteger(floor) || floor < 1 || floor > BUILT_FLOORS)
          return { ok: false, error: `Pick a floor from 1 to ${BUILT_FLOORS}.` };
        return { ok: true, note: `Opening the Portal Gate to floor ${floor}.`, start: floor };
      }),
    );
    this.onMessage(ADMIN_MESSAGES.grant, (client, m: AdminGrantRequest) => {
      const actor = this.actor(client);
      return runAdmin(actor, "grant", grantDetails(m), "aetheria", async () => {
        const res = await grantNexium(actor!, m);
        if (res.ok && res.progress) socialHub().update(actor!.uid, hubStatus(res.progress));
        return res;
      });
    });
    registerAdminAccountHandlers(
      this,
      (client) => this.actor(client),
      () => "aetheria",
    );
    this.onMessage(ADMIN_MESSAGES.refill, (client) =>
      runAdmin(this.actor(client), "refill", {}, "aetheria", () => ({ ok: true, note: "HP and mana are always full in Aetheria." })),
    );
    this.onMessage(ADMIN_MESSAGES.kit, (client, m: AdminKitRequest) => {
      const actor = this.actor(client);
      const s = this.sessions.get(client.sessionId);
      return runAdmin(actor, "kit", { level: Number(m?.level) || 0 }, "aetheria", async () => {
        const res = await testKit(actor!, s!.classId, m);
        if (res.ok && res.progress) this.applyProgress(s!.uid, res.progress);
        return res;
      });
    });

    // Changes made elsewhere (owner tools, daily missions) reach the Legend's presence here.
    this.onClassChange = (uid, classId, progress) => {
      for (const [sessionId, s] of this.sessions) {
        if (s.uid !== uid) continue;
        s.classId = classId;
        const p = this.state.legends.get(sessionId);
        if (p) p.classId = classId;
      }
      this.applyProgress(uid, progress);
    };
    this.onProgress = (uid, progress) => this.applyProgress(uid, progress);
    classChangeListeners.add(this.onClassChange);
    progressListeners.add(this.onProgress);
  }

  private onClassChange: ClassChangeListener = () => {};
  private onProgress: ProgressListener = () => {};
  /** The sky: everyone in the capital sees the same clock and weather. */
  private onSky: SkyListener = (zone, state) => {
    if (zone === "aetheria") this.broadcast(SKY_MESSAGES.state, state);
  };

  override onDispose() {
    sky().listeners.delete(this.onSky);
    classChangeListeners.delete(this.onClassChange);
    progressListeners.delete(this.onProgress);
  }

  /** Keeps a Legend's cached progress, presence (level, gear look) and party status in step with what was saved. */
  private applyProgress(uid: string, progress: ProgressDoc) {
    for (const [sessionId, s] of this.sessions) {
      if (s.uid !== uid) continue;
      s.progress = progress;
      const p = this.state.legends.get(sessionId);
      if (p) {
        p.level = progress.level;
        p.gear = JSON.stringify(gearLookOf(progress));
      }
    }
    socialHub().update(uid, hubStatus(progress));
  }

  private actor(client: Client) {
    const s = this.sessions.get(client.sessionId);
    return s ? { uid: s.uid, name: s.name, token: s.token } : null;
  }

  override async onAuth(_client: Client, _options: unknown, context: AuthContext): Promise<AuthData> {
    if (!context.token) throw new Error("Missing auth token");
    const { verifyToken, store } = getServices();
    const { uid, adult, admin } = await verifyToken(context.token);
    // 18+ only: accounts that haven't confirmed their age can't play.
    if (!adult) throw new Error("Confirm your age first");
    const legend = await store.loadLegend(uid);
    if (!legend) throw new Error("No Legend for this account yet");
    // Canon "Initial Spawn": paid once per Legend, new or existing, by the server.
    await store.mutate(uid, "initial-spawn", grantStartingNexium);
    // Levels for checkpoints reached before levels existed, once.
    const granted = await store.mutate(uid, "level-grant", grantLevels);
    await socialHub().prepare(uid, admin);
    if (!granted.ok) throw new Error("This account has been closed.");
    return { uid, token: context.token, legend, progress: granted.progress };
  }

  override onJoin(client: Client, options: HubJoinOptions | undefined, auth: AuthData) {
    // One body per Legend: a second tab replaces the first.
    for (const [sessionId, other] of this.sessions) {
      if (other.uid === auth.uid) this.clients.getById(sessionId)?.leave(CloseCode.CONSENTED, "Signed in from another tab");
    }

    // Back from Terra: arrive at the Portal Gate. Otherwise at the plaza.
    const spot = options?.arrive === "portal" ? portalSpot() : spawnSpot();
    const presence = new LegendPresence();
    presence.name = auth.legend.name;
    presence.classId = auth.legend.classId;
    presence.appearance = JSON.stringify(auth.legend.appearance);
    presence.x = spot.x;
    presence.z = spot.z;
    presence.rotY = spot.rotY;
    presence.y = 0;
    presence.gait = 0;
    presence.air = false;
    presence.level = auth.progress.level;
    presence.panel = 0;
    presence.gear = JSON.stringify(gearLookOf(auth.progress));
    this.state.legends.set(client.sessionId, presence);
    this.sessions.set(client.sessionId, {
      uid: auth.uid,
      token: auth.token,
      name: auth.legend.name,
      classId: auth.legend.classId,
      moveBudget: MOVE_BUDGET_CAP,
      lastMoveAt: Date.now(),
      lastSnapAt: 0,
      lastTravelAt: 0,
      airSince: null,
      busy: false,
      welcome: { ...spot, progress: auth.progress, recentChat: this.chat.recent(auth.uid, CHAT_ON_ARRIVAL) },
      progress: auth.progress,
    });
    this.chat.join(client.sessionId, auth.uid, auth.legend.name);
    socialHub().attach({
      uid: auth.uid,
      name: auth.legend.name,
      classId: auth.legend.classId,
      client,
      room: "aetheria",
      roomId: this.roomId,
      ...hubStatus(auth.progress),
    });
    this.chat.system(`${auth.legend.name} arrived in Aetheria.`);
    // Today's missions (a new day draws new ones).
    void trackMissions(auth.uid, []);
  }

  override onLeave(client: Client) {
    const s = this.sessions.get(client.sessionId);
    this.state.legends.delete(client.sessionId);
    this.sessions.delete(client.sessionId);
    this.chat.leave(client.sessionId);
    if (s) {
      forgetTalker(s.uid);
      socialHub().detach(s.uid, client);
      this.chat.system(`${s.name} left Aetheria.`);
    }
  }

  /* ---------- Movement ---------- */

  private handleMove(client: Client, m: MoveMessage) {
    const s = this.sessions.get(client.sessionId);
    const p = this.state.legends.get(client.sessionId);
    if (!s || !p) return;
    const now = Date.now();
    const verdict = checkMove(s, p, m, (x, z) => isWalkable(town, x, z, SERVER_WALK_RADIUS), now);
    if (!verdict.ok) {
      // Too fast, flying, or through a wall: back to the last good spot, on the ground.
      p.y = 0;
      p.air = false;
      if (now - s.lastSnapAt > 500) {
        s.lastSnapAt = now;
        client.send(HUB_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
      }
      return;
    }
    p.x = m.x;
    p.z = m.z;
    p.y = verdict.y;
    p.rotY = m.rotY;
    p.gait = verdict.gait;
    p.air = verdict.air;
  }

  /** Walk-free trip to a Denizen (used by the 2D view and the "Places" list). */
  private handleTravel(client: Client, m: TravelRequest): HubResponse | { ok: true; x: number; z: number; rotY: number } {
    const s = this.sessions.get(client.sessionId);
    const p = this.state.legends.get(client.sessionId);
    const stand = typeof m?.npcId === "string" && m.npcId in NPCS ? npcStand(m.npcId) : undefined;
    if (!s || !p) return { ok: false, error: "Not in Aetheria." };
    if (!stand) return { ok: false, error: "Unknown place." };
    const now = Date.now();
    if (now - s.lastTravelAt < TRAVEL_COOLDOWN_MS) return { ok: false, error: "Catch your breath first." };
    s.lastTravelAt = now;
    const spot = visitSpot(town, stand.id);
    if (!spot) return { ok: false, error: "Unknown place." };
    const { x, z } = spot;
    p.x = x;
    p.z = z;
    p.rotY = spot.rotY;
    p.y = 0;
    p.gait = 0;
    p.air = false;
    resetMoveTracker(s, now);
    return { ok: true, x, z, rotY: p.rotY };
  }

  /** A step of a conversation with a Denizen the Legend is standing next to. */
  private async handleTalk(client: Client, m: NpcTalkRequest): Promise<NpcTalkResponse> {
    const s = this.sessions.get(client.sessionId);
    if (!s) return { ok: false, error: "Not in Aetheria." };
    const npcId = m?.npcId;
    if (typeof npcId !== "string" || !(npcId in NPCS)) return { ok: false, error: "Nobody by that name here." };
    if (!this.isNear(client, npcId)) return { ok: false, error: `Walk over to ${NPCS[npcId].name} to talk.` };
    try {
      return await talk(s, m, async () => (await getServices().store.mutate(s.uid, null, readOnly)).progress);
    } catch (e) {
      console.error("npc talk failed", e);
      return { ok: false, error: "They didn't hear you. Try again." };
    }
  }

  private isNear(client: Client, npc: NpcId): boolean {
    const p = this.state.legends.get(client.sessionId);
    const stand = npcStand(npc);
    return Boolean(p && stand && Math.hypot(p.x - stand.x, p.z - stand.z) <= INTERACT_RADIUS);
  }

  /* ---------- Parties ---------- */

  /**
   * The party leader, at the Portal Gate, starts the party's run: every member
   * who is in Aetheria travels with them (the others stay behind). The run can
   * start on floor 1 or any checkpoint every traveller has reached.
   */
  private async handlePartyRun(client: Client, m: PartyRunRequest): Promise<SocialResponse> {
    const s = this.sessions.get(client.sessionId);
    if (!s) return { ok: false, error: "Not in Aetheria." };
    const hub = socialHub();
    const party = hub.partyFor(s.uid);
    if (!party) return { ok: false, error: "You're not in a party." };
    if (party.leader !== s.uid) return { ok: false, error: "Only your party leader can start the run." };
    if (party.run) return { ok: false, error: "Your party already has a run going." };
    if (!this.isNearPortal(client)) return { ok: false, error: "Stand at the Portal Gate to lead your party through." };
    if (s.busy) return { ok: false, error: "Still working on your last request." };
    s.busy = true;
    try {
      const travellers = hub.membersIn(party, "aetheria");
      const progress = await Promise.all(travellers.map((uid) => getServices().store.mutate(uid, null, readOnly)));
      const allowed = partyStartFloors(progress.map((p) => p.progress.checkpointFloor));
      const start = Number(m?.start);
      if (!allowed.includes(start)) {
        return {
          ok: false,
          error: `Everyone travelling must have reached that checkpoint. Your party can start on floor ${allowed.join(", ")}.`,
        };
      }
      const ticket = hub.issueRunTicket({ partyId: party.id, members: travellers, start });
      const room = await matchMaker.createRoom("terra", { start, ticket } satisfies TerraJoinOptions);
      hub.setRun(party.id, { roomId: room.roomId, members: travellers, start });
      for (const uid of travellers) hub.sendTo(uid, SOCIAL_MESSAGES.travel, { roomId: room.roomId, start } satisfies PartyTravelMessage);
      hub.partySystem(party, `${s.name} leads the party through the Portal Gate to floor ${start}.`);
      return { ok: true };
    } catch (e) {
      console.error("party run failed", e);
      return { ok: false, error: "The Portal Gate wouldn't open. Try again." };
    } finally {
      s.busy = false;
    }
  }

  private isNearPortal(client: Client): boolean {
    const p = this.state.legends.get(client.sessionId);
    const { stand } = town.portal;
    return Boolean(p && Math.hypot(p.x - stand.x, p.z - stand.z) <= INTERACT_RADIUS + 1.5);
  }

  /* ---------- Economy ---------- */

  private async economy(client: Client, run: (s: Session) => Promise<MutationResult | { ok: false; error: string }>): Promise<HubResponse> {
    const s = this.sessions.get(client.sessionId);
    if (!s) return { ok: false, error: "Not in Aetheria." };
    if (s.busy) return { ok: false, error: "Still working on your last request." };
    if (!allowEconomy(s.uid)) return { ok: false, error: ABUSE_ERROR };
    s.busy = true;
    try {
      const out = await run(s);
      if (out.ok) this.applyProgress(s.uid, out.progress);
      return out;
    } catch (e) {
      console.error("economy request failed", e);
      return { ok: false, error: "The server couldn't save that. Try again." };
    } finally {
      s.busy = false;
    }
  }
}

/** A Legend's status for the party HUD while in town (full health). */
function hubStatus(p: ProgressDoc) {
  const v = maxVitals(buildOf(p).stats);
  return { level: p.level, hp: v.hp, maxHp: v.hp, mana: v.mana, maxMana: v.mana, alive: true, floor: 0, checkpoint: p.checkpointFloor };
}

function validRequestId(id: unknown): id is string {
  return typeof id === "string" && REQUEST_ID_PATTERN.test(id);
}

/** A free spot in front of the Portal Gate. */
function portalSpot() {
  const { stand } = town.portal;
  for (let i = 0; i < 12; i++) {
    const x = stand.x + (Math.random() - 0.5) * 2;
    const z = stand.z + (Math.random() - 0.5) * 2;
    if (isWalkable(town, x, z, 0.4)) return { x, z, rotY: stand.rotY };
  }
  return { ...stand };
}

/** A free spot near the plaza spawn, so arriving Legends don't stand inside each other. */
function spawnSpot() {
  const { spawn } = town;
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 0.6 + Math.random() * 2;
    const x = spawn.x + Math.cos(a) * r;
    const z = spawn.z + Math.sin(a) * r;
    if (isWalkable(town, x, z, 0.4)) return { x, z, rotY: spawn.rotY };
  }
  return { ...spawn };
}
