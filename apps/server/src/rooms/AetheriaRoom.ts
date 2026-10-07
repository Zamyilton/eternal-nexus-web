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
// - Emotes, crouching, sitting on benches and dodge rolls go through the
//   server, which checks them (a cooldown, standing near a free seat, not in
//   the air) and shares them through the presence state.
// - Saved positions: the server remembers where each Legend stood (every
//   so often while they move, and when they leave or drop) and puts them back
//   there next time, if the spot is still walkable (otherwise the nearest
//   spot that is). Where they arrive is decided by the capital's zone policy
//   (shared world/zones.ts): back from Terra through the gate, at the gate;
//   gone from Terra any other way, new, or nothing saved, at the plaza.

import { CloseCode, Room, matchMaker, type AuthContext, type Client } from "@colyseus/core";
import { StateView, schema, t, type SchemaType } from "@colyseus/schema";
import {
  ADMIN_MESSAGES,
  BUILT_FLOORS,
  GEAR,
  GROWTH_MESSAGES,
  HUB_MESSAGES,
  AETHERIA_FAR,
  AETHERIA_FAR_UPDATE_MS,
  AETHERIA_NEAR,
  AETHERIA_NEAR_MAX,
  AETHERIA_PATCH_MS,
  INTEREST_HYSTERESIS,
  HUB_RECONNECT_SECONDS,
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
  type BagRequest,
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
  DODGE,
  EMOTES,
  EMOTE_COOLDOWN_MS,
  SEAT_REACH,
  ZONE_POLICIES,
  isDodgeKind,
  isEmoteId,
  type ControlPrefs,
  type DodgeMessage,
  type ChooseAffinityRequest,
  type LightRequest,
  type LightResponse,
  type SkillBarRequest,
  MAGIC_MESSAGES,
  type EmoteRequest,
  type EmoteResponse,
  type SitRequest,
  type SitResponse,
  type Whereabouts,
} from "@eternal-nexus/shared";
import { grantDetails, grantNexium, registerAdminAccountHandlers, runAdmin, testKit } from "../admin/tools";
import { trackMissions } from "../missions";
import { buyItem, chooseAffinity, grantStartingNexium, learnSkill, markControlsSeen, readOnly, setSkillBar } from "../economy/rules";
import { allocatePoints, buyBagSlots, buyGear, equipGear, grantLevels, reallocatePoints, sellToMarket, upgradeGear } from "../economy/growth";
import { classChangeListeners, progressListeners, type ClassChangeListener, type ProgressListener } from "./live";
import { allowBurst, checkMove, MOVE_BUDGET_CAP, resetMoveTracker } from "../movement";
import { loadControls, registerControlsHandlers } from "../prefs";
import { aetheriaArrival } from "../world/whereabouts";
import { forgetTalker, talk } from "../npc/talk";
import { getServices, type LegendIdentity, type MutationResult } from "../services";
import { socialHub } from "../social/hub";
import { sky, type SkyListener } from "../world/sky";
import { monitorSessions } from "../security/sessions";
import { ABUSE_ERROR, allowEconomy } from "../security/limits";
import { RoomChat, registerSocialHandlers } from "../social/rooms";
import { timed } from "../perf";

/** The capital's extent, metres (it's about 100 across). */
const COORD = { min: -64, max: 64 };
const HEIGHT = { min: 0, max: 4, bits: 8 as const };

export const LegendPresence = schema(
  {
    name: t.string(),
    classId: t.string(),
    /** Compact appearance recipe, JSON-encoded. */
    appearance: t.string(),
    /*
     * Position, sent as small integers (quantized: a few millimetres' steps,
     * 2 bytes instead of 4). In the synced copy this is the coarse position
     * (every AETHERIA_FAR_UPDATE_MS); smooth movement for Legends nearby
     * rides `motion`.
     */
    x: t.quantized(COORD),
    z: t.quantized(COORD),
    /** Height above the ground (jumps). */
    y: t.quantized(HEIGHT),
    rotY: t.angle({ bits: 8 }),
    /** 0 standing, 1 walking, 2 sprinting. */
    gait: t.uint8(),
    /** In the air (jumping). */
    air: t.boolean(),
    level: t.uint16(),
    /** Stats panel: 0 closed, 1 open (private), 2 open and shared. Others see the gesture. */
    panel: t.uint8(),
    /** Equipped gear's look (growth/protocol.ts GearLookRecipe), JSON-encoded. */
    gear: t.string(),
    /** The emote they're doing (emotes.ts EmoteId), or "". */
    emote: t.string(),
    /** Counts emotes started, so the same one twice plays twice. */
    emoteSeq: t.uint16(),
    /** The seat they're sitting on (townLayout seats), or "". */
    seat: t.string(),
    crouch: t.boolean(),
    /** Counts dodge rolls (each new value is a roll), and which way the last one went (emotes.ts DodgeKind). */
    roll: t.uint16(),
    rollKind: t.string(),
    /** The Light Orb is on (the Church's light magic). */
    light: t.boolean(),
  },
  "LegendPresence",
);
export type LegendPresence = SchemaType<typeof LegendPresence>;

/**
 * A Legend as the server knows them, at full precision (positions are only
 * rounded on their way out). Same fields as the presence; never sent itself.
 */
export class LegendBody {
  name = "";
  classId = "";
  appearance = "";
  x = 0;
  z = 0;
  y = 0;
  rotY = 0;
  gait = 0;
  air = false;
  level = 1;
  panel = 0;
  gear = "";
  emote = "";
  emoteSeq = 0;
  seat = "";
  crouch = false;
  roll = 0;
  rollKind = "";
  light = false;
}
/** Where a Legend is, every patch: only sent to Legends within AETHERIA_NEAR. */
export const LegendMotion = schema(
  {
    x: t.quantized(COORD),
    z: t.quantized(COORD),
    y: t.quantized(HEIGHT),
    rotY: t.angle({ bits: 8 }),
    gait: t.uint8(),
    air: t.boolean(),
  },
  "LegendMotion",
);
export type LegendMotion = SchemaType<typeof LegendMotion>;

export const AetheriaState = schema(
  {
    /** Each Legend's look and coarse position, for those within AETHERIA_FAR (per-player views). */
    legends: t.map(LegendPresence).view(),
    /** Movement of Legends within AETHERIA_NEAR (per-player views). */
    motion: t.map(LegendMotion).view(),
    /** How many Legends are in this room (all of them, near or not). */
    online: t.uint16(),
  },
  "AetheriaState",
);
export type AetheriaState = SchemaType<typeof AetheriaState>;

interface AuthData {
  uid: string;
  token: string;
  legend: LegendIdentity;
  progress: ProgressDoc;
  controls: ControlPrefs | null;
  whereabouts: Whereabouts | null;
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
  /** A dodge roll's extra distance (movement.ts). */
  burst?: number;
  burstUntil?: number;
  lastEmoteAt: number;
  /** When the next dodge roll is allowed (ms). */
  dodgeReadyAt: number;
  /** Where their position was last saved, and when (saved positions). */
  savedSpot: { x: number; z: number; rotY: number } | null;
  savedAt: number;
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
const seatById = new Map(town.seats.map((seat) => [seat.id, seat]));
/** How often the room looks for positions to save, ms (each Legend's own pace is the zone policy's). */
const SAVE_SWEEP_MS = 5000;

export class AetheriaRoom extends Room<{ state: AetheriaState }> {
  override maxClients = MAX_LEGENDS;
  override maxMessagesPerSecond = 40;
  override state = new AetheriaState();
  private sessions = new Map<string, Session>();
  /**
   * Each Legend as the server knows them, moment to moment (never sent as is).
   * What players receive is copied out each patch (syncViews): the look and a
   * coarse position to those within AETHERIA_FAR, movement to those within
   * AETHERIA_NEAR.
   */
  private bodies = new Map<string, LegendBody>();
  /** Dropped connections waiting to come back (HUB_RECONNECT_SECONDS). */
  private reconnecting = new Map<string, ReturnType<Room["allowReconnection"]>>();
  private coarseAt = new Map<string, number>();
  private lastViewsAt = 0;
  private chat = new RoomChat(this, HUB_MESSAGES.chatLine);
  /** Who sits where: seat id → session id. */
  private seated = new Map<string, string>();

  override onCreate() {
    // 10 state patches a second: other Legends are drawn smoothly between them (interpolation).
    this.patchRate = AETHERIA_PATCH_MS;
    monitorSessions(this, (client) => this.sessions.get(client.sessionId));
    sky().listeners.add(this.onSky);
    this.onMessage(HUB_MESSAGES.hello, (client) => {
      const welcome = this.sessions.get(client.sessionId)?.welcome ?? null;
      // The sky (clock and weather) once the client is listening; changes follow as they happen.
      if (welcome) client.send(SKY_MESSAGES.state, sky().state("aetheria"));
      return welcome;
    });
    this.onMessage(HUB_MESSAGES.move, (client, message: MoveMessage) => this.handleMove(client, message));
    this.onMessage(HUB_MESSAGES.emote, (client, m: EmoteRequest) => this.handleEmote(client, m));
    this.onMessage(HUB_MESSAGES.sit, (client, m: SitRequest) => this.handleSit(client, m));
    this.onMessage(HUB_MESSAGES.stand, (client) => this.handleStand(client));
    this.onMessage(HUB_MESSAGES.dodge, (client, m: DodgeMessage) => this.handleDodge(client, m));
    // The Light Orb: a learned skill, free to use in the capital (a Safe Zone keeps mana full).
    this.onMessage(HUB_MESSAGES.light, (client, m: LightRequest): LightResponse => {
      const s = this.sessions.get(client.sessionId);
      const p = this.bodies.get(client.sessionId);
      if (!s || !p) return { ok: false, error: "Not connected." };
      if (!s.progress.skills.includes("light-orb")) return { ok: false, error: "Learn Light Orb from High Priestess Lyanna at the Church first." };
      p.light = m?.on === true;
      return { ok: true, on: p.light };
    });
    // Elemental affinity (magic.ts): a Mage's first, free; another once an element is mastered.
    this.onMessage(MAGIC_MESSAGES.choose, (client, m: ChooseAffinityRequest) =>
      this.economy(client, async (s) => {
        if (!validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
        return getServices().store.mutate(s.uid, `affinity-${m.requestId}`, (p) => chooseAffinity(p, s.classId, m.element));
      }),
    );
    this.onMessage(GROWTH_MESSAGES.skillBar, (client, m: SkillBarRequest) =>
      this.economy(client, async (s) => {
        if (!validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
        return getServices().store.mutate(s.uid, null, (p) => setSkillBar(p, s.classId, m.bar));
      }),
    );
    registerControlsHandlers(this, (client) => this.sessions.get(client.sessionId)?.uid);
    // Saved positions: every few seconds, save the spots of Legends who have moved since (at the zone's pace).
    this.clock.setInterval(() => this.saveSpots(false), SAVE_SWEEP_MS);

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
    this.onMessage(GROWTH_MESSAGES.bag, (client, m: BagRequest) =>
      this.economy(client, async (s) => {
        if (!validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
        return getServices().store.mutate(s.uid, `bag-${m.requestId}`, buyBagSlots);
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
      const p = this.bodies.get(client.sessionId);
      if (!s || !p) return;
      // The room's message limit keeps this from flooding; only the latest state matters.
      p.panel = m?.state === 1 || m?.state === 2 ? m.state : 0;
    });
    this.onMessage(GROWTH_MESSAGES.peek, (client, m: PeekRequest): PeekResponse => {
      const other = typeof m?.id === "string" ? this.sessions.get(m.id) : undefined;
      const presence = typeof m?.id === "string" ? this.bodies.get(m.id) : undefined;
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
        const p = this.bodies.get(sessionId);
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
      const p = this.bodies.get(sessionId);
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
    // Their controls and where they were last (saved positions); neither is worth refusing entry over.
    const [controls, whereabouts] = await Promise.all([
      loadControls(uid),
      store.loadWhereabouts(uid).catch((e: unknown) => {
        console.error("loading whereabouts failed", e);
        return null;
      }),
    ]);
    return { uid, token: context.token, legend, progress: granted.progress, controls, whereabouts };
  }

  override onJoin(client: Client, _options: HubJoinOptions | undefined, auth: AuthData) {
    // One body per Legend: a second tab replaces the first, and takes over where the first one stood.
    let takeOver: { x: number; z: number; rotY: number } | null = null;
    for (const [sessionId, other] of this.sessions) {
      if (other.uid !== auth.uid) continue;
      const p = this.bodies.get(sessionId);
      if (p) takeOver = { x: p.x, z: p.z, rotY: p.rotY };
      this.clients.getById(sessionId)?.leave(CloseCode.CONSENTED, "Signed in from another tab");
      // A dropped phone that reloads: end the old seat now, or its body would linger until the wait runs out.
      this.reconnecting.get(sessionId)?.reject(new Error("Rejoined from a new connection"));
    }

    // Where they arrive: the capital's zone policy (saved spot, Portal Gate or plaza).
    const arrived = aetheriaArrival(
      town,
      takeOver ? { zone: "aetheria", leftBy: null, spots: { aetheria: { ...takeOver, at: Date.now() } }, updatedAt: Date.now() } : auth.whereabouts,
      { spawn: spawnSpot, portal: portalSpot },
    );
    const spot = { x: arrived.x, z: arrived.z, rotY: arrived.rotY };
    const presence = new LegendBody();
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
    presence.emote = "";
    presence.emoteSeq = 0;
    presence.seat = "";
    presence.crouch = false;
    presence.roll = 0;
    presence.rollKind = "";
    this.bodies.set(client.sessionId, presence);
    this.state.legends.set(client.sessionId, new LegendPresence());
    this.state.motion.set(client.sessionId, new LegendMotion());
    client.view = new StateView();
    // Seen at once by those already near, and they at once by the newcomer.
    this.copyOut(client.sessionId, presence, true);
    this.updateViews(true);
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
      lastEmoteAt: 0,
      dodgeReadyAt: 0,
      savedSpot: arrived.kind === "saved" ? spot : null,
      savedAt: Date.now(),
      busy: false,
      welcome: {
        ...spot,
        progress: auth.progress,
        recentChat: this.chat.recent(auth.uid, CHAT_ON_ARRIVAL),
        arrival: arrived.kind,
        controls: auth.controls,
      },
      progress: auth.progress,
    });
    // They're in the capital now (Terra's "left by" no longer applies).
    void getServices()
      .store.saveWhereabouts(auth.uid, { zone: "aetheria", leftBy: null, updatedAt: Date.now() })
      .catch((e: unknown) => console.error("saving whereabouts failed", e));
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

  /** Where the server has a Legend (tests and owner tools). */
  bodyOf(sessionId: string): LegendBody | undefined {
    return this.bodies.get(sessionId);
  }

  /** A dropped connection (mobile data): the Legend keeps their place while the client reconnects. */
  override onDrop(client: Client) {
    const wait = this.allowReconnection(client, HUB_RECONNECT_SECONDS);
    this.reconnecting.set(client.sessionId, wait);
    const done = () => this.reconnecting.delete(client.sessionId);
    wait.then(done, done);
  }

  override onReconnect(client: Client) {
    // A fresh view: everything near is sent again.
    client.view = new StateView();
    this.updateViews(true);
    const b = this.bodies.get(client.sessionId);
    if (b) client.send(HUB_MESSAGES.snap, { x: b.x, z: b.z } satisfies SnapMessage);
  }

  override onLeave(client: Client) {
    const s = this.sessions.get(client.sessionId);
    const p = this.bodies.get(client.sessionId);
    // Saved positions: where they stood as they left (or dropped), seated or not.
    if (s && p) this.saveSpot(s, p, true);
    this.leaveSeat(client.sessionId);
    this.bodies.delete(client.sessionId);
    this.coarseAt.delete(client.sessionId);
    this.state.legends.delete(client.sessionId);
    this.state.motion.delete(client.sessionId);
    this.state.online = this.bodies.size;
    this.sessions.delete(client.sessionId);
    this.chat.leave(client.sessionId);
    if (s) {
      forgetTalker(s.uid);
      socialHub().detach(s.uid, client);
      this.chat.system(`${s.name} left Aetheria.`);
    }
  }

  /** Encoding and sending the state's changes, timed (slow ones are logged). */
  override broadcastPatch(): boolean {
    return timed("aetheria.patch", this.roomId, 25, () => super.broadcastPatch(), () => `${this.clients.length} Legends`);
  }

  /** Before each patch: copy the Legends out to what players see, and who sees whom. */
  override onBeforePatch() {
    timed("aetheria.views", this.roomId, 10, () => {
      for (const [id, body] of this.bodies) this.copyOut(id, body, false);
      this.state.online = this.bodies.size;
      this.updateViews(false);
    });
  }

  /**
   * Copies one Legend out. Movement goes to `motion` every patch (only nearby
   * players get it); the coarse position on their presence moves at most every
   * AETHERIA_FAR_UPDATE_MS, or at once after a jump across town (a teleport).
   * Values that didn't change aren't sent; quantizing hides sub-millimetre jitter.
   */
  private copyOut(id: string, b: LegendBody, force: boolean) {
    const p = this.state.legends.get(id);
    const m = this.state.motion.get(id);
    if (!p || !m) return;
    m.x = b.x;
    m.z = b.z;
    m.y = b.y;
    m.rotY = b.rotY;
    m.gait = b.gait;
    m.air = b.air;
    const now = Date.now();
    const far = Math.hypot(p.x - b.x, p.z - b.z);
    // Sitting down or standing up moves them at once (onto the seat, or in front of it).
    if (force || far > 6 || p.seat !== b.seat || (now - (this.coarseAt.get(id) ?? 0) >= AETHERIA_FAR_UPDATE_MS && (far > 0.05 || p.rotY !== b.rotY || p.gait !== b.gait))) {
      this.coarseAt.set(id, now);
      p.x = b.x;
      p.z = b.z;
      p.rotY = b.rotY;
      p.gait = b.gait;
    }
    p.y = b.air ? b.y : 0;
    p.air = b.air;
    p.name = b.name;
    p.classId = b.classId;
    p.appearance = b.appearance;
    p.level = b.level;
    p.panel = b.panel;
    p.gear = b.gear;
    p.emote = b.emote;
    p.emoteSeq = b.emoteSeq;
    p.seat = b.seat;
    p.crouch = b.crouch;
    p.roll = b.roll;
    p.rollKind = b.rollKind;
    p.light = b.light;
  }

  /**
   * Who sees whom (four times a second, or at once when someone joins): each
   * player's view holds the Legends within AETHERIA_FAR and the movement of
   * those within AETHERIA_NEAR, with a few metres' slack before they're dropped.
   */
  private updateViews(now: boolean) {
    const t = Date.now();
    if (!now && t - this.lastViewsAt < 250) return;
    this.lastViewsAt = t;
    for (const client of this.clients) {
      const view = client.view;
      const me = this.bodies.get(client.sessionId);
      if (!view || !me) continue;
      // Nearest first: in a crowd, only the closest AETHERIA_NEAR_MAX move at full rate.
      const others = [...this.bodies].map(([id, b]) => ({ id, b, d: Math.hypot(b.x - me.x, b.z - me.z) })).sort((a, b) => a.d - b.d);
      let fullRate = 0;
      for (const { id, d } of others) {
        const p = this.state.legends.get(id);
        const m = this.state.motion.get(id);
        if (!p || !m) continue;
        const self = id === client.sessionId;
        const seen = view.has(p);
        if (self || (seen ? d <= AETHERIA_FAR + INTEREST_HYSTERESIS : d <= AETHERIA_FAR)) {
          if (!seen) view.add(p);
        } else if (seen) view.remove(p);
        // Their own movement isn't sent back to them (the client moves itself).
        const close = view.has(m);
        if (!self && fullRate < AETHERIA_NEAR_MAX && (close ? d <= AETHERIA_NEAR + INTEREST_HYSTERESIS : d <= AETHERIA_NEAR)) {
          fullRate++;
          if (!close) view.add(m);
        } else if (close) view.remove(m);
      }
    }
  }

  /* ---------- Movement ---------- */

  private handleMove(client: Client, m: MoveMessage) {
    const s = this.sessions.get(client.sessionId);
    const p = this.bodies.get(client.sessionId);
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
    // Walking, jumping or turning away ends an emote, and gets them up from a seat.
    const moved = Math.hypot(m.x - p.x, m.z - p.z) > 0.04 || verdict.gait > 0 || verdict.air;
    if (moved) {
      this.leaveSeat(client.sessionId);
      p.emote = "";
    }
    p.x = m.x;
    p.z = m.z;
    p.y = verdict.y;
    p.rotY = m.rotY;
    p.gait = verdict.gait;
    p.air = verdict.air;
    // Crouching (not mid-jump, not sitting).
    p.crouch = Boolean(m.crouch) && !verdict.air && !p.seat;
  }

  /* ---------- Emotes, seats and the dodge roll ---------- */

  private handleEmote(client: Client, m: EmoteRequest): EmoteResponse {
    const s = this.sessions.get(client.sessionId);
    const p = this.bodies.get(client.sessionId);
    if (!s || !p) return { ok: false, error: "Not in Aetheria." };
    const id = m?.emote;
    if (!isEmoteId(id)) return { ok: false, error: "Unknown emote." };
    const now = Date.now();
    if (now - s.lastEmoteAt < EMOTE_COOLDOWN_MS) return { ok: false, error: "One at a time." };
    if (p.air) return { ok: false, error: "Not in mid-air." };
    if (p.seat) return { ok: false, error: "Stand up first." };
    s.lastEmoteAt = now;
    const def = EMOTES[id];
    p.emote = id;
    p.emoteSeq = (p.emoteSeq + 1) % 65536;
    p.crouch = false;
    if (def.kind === "once") {
      // Over by itself: clear it so Legends arriving later don't see it again.
      const seq = p.emoteSeq;
      this.clock.setTimeout(() => {
        if (p.emoteSeq === seq && p.emote === id) p.emote = "";
      }, def.seconds * 1000);
    }
    return { ok: true };
  }

  private handleSit(client: Client, m: SitRequest): SitResponse {
    const s = this.sessions.get(client.sessionId);
    const p = this.bodies.get(client.sessionId);
    if (!s || !p) return { ok: false, error: "Not in Aetheria." };
    const seat = typeof m?.seatId === "string" ? seatById.get(m.seatId) : undefined;
    if (!seat) return { ok: false, error: "There's no seat there." };
    if (p.air) return { ok: false, error: "Not in mid-air." };
    const taker = this.seated.get(seat.id);
    if (taker && taker !== client.sessionId) return { ok: false, error: "Someone's already sitting there." };
    if (Math.hypot(p.x - seat.x, p.z - seat.z) > SEAT_REACH) return { ok: false, error: "Walk up to the bench first." };
    this.leaveSeat(client.sessionId);
    this.seated.set(seat.id, client.sessionId);
    p.seat = seat.id;
    p.emote = "";
    p.crouch = false;
    p.x = seat.x;
    p.z = seat.z;
    p.rotY = seat.rotY;
    p.y = 0;
    p.gait = 0;
    resetMoveTracker(s);
    return { ok: true, x: seat.x, z: seat.z, rotY: seat.rotY };
  }

  /** Up from a seat: onto the clear spot in front of it (the client glides there as they get up). */
  private handleStand(client: Client) {
    const s = this.sessions.get(client.sessionId);
    const p = this.bodies.get(client.sessionId);
    const seat = p?.seat ? seatById.get(p.seat) : undefined;
    this.standUp(client.sessionId);
    if (!s || !p || !seat) return;
    p.x = seat.standX;
    p.z = seat.standZ;
    resetMoveTracker(s);
  }

  /** Off the seat (if any) and out of any emote. */
  private standUp(sessionId: string) {
    this.leaveSeat(sessionId);
    const p = this.bodies.get(sessionId);
    if (p) p.emote = "";
  }

  private leaveSeat(sessionId: string) {
    const p = this.bodies.get(sessionId);
    if (p?.seat) {
      if (this.seated.get(p.seat) === sessionId) this.seated.delete(p.seat);
      p.seat = "";
    }
  }

  /** A dodge roll: allowed once the last one's cooldown is over; the next few moves may cover the extra distance. */
  private handleDodge(client: Client, m: DodgeMessage) {
    const s = this.sessions.get(client.sessionId);
    const p = this.bodies.get(client.sessionId);
    if (!s || !p || p.seat || !isDodgeKind(m?.kind) || !Number.isFinite(m?.dir)) return;
    const now = Date.now();
    // A little slack: the client times its own cooldown and the network jitters.
    if (now < s.dodgeReadyAt - 150) return;
    s.dodgeReadyAt = now + DODGE.cooldown * 1000;
    allowBurst(s, DODGE.distance, DODGE.seconds * 1000 + 600, now);
    p.emote = "";
    p.crouch = false;
    p.roll = (p.roll + 1) % 65536;
    p.rollKind = m.kind;
  }

  /* ---------- Saved positions ---------- */

  /** Saves the spots of Legends who have moved since their last save (at the zone's pace), or all of them (`all`). */
  private saveSpots(all: boolean) {
    for (const [sessionId, s] of this.sessions) {
      const p = this.bodies.get(sessionId);
      if (p) this.saveSpot(s, p, all);
    }
  }

  private saveSpot(s: Session, p: LegendBody, force: boolean) {
    const policy = ZONE_POLICIES.aetheria;
    if (!policy.remembersPosition) return;
    const now = Date.now();
    const last = s.savedSpot;
    // On leaving, any change at all (they come back exactly there); in between, only a real move.
    const [far, turn] = force ? [0.01, 0.01] : [0.5, 0.3];
    const changed =
      !last ||
      Math.hypot(last.x - p.x, last.z - p.z) > far ||
      Math.abs(Math.atan2(Math.sin(last.rotY - p.rotY), Math.cos(last.rotY - p.rotY))) > turn;
    if (!changed || (!force && now - s.savedAt < policy.saveEveryMs)) return;
    const spot = { x: p.x, z: p.z, rotY: p.rotY };
    s.savedSpot = spot;
    s.savedAt = now;
    void getServices()
      .store.saveWhereabouts(s.uid, { spots: { aetheria: { ...spot, at: now } }, updatedAt: now })
      .catch((e: unknown) => console.error("saving position failed", e));
  }

  /** Walk-free trip to a Denizen (used by the 2D view and the "Places" list). */
  private handleTravel(client: Client, m: TravelRequest): HubResponse | { ok: true; x: number; z: number; rotY: number } {
    const s = this.sessions.get(client.sessionId);
    const p = this.bodies.get(client.sessionId);
    const stand = typeof m?.npcId === "string" && m.npcId in NPCS ? npcStand(m.npcId) : undefined;
    if (!s || !p) return { ok: false, error: "Not in Aetheria." };
    if (!stand) return { ok: false, error: "Unknown place." };
    const now = Date.now();
    if (now - s.lastTravelAt < TRAVEL_COOLDOWN_MS) return { ok: false, error: "Catch your breath first." };
    s.lastTravelAt = now;
    const spot = visitSpot(town, stand.id);
    if (!spot) return { ok: false, error: "Unknown place." };
    const { x, z } = spot;
    this.standUp(client.sessionId);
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
    const p = this.bodies.get(client.sessionId);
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
    const p = this.bodies.get(client.sessionId);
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
