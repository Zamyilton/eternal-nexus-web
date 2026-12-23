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
//   Back from the Old Forest through its gate, at that gate.
// - The Forest Gate leads out to the wilds (WildsRoom): the server checks the
//   Legend stands at it and hands them a single-use ticket (world/travel.ts).
// - Canon (Karma & Bounty System): Legends with a bounty are marked above
//   their name, refused service by the Denizens, and detained by the guards
//   (escorted to the Enforcers' Bureau) if they linger. The Bureau, by the
//   Forest Gate, keeps the bounty board and takes the Redemption Fee.
// - World events (world/events.ts): the dragon's flights cross the capital's
//   sky too, and world announcements reach its chat.

import { count, countPlayer } from "../insights";
import { upgradeDisintegration } from "../economy/rules";

import { CloseCode, Room, matchMaker, type AuthContext, type Client } from "@colyseus/core";
import { randomUUID } from "node:crypto";
import { schema, t, type SchemaType } from "@colyseus/schema";
import {
  ADMIN_MESSAGES,
  CAPITAL_INVASION,
  INVASION_MESSAGES,
  INVASION_DEFENDERS,
  WEAPON_RULES,
  apprenticeActive,
  apprenticeVitals,
  apprenticeName,
  type RenameApprenticeRequest,
  houseDoor,
  type InvasionStrikeRequest,
  type InvasionStrikeResponse,
  type InvasionVisual,
  APPRENTICE_MESSAGES,
  CIVIC_QUEST_MESSAGES,
  type CivicQuestRequest,
  isApprenticeTrainer,
  isApprenticeRank,
  isApprenticeDays,
  type HireApprenticeRequest,
  AURA_MESSAGES,
  AURA_SENSE_COOLDOWN_MS,
  auraElement,
  auraSignal,
  sensedBearing,
  sensedPressure,
  setAuraRule,
  type AuraSenseResponse,
  BUILT_FLOORS,
  GEAR,
  GROWTH_MESSAGES,
  HUB_MESSAGES,
  INTERACT_RADIUS,
  PORTAL_FEE_ARCADIA,
  POWER_MESSAGES,
  BOOK_MESSAGES,
  bookName,
  bookSellPrice,
  ITEMS,
  MATERIALS,
  NPCS,
  isCivilianId,
  NPC_TALK_MESSAGES,
  REQUEST_ID_PATTERN,
  SKILLS,
  SOCIAL_MESSAGES,
  aetheriaTown,
  buildOf,
  pathMods,
  gearLookOf,
  isWalkable,
  maxVitals,
  partyStartFloors,
  allowedStartFloors,
  type SharedFloorRequest,
  type SharedFloorResponse,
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
  BOUNTY,
  WILDS_MESSAGES,
  DUEL_ROOM,
  bubbleSpot,
  type DuelGo,
  WORLD_MESSAGES,
  bountyNow,
  redemptionFee,
  standingOf,
  type AdminDragonRequest,
  type BoardResponse,
  type GateRequest,
  type GateResponse,
  type RedeemResponse,
  type StandingMessage,
  type WorldEvent,
  type WorldNow,
  CLASS_TRAINER,
  RANK_MESSAGES,
  ceremonyLines,
  getMartialRank,
  pathTitle,
  shortName,
  subclassName,
  branchName,
  type BeginTrialRequest,
  type BeginTrialResponse,
  type BranchId,
  type CeremonyMessage,
  type ChoosePathRequest,
  type RankedUpMessage,
  type SubclassId,
  type MartialRankTier,
  HOUSE_MESSAGES,
  isIndoors,
  type MoveCopyRequest,
  type MoveCopyResponse,
  type HouseNotice,
  hasRedRoom,
  FRAGMENT_MESSAGES,
  redRoomByReputation,
  redRoomInvitation,
  referralsLeft,
  type RedRoomReferRequest,
} from "@eternal-nexus/shared";
import { grantDetails, grantNexium, registerAdminAccountHandlers, runAdmin, testKit } from "../admin/tools";
import { trackMissions } from "../missions";
import { placeOnSharedFloor } from "./TerraRoom";
import { buyItem, chargePortal, chooseAffinity, grantStartingNexium, learnSkill, markControlsSeen, markGuideDone, readOnly, setSkillBar } from "../economy/rules";
import { applyXp } from "../economy/growth";
import { killApprenticeRule } from "../economy/apprentices";
import { capitalInvasions, type CapitalInvasion } from "../world/capitalInvasions";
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
import { redeemRule } from "../economy/standing";
import { hireApprenticeRule, renameApprenticeRule } from "../economy/apprentices";
import { civicQuestRule } from "../economy/civicQuests";
import { dragonTool, worldEvents, type WorldListener } from "../world/events";
import { attuneRule } from "../economy/powers";
import { bindFragmentsRule, bookNote, readBookRule, sellBookRule } from "../economy/books";
import { issueTicket } from "../world/travel";
import { openByReferral, openByReputation, returnReferral, spendReferral } from "../economy/redRoom";
import { beginTrialRule, ceremonySeenRule, choosePathRule } from "../economy/ranks";
import { issueTrialTicket } from "../trials/tickets";
import { HouseHost } from "../housing/host";
import { HousePlot, registerHouseHandlers, showPlot } from "../housing/rooms";
import { Duels, registerDuelHandlers } from "../pvp/duels";
import { closeBubble, inBubble, openBubble, ticketFor } from "../pvp/bubbles";
import { copies } from "../housing/registry";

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
    auraSignal: t.uint8(),
    auraElement: t.string(),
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
    /** A bounty on them (Nexium now; 0 none): marked above their name (canon). */
    bounty: t.uint32(),
    /** How NPCs see them: "marked", "neutral" or "noble" (karma itself stays hidden, canon). */
    standing: t.string(),
    /** Martial Arts rank (1–10) and path ("Knight · Guardian", or ""), for name tags and the player card. */
    rank: t.uint8(),
    path: t.string(),
    /** The house they're in (its plot id), or "" out in the capital: clients draw only who shares their place. */
    inside: t.string(),
    /** On furniture in a house: "sit", "lie", "sleep" or "floor" (housing/decor.ts PoseKind), or "". `y` is the seat's height. */
    pose: t.string(),
    weaponDrawn: t.boolean(),
    /** Temporary raid-only health; Safe Zone health outside invasions remains full. */
    raidHp: t.uint16(),
  },
  "LegendPresence",
);
export type LegendPresence = SchemaType<typeof LegendPresence>;

/** A duel bubble standing in the capital (onlookers see a dome and the two names; duel/bubble.ts). */
export const DuelBubbleState = schema({ x: t.float32(), z: t.float32(), r: t.float32(), a: t.string(), b: t.string() }, "DuelBubbleState");
export type DuelBubbleState = SchemaType<typeof DuelBubbleState>;

export const CapitalInvader = schema({
  x: t.float32(), z: t.float32(), hp: t.float32(), maxHp: t.float32(),
  rank: t.uint8(), anim: t.string(),
}, "CapitalInvader");
export const CapitalGuard = schema({
  x: t.float32(), z: t.float32(), hp: t.float32(), maxHp: t.float32(),
  rank: t.uint8(), trainer: t.string(), owner: t.string(), name: t.string(), gait: t.uint8(), rotY: t.float32(),
  socialLine: t.string(), socialUntil: t.float64(),
}, "CapitalGuard");

export const CapitalDefenderState = schema({
  x: t.float32(), z: t.float32(), rotY: t.float32(), gait: t.uint8(),
}, "CapitalDefenderState");

export const AetheriaState = schema(
  {
    legends: t.map(LegendPresence),
    /** Houses loaded on the Hearthward's plots (free plots aren't here). */
    plots: t.map(HousePlot),
    /** Duels under way in this copy (their bubbles). */
    bubbles: t.map(DuelBubbleState),
    invaders: t.map(CapitalInvader),
    guards: t.map(CapitalGuard),
    defenders: t.map(CapitalDefenderState),
    invasionEndsAt: t.float64(),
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
  lastAuraSenseAt: number;
  /** One economy request at a time per Legend. */
  busy: boolean;
  /** Where they arrived and their progress at join, for the "hello" reply. */
  welcome: WelcomeMessage;
  /** Their latest saved progress (refreshed by every request that changes it). */
  progress: ProgressDoc;
  /** Since when (ms) they've been in the capital with a bounty (the guards detain those who linger). */
  wantedSince: number | null;
}

export const MAX_LEGENDS = 60;
/** How many chat lines a newcomer sees. */
const CHAT_ON_ARRIVAL = 20;
/** The server's collision radius is a little smaller than the client's, so honest moves never fail. */
const SERVER_WALK_RADIUS = 0.25;
const TRAVEL_COOLDOWN_MS = 2000;

const town = aetheriaTown();
const npcStand = (id: NpcId) => town.npcs.find((n) => n.id === id);
const invasionDefender = (id: string): { x: number; z: number } | undefined => npcStand(id as NpcId);
// NPC stands are intentionally collision-blockers for Legends. Defenders must
// not collide with their OWN 0-height stand while walking away to fight.
// All buildings, props, other NPC stands and player houses stay solid.
const defenderPaths = new Map<string, typeof town>();
for (const id of Object.keys(INVASION_DEFENDERS)) {
  const home = invasionDefender(id);
  if (!home) continue;
  defenderPaths.set(id, {
    ...town,
    blockers: town.blockers.filter((b) =>
      b.h !== 0 || Math.hypot(b.x - home.x, b.z - home.z) > 0.025,
    ),
  });
}
const seatById = new Map(town.seats.map((seat) => [seat.id, seat]));
/** How often the room looks for positions to save, ms (each Legend's own pace is the zone policy's). */
const SAVE_SWEEP_MS = 5000;

export class AetheriaRoom extends Room<{ state: AetheriaState }> {
  override maxClients = MAX_LEGENDS;
  override maxMessagesPerSecond = 40;
  override state = new AetheriaState();
  private sessions = new Map<string, Session>();
  private chat = new RoomChat(this, HUB_MESSAGES.chatLine);
  private raid: CapitalInvasion | null = null;
  private raidStrikes = new Map<string, number>();
  private raidSupportReady = new Map<string, number>();
  private contributions = new Map<string, Map<string, number>>();
  private npcReady = new Map<string, number>();
  private raidDamageReady = new Map<string, number>();
  private raidHp = new Map<string, number>();
  private armedUntil = new Map<string, number>();
  private guardNext = new Map<string, number>();
  private guardSocialNext = new Map<string, number>();
  /** Duel challenges in this copy; an accepted one opens a bubble (pvp/duels.ts, pvp/bubbles.ts). */
  private duels!: Duels;
  /** Who sits where: seat id → session id. */
  private seated = new Map<string, string>();
  /** Player houses on the Hearthward's plots, in this copy of the capital. */
  houses!: HouseHost;

  override onCreate() {
    monitorSessions(this, (client) => this.sessions.get(client.sessionId));
    this.houses = new HouseHost(
      {
        zone: "aetheria",
        roomId: this.roomId,
        body: (sid) => {
          const p = this.state.legends.get(sid);
          return p && this.sessions.has(sid) ? { x: p.x, z: p.z, rotY: p.rotY } : null;
        },
        place: (sid, spot) => this.place(sid, spot),
        setInside: (sid, plotId) => {
          const p = this.state.legends.get(sid);
          if (p) p.inside = plotId;
        },
        showPlot: (plot, view) => showPlot(this.state.plots, plot, view),
        send: (sid, type, message) => this.clients.getById(sid)?.send(type, message),
        progressChanged: (sid, progress) => {
          const s = this.sessions.get(sid);
          if (s) this.applyProgress(s.uid, progress);
        },
        legends: () => this.sessions.size,
        capacity: () => this.maxClients,
        pose: (sid, pose) => this.setPose(sid, pose),
        key: (sid) => sid,
        // The capital is a Safe Zone: health and mana are always full here.
        restore: () => {},
        fighter: (sid) => {
          const s = this.sessions.get(sid);
          if (!s) return null;
          const build = buildOf(s.progress);
          const mods = pathMods(s.progress);
          return { classId: s.classId, stats: build.stats, power: build.power, damage: mods.damage, crit: mods.crit, critDamage: mods.critDamage, skills: s.progress.skills };
        },
        refreshLook: async (sid) => {
          const s = this.sessions.get(sid);
          const legend = s ? await getServices().store.loadLegend(s.uid) : null;
          const p = this.state.legends.get(sid);
          if (legend && p) p.appearance = JSON.stringify(legend.appearance);
        },
      },
      town.plots,
    );
    registerHouseHandlers(
      this,
      () => this.houses,
      (client) => this.sessions.has(client.sessionId),
    );
    this.onMessage(HOUSE_MESSAGES.moveCopy, (client, m: MoveCopyRequest) => this.handleMoveCopy(client, m));
    sky().listeners.add(this.onSky);
    this.onMessage(INVASION_MESSAGES.strike, (client, m: InvasionStrikeRequest) => this.strikeInvader(client, m));
    this.onMessage(INVASION_MESSAGES.support, (client) => this.supportCapital(client));
    this.onMessage(HUB_MESSAGES.hello, (client) => {
      const welcome = this.sessions.get(client.sessionId)?.welcome ?? null;
      // The sky (clock and weather) once the client is listening; changes follow as they happen.
      if (welcome) {
        client.send(SKY_MESSAGES.state, sky().state("aetheria"));
        client.send(WORLD_MESSAGES.now, { serverTime: Date.now(), events: worldEvents().current() } satisfies WorldNow);
        // A rank passed in a trial: the trainer presents it now that they're back.
        this.clock.setTimeout(() => this.presentRank(client), 1500);
      }
      return welcome;
    });
    this.onMessage(HUB_MESSAGES.move, (client, message: MoveMessage) => this.handleMove(client, message));
    this.onMessage(AURA_MESSAGES.change, (client, m: { mode: unknown; requestId: string }) =>
      this.economy(client, (session) => {
        if (!validRequestId(m?.requestId)) return Promise.resolve({ ok: false as const, error: "Bad request." });
        return getServices().store.mutate(session.uid, `aura-${m.requestId}`, (progress) => setAuraRule(progress, m.mode));
      }),
    );
    this.onMessage(AURA_MESSAGES.sense, (client): AuraSenseResponse => {
      const session = this.sessions.get(client.sessionId);
      const me = this.state.legends.get(client.sessionId);
      if (!session || !me) return { ok: false, error: "Not in Aetheria." };
      const now = Date.now();
      if (now - session.lastAuraSenseAt < AURA_SENSE_COOLDOWN_MS) return { ok: false, error: "Let your senses settle before scanning again." };
      session.lastAuraSenseAt = now;
      const reach = Math.min(32, 12 + (session.progress.stats.perception || 0) * 0.08);
      const candidates: Array<import("@eternal-nexus/shared").AuraSenseEntry & { metres: number }> = [];
      for (const [id, other] of this.sessions) {
        if (id === client.sessionId || other.uid === session.uid) continue;
        const body = this.state.legends.get(id);
        if (!body || body.inside !== me.inside) continue;
        const dx = body.x - me.x;
        const dz = body.z - me.z;
        const metres = Math.hypot(dx, dz);
        const signal = auraSignal(other.progress, now);
        if (signal <= 0 || metres > Math.min(reach, 6 + signal * 0.25)) continue;
        candidates.push({
          name: other.name, element: auraElement(other.progress, other.classId),
          bearing: sensedBearing(dx, dz), pressure: sensedPressure(signal, metres),
          range: metres < 6 ? "close" : metres < 15 ? "near" : "distant", metres,
        });
      }
      candidates.sort((a, b) => a.metres - b.metres);
      return { ok: true, reach: Math.round(reach), nearby: candidates.slice(0, 8).map(({ metres: _metres, ...entry }) => entry) };
    });
    this.onMessage(HUB_MESSAGES.emote, (client, m: EmoteRequest) => this.handleEmote(client, m));
    this.onMessage(HUB_MESSAGES.sit, (client, m: SitRequest) => this.handleSit(client, m));
    this.onMessage(HUB_MESSAGES.stand, (client) => this.handleStand(client));
    this.onMessage(HUB_MESSAGES.dodge, (client, m: DodgeMessage) => this.handleDodge(client, m));
    // The Light Orb: a learned skill, free to use in the capital (a Safe Zone keeps mana full).
    this.onMessage(HUB_MESSAGES.light, (client, m: LightRequest): LightResponse => {
      const s = this.sessions.get(client.sessionId);
      const p = this.state.legends.get(client.sessionId);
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
    this.onMessage(GROWTH_MESSAGES.focusForm, (client, m: { mode: string; requestId: string }) =>
      this.economy(client, (session) => {
        if (!validRequestId(m?.requestId)) return Promise.resolve({ ok: false as const, error: "Bad request." });
        if (session.classId !== "mage") return Promise.resolve({ ok: false as const, error: "Only Mages use a compact focus." });
        if (m.mode !== "staff" && m.mode !== "wand") return Promise.resolve({ ok: false as const, error: "Choose staff or wand." });
        return getServices().store.mutate(session.uid, `focus-${m.requestId}`, (p) => {
          const equipped = p.gear.find((piece) => piece.id === p.equipped.weapon);
          const model = equipped ? GEAR[equipped.base]?.look : undefined;
          if (model && (model.kind !== "weapon" || !model.model.startsWith("staff")))
            return { ok: false as const, error: "Equip a staff to transform it." };
          if (p.focusForm === (m.mode === "wand" ? "wand" : undefined))
            return { ok: true as const, progress: p, changed: false };
          const { focusForm: _previous, ...copy } = p;
          return { ok: true as const, progress: m.mode === "wand" ? { ...copy, focusForm: "wand" as const } : copy, changed: true };
        });
      }),
    );
    this.onMessage(GROWTH_MESSAGES.disintegrationUpgrade, (client, m: { requestId: string }) =>
      this.economy(client, (session) => {
        if (!validRequestId(m?.requestId)) return Promise.resolve({ ok: false as const, error: "Bad request." });
        if (!this.isNear(client, "thalorin")) return Promise.resolve({ ok: false as const, error: "Visit Thalorin at the Mage Tower to refine this spell." });
        return getServices().store.mutate(session.uid, `disintegration-upgrade-${m.requestId}`, (progress) =>
          upgradeDisintegration(progress, session.classId));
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
    this.clock.setInterval(() => {
      this.saveSpots(false);
      for (const [id, session] of this.sessions) {
        const body = this.state.legends.get(id);
        if (body) {
          body.auraSignal = auraSignal(session.progress);
          body.auraElement = body.auraSignal > 0 ? auraElement(session.progress, session.classId) : "";
        }
      }
    }, SAVE_SWEEP_MS);

    this.onMessage(HUB_MESSAGES.learn, (client, message: LearnSkillRequest) =>
      this.economy(client, async (s) => {
        const skill = typeof message?.skillId === "string" ? SKILLS[message.skillId] : undefined;
        if (!skill) return { ok: false, error: "That skill isn't taught here." };
        if (!validRequestId(message.requestId)) return { ok: false, error: "Bad request." };
        if (wanted(s)) return { ok: false, error: refusal(NPCS[skill.trainer].name) };
        if (!this.isNear(client, skill.trainer)) return { ok: false, error: `Stand next to ${NPCS[skill.trainer].name} to train.` };
        const out = await getServices().store.mutate(s.uid, `skill-${message.requestId}`, (p) => learnSkill(p, s.classId, skill.id));
        if (out.ok && !out.duplicate) void trackMissions(s.uid, [{ kind: "purchase" }]);
        return out;
      }),
    );

    // Apprentices are recruited only in person at real instructors, charged in one idempotent transaction.
    this.onMessage(APPRENTICE_MESSAGES.hire, (client, m: HireApprenticeRequest) =>
      this.economy(client, (s) => {
        if (!m || !isApprenticeTrainer(m.trainer) || !isApprenticeRank(m.rank) || !isApprenticeDays(m.days) || !validRequestId(m.requestId))
          return Promise.resolve({ ok: false as const, error: "Choose a valid apprentice rank and hire period." });
        if (wanted(s)) return Promise.resolve({ ok: false as const, error: refusal(NPCS[m.trainer].name) });
        if (!this.isNear(client, m.trainer)) return Promise.resolve({ ok: false as const, error: `Stand next to ${NPCS[m.trainer].name} to recruit an apprentice.` });
        return getServices().store.mutate(s.uid, `apprentice-${m.requestId}`, hireApprenticeRule(m, Date.now(), `ap-${randomUUID().replace(/-/g, "")}`));
      }),
    );

    this.onMessage(APPRENTICE_MESSAGES.rename, (client, m: RenameApprenticeRequest) =>
      this.economy(client, s => {
        if (!validRequestId(m?.requestId)) return Promise.resolve({ ok: false as const, error: "Bad request." });
        return getServices().store.mutate(s.uid, `apprentice-name-${m.requestId}`, renameApprenticeRule(m.name));
      }),
    );

    // Martial Arts ranks: a trial with the class's trainer, a path to choose, a rank to receive.
    // Resident-specific commissions: distinct from the daily board, and paid
    // only after stored combat/floor records prove the objective complete.
    this.onMessage(CIVIC_QUEST_MESSAGES.act, (client, m: CivicQuestRequest) =>
      this.economy(client, s => {
        if (!m || !isCivilianId(m.id) || (m.op !== "accept" && m.op !== "claim") ||
            !validRequestId(m.requestId))
          return Promise.resolve({ ok: false as const, error: "Invalid resident commission." });
        if (wanted(s)) return Promise.resolve({ ok: false as const, error: "This Denizen won't deal with a wanted Legend." });
        return getServices().store.mutate(s.uid, `civic-${m.requestId}`, civicQuestRule(m, Date.now()));
      }),
    );

    this.onMessage(RANK_MESSAGES.begin, (client, m: BeginTrialRequest) => this.handleBeginTrial(client, m));
    this.onMessage(RANK_MESSAGES.choose, (client, m: ChoosePathRequest) =>
      this.economy(client, async (s) => {
        if (!validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
        const trainer = CLASS_TRAINER[s.classId];
        if (wanted(s)) return { ok: false, error: refusal(NPCS[trainer].name) };
        if (!this.isNear(client, trainer)) return { ok: false, error: `Stand next to ${NPCS[trainer].name} to choose your path.` };
        const req = m.subclass !== undefined ? { subclass: m.subclass } : { branch: m.branch };
        const out = await getServices().store.mutate(s.uid, `path-${m.requestId}`, (p) => choosePathRule(p, s.classId, req));
        if (out.ok && !out.duplicate) {
          const chosen = req.subclass ? subclassName(s.classId, req.subclass as SubclassId) : branchName(req.branch as BranchId);
          this.chat.system(`${s.name} has chosen the path of the ${chosen}.`);
        }
        return out;
      }),
    );
    this.onMessage(RANK_MESSAGES.ceremonySeen, (client) =>
      this.economy(client, (s) => getServices().store.mutate(s.uid, null, ceremonySeenRule)),
    );

    this.onMessage(HUB_MESSAGES.buy, (client, message: BuyItemRequest) =>
      this.economy(client, async (s) => {
        const id = typeof message?.itemId === "string" ? message.itemId : "";
        const item = ITEMS[id];
        const seller = item?.seller ?? (MATERIALS[id]?.price != null ? "market-trader" : undefined);
        if (!seller) return { ok: false, error: "That item isn't sold here." };
        if (!validRequestId(message.requestId)) return { ok: false, error: "Bad request." };
        if (wanted(s)) return { ok: false, error: refusal(NPCS[seller].name) };
        if (!this.isNear(client, seller)) return { ok: false, error: `Visit the ${NPCS[seller].name} to buy this.` };
        const out = await getServices().store.mutate(s.uid, `item-${message.requestId}`, (p) => buyItem(p, id, Number(message.quantity)));
        if (out.ok && !out.duplicate) void trackMissions(s.uid, [{ kind: "purchase" }]);
        return out;
      }),
    );

    this.onMessage(HUB_MESSAGES.controlsSeen, (client) =>
      this.economy(client, (s) => getServices().store.mutate(s.uid, null, markControlsSeen)),
    );
    this.onMessage(HUB_MESSAGES.terraShared, (client, m: SharedFloorRequest) => this.handleSharedFloor(client, m));
    this.onMessage(HUB_MESSAGES.guideDone, (client) =>
      this.economy(client, (s) => getServices().store.mutate(s.uid, null, markGuideDone)),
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
        if (wanted(s)) return { ok: false, error: refusal(NPCS[base.seller].name) };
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
        if (wanted(s)) return { ok: false, error: refusal(NPCS["market-trader"].name) };
        return getServices().store.mutate(s.uid, `sell-${m.requestId}`, (p) => sellToMarket(p, m.gear, m.items));
      }),
    );
    this.onMessage(GROWTH_MESSAGES.upgrade, (client, m: UpgradeRequest) =>
      this.economy(client, async (s) => {
        if (typeof m?.gearId !== "string" || !validRequestId(m.requestId)) return { ok: false, error: "Bad request." };
        if (!this.isNear(client, "blacksmith")) return { ok: false, error: "Visit the Blacksmith to upgrade gear." };
        if (wanted(s)) return { ok: false, error: refusal(NPCS.blacksmith.name) };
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
        if (wanted(s)) return { ok: false, error: refusal(NPCS.reallocator.name) };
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
    this.onMessage(HUB_MESSAGES.redRoomRefer, (client, message: RedRoomReferRequest) => this.referToRedRoom(client, message));
    this.onMessage(HUB_MESSAGES.chat, (client, message: ChatSendRequest): ChatResponse => this.chat.say(client, message?.text));
    this.onMessage(
      HUB_MESSAGES.report,
      (client, message: ReportRequest): Promise<ReportResponse> => this.chat.report(client, message?.messageId, message?.reason),
    );
    registerSocialHandlers(
      this,
      (client) => this.sessions.get(client.sessionId)?.uid,
      (client) => {
        const p = this.state.legends.get(client.sessionId);
        return !!p && Math.hypot(p.x - town.guildHall.stand.x, p.z - town.guildHall.stand.z) < INTERACT_RADIUS + 1;
      },
    );
    // Duels (canon: anywhere, Safe Zones included). The capital has no fighting, so an accepted duel forms a bubble (DuelRoom) at the spot.
    this.duels = new Duels({
      body: (uid) => {
        for (const [sid, x] of this.sessions) {
          if (x.uid !== uid) continue;
          const p = this.state.legends.get(sid);
          return p && !p.inside ? { id: sid, x: p.x, z: p.z, alive: true } : null;
        }
        return null;
      },
      name: (uid) => socialHub().displayName(uid),
      send: (uid, type, message) => {
        for (const [sid, x] of this.sessions) if (x.uid === uid) this.clients.getById(sid)?.send(type, message);
      },
      announce: (text) => this.chat.system(text),
      now: () => Date.now(),
      bubble: (a, b) => this.openDuelBubble(a, b),
    });
    registerDuelHandlers(
      this,
      this.duels,
      (client) => this.sessions.get(client.sessionId)?.uid ?? null,
      (uid) => [...this.sessions.values()].some((x) => x.uid === uid),
    );
    this.onMessage(SOCIAL_MESSAGES.partyRun, (client, message: PartyRunRequest) => this.handlePartyRun(client, message));

    // Out to the wilds through the Forest Gate; the Enforcers' Bureau beside it.
    // Canon's Special Powers: attune Power Shards into the next ability (economy/powers.ts).
    this.onMessage(POWER_MESSAGES.attune, (client, m: { power?: unknown; requestId?: unknown }) =>
      this.economy(client, async (s) => {
        if (!validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
        return getServices().store.mutate(s.uid, `power-${m.requestId}`, attuneRule(m?.power));
      }),
    );
    // Skill Books, Scrolls and skill cores (skillBooks.ts): read one, or sell it to the Grand Library.
    this.onMessage(BOOK_MESSAGES.read, (client, m: { skill?: unknown; requestId?: unknown }) =>
      this.economy(client, async (s) => {
        if (!validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
        const out = await getServices().store.mutate(s.uid, `book-${m.requestId}`, readBookRule(m?.skill, s.classId));
        return out.ok ? { ...out, note: bookNote(String(m.skill)) } : out;
      }),
    );
    // Skill fragments (skillFragments.ts): a full set binds into its core.
    this.onMessage(FRAGMENT_MESSAGES.bind, (client, m: { skill?: unknown; requestId?: unknown }) =>
      this.economy(client, async (s) => {
        if (!validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
        const out = await getServices().store.mutate(s.uid, `bind-${m.requestId}`, bindFragmentsRule(m?.skill, s.classId));
        return out.ok ? { ...out, note: `The fragments fuse into a ${bookName(String(m.skill))}. Absorb it to learn the skill.` } : out;
      }),
    );
    this.onMessage(BOOK_MESSAGES.sell, (client, m: { skill?: unknown; requestId?: unknown }) =>
      this.economy(client, async (s) => {
        if (!validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
        const id = String(m?.skill ?? "");
        const out = await getServices().store.mutate(s.uid, `booksell-${m.requestId}`, sellBookRule(id));
        return out.ok ? { ...out, note: `The Grand Library pays ${bookSellPrice(id).toLocaleString()} Nexium for the ${bookName(id)}.` } : out;
      }),
    );
    this.onMessage(WILDS_MESSAGES.gate, (client, m: GateRequest) =>
      m?.gateId === "arcadia" ? this.portalToArcadia(client) : this.handleGate(client, m),
    );
    this.onMessage(WILDS_MESSAGES.board, (client): BoardResponse => {
      const s = this.sessions.get(client.sessionId);
      if (!s) return { ok: false, error: "Not in Aetheria." };
      const amount = bountyNow(s.progress.bounty, Date.now());
      return { ok: true, bounties: socialHub().board(Date.now()), mine: amount > 0 ? { amount, fee: redemptionFee(amount) } : null };
    });
    this.onMessage(WILDS_MESSAGES.redeem, (client) => this.handleRedeem(client));
    // The guards: a bounty Legend who lingers is escorted to the Bureau.
    this.clock.setInterval(() => this.patrol(), 5000);
    // The dragon crosses this sky too; world news reaches this chat.
    worldEvents().start();
    capitalInvasions().start();
    capitalInvasions().listeners.add(this.onCapitalInvasion);
    const ongoing = capitalInvasions().current();
    if (ongoing) this.onCapitalInvasion(ongoing);
    this.clock.setInterval(() => this.stepCapitalRaid(), 100);
    worldEvents().listeners.add(this.onWorld);
    worldEvents().announcers.add(this.onAnnounce);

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
    this.onMessage(ADMIN_MESSAGES.capitalInvasion, (client) =>
      runAdmin(this.actor(client), "capitalInvasion", { location: "aetheria" }, "aetheria", () => {
        const raid = capitalInvasions().trigger();
        return raid ? { ok: true, note: "Capital invasion triggered. PvP remains disabled." } : { ok: false, error: "An invasion is already active." };
      }),
    );
    this.onMessage(ADMIN_MESSAGES.dragon, (client, m: AdminDragonRequest) =>
      runAdmin(this.actor(client), "dragon", { kind: String(m?.kind) }, "aetheria", () => dragonTool(m)),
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
  /** Legends whose Red Room door is being opened right now (so it opens once). */
  private redRoomOpening = new Set<string>();
  private onProgress: ProgressListener = () => {};
  /** The sky: everyone in the capital sees the same clock and weather. */
  private onSky: SkyListener = (zone, state) => {
    if (zone === "aetheria") this.broadcast(SKY_MESSAGES.state, state);
  };

  /** A copy joins the server-controlled invasion; PvP routes remain deliberately untouched. */
  private onCapitalInvasion = (raid: CapitalInvasion) => {
    this.raid = raid;
    this.state.invasionEndsAt = raid.endsAt;
    this.raidStrikes.clear();
    this.raidSupportReady.clear();
    this.raidDamageReady.clear();
    this.state.invaders.clear();
    this.state.defenders.clear();
    // These are real public server-synced combat positions, not cosmetic
    // client-only hops. Defenders pursue a hostile mob during raids.
    for (const id of Object.keys(INVASION_DEFENDERS)) {
      const stand = invasionDefender(id);
      if (!stand) continue;
      const actor = new CapitalDefenderState();
      actor.x = stand.x;
      actor.z = stand.z;
      actor.rotY = 0;
      actor.gait = 0;
      this.state.defenders.set(id, actor);
    }
    this.contributions.clear();
    this.npcReady.clear();
    this.raidHp.clear();
    for (const p of this.state.legends.values()) p.raidHp = 100;
    // Spawn in the streets near defenders, never on a loaded house or another Legend.
    const anchors = (["kaelan", "thalorin", "rorik", "lyanna", "seraphina"] as const)
      .map((id) => invasionDefender(id)).filter((n): n is NonNullable<typeof n> => Boolean(n));
    if (!anchors.length) return;
    for (let i = 0; i < CAPITAL_INVASION.invadersPerCopy; i++) {
      const anchor = anchors[i % anchors.length]!;
      let x = anchor.x, z = anchor.z;
      for (let k = 0; k < 30; k++) {
        const angle = (i * 1.71 + k * 1.37) % (Math.PI * 2);
        const radius = 4 + (k % 7);
        const nx = anchor.x + Math.sin(angle) * radius;
        const nz = anchor.z + Math.cos(angle) * radius;
        if (this.houses.walkable(nx, nz, 0.8, (bx, bz) => isWalkable(town, bx, bz, 0.8))) {
          x = nx; z = nz; break;
        }
      }
      const mob = new CapitalInvader();
      mob.x = x; mob.z = z;
      mob.maxHp = CAPITAL_INVASION.invaderHp * (1 + (i % 3) * 0.38);
      mob.hp = mob.maxHp;
      mob.rank = (i % 3) + 1;
      mob.anim = "walk";
      this.state.invaders.set(`${raid.id}-${i}`, mob);
    }
    this.chat.system("Aetheria is under attack! Strike invaders in the streets. The capital remains a PvP Safe Zone and homes are protected.");
  };

  /** Attack requests contain no damage, position, NPC target or currency. */
  private strikeInvader(client: Client, m: InvasionStrikeRequest): InvasionStrikeResponse {
    const s = this.sessions.get(client.sessionId), p = this.state.legends.get(client.sessionId);
    if (!s || !p || p.inside || !this.raid || Date.now() >= this.raid.endsAt)
      return { ok: false, error: "No invaders in reach." };
    const now = Date.now();
    if (now < (this.raidStrikes.get(client.sessionId) ?? 0)) return { ok: false, error: "Recover before attacking again." };
    let id = typeof m?.id === "string" ? m.id : "";
    let enemy = this.state.invaders.get(id);
    // Explicit targets must be real, live invaders. A Legend's session ID,
    // a guessed monster ID, or a stale/dead mob must never become a valid hit.
    if (id && !enemy) return { ok: false, error: "That invader is no longer there." };
    if (!enemy) {
      let nearest: number = CAPITAL_INVASION.strikeReach;
      for (const [key, invader] of this.state.invaders) {
        const distance = Math.hypot(invader.x - p.x, invader.z - p.z);
        if (distance < nearest) { nearest = distance; id = key; enemy = invader; }
      }
    }
    if (!enemy || Math.hypot(enemy.x - p.x, enemy.z - p.z) > CAPITAL_INVASION.strikeReach)
      return { ok: false, error: "Walk toward an invader to attack." };
    this.raidStrikes.set(client.sessionId, now + CAPITAL_INVASION.strikeCooldownMs);
    this.armedUntil.set(client.sessionId, now + WEAPON_RULES.sheatheAfterMs);
    p.weaponDrawn = true;
    const fighter = buildOf(s.progress);
    const damage = Math.max(4, Math.floor(8 + s.progress.level * 0.8 + fighter.power * 0.2 +
      (s.classId === "mage" ? fighter.stats.intelligence : s.classId === "merchant" ? fighter.stats.luck : fighter.stats.strength) * 0.6));
    this.hitInvader(id, damage, s.uid, false);
    return { ok: true, damage, hp: Math.max(0, enemy.hp) };
  }

  /** Accessible fallback: rally the Denizens via a battle signal. This is not a melee hit,
   * doesn't move the player, has a longer cooldown and never targets other Legends. */
  private supportCapital(client: Client): InvasionStrikeResponse {
    const s = this.sessions.get(client.sessionId);
    const p = this.state.legends.get(client.sessionId);
    const now = Date.now();
    if (!s || !p || p.inside || !this.raid || now >= this.raid.endsAt)
      return { ok: false, error: "You must be outside in the capital during an invasion." };
    if (now < (this.raidSupportReady.get(client.sessionId) ?? 0))
      return { ok: false, error: "Your battle signal is still recovering." };
    const first = this.state.invaders.entries().next().value;
    if (!first) return { ok: false, error: "The capital is already secure." };
    this.raidSupportReady.set(client.sessionId, now + CAPITAL_INVASION.supportCooldownMs);
    const [id, enemy] = first;
    // Rally damage is a server-controlled assist credited to the sender, not a client skill.
    this.hitInvader(id, CAPITAL_INVASION.supportDamage, s.uid, true);
    return { ok: true, damage: CAPITAL_INVASION.supportDamage, hp: Math.max(0, enemy.hp) };
  }

  /** Called exclusively by real Legends, server-controlled Denizens and hired guards. */
  private hitInvader(id: string, damage: number, uid: string | null, denizen: boolean, source?: string, attackerId?: string) {
    const mob = this.state.invaders.get(id), raid = this.raid;
    if (!mob || !raid || !Number.isFinite(damage) || damage <= 0) return;
    mob.hp = Math.max(0, mob.hp - damage);
    mob.anim = "hit";
    if (uid) {
      const list = this.contributions.get(id) ?? new Map<string, number>();
      list.set(uid, (list.get(uid) ?? 0) + Math.round(damage));
      this.contributions.set(id, list);
    }
    this.broadcast(INVASION_MESSAGES.fx, { kind: "strike", by: source ?? (denizen ? "Apprentice" : "Legend"), id, x: mob.x, z: mob.z, damage, denizen, ...(attackerId ? { attackerId } : {}) } satisfies InvasionVisual);
    if (mob.hp > 0) return;
    this.state.invaders.delete(id);
    this.broadcast(INVASION_MESSAGES.fx, { kind: "fall", id, x: mob.x, z: mob.z } satisfies InvasionVisual);
    const winners = this.contributions.get(id) ?? new Map<string, number>();
    this.contributions.delete(id);
    for (const [winner, dealt] of winners) if (dealt > 0) void this.rewardInvader(winner, raid.id, id, dealt);
    console.info(`[invasion:kill] raid=${raid.id} mob=${id} helpers=${winners.size} damage=${damage}`);
  }

  private async rewardInvader(uid: string, eventId: string, id: string, dealt: number) {
    const { playerXpPerKill: xp, playerNexiumPerKill: nexium, playerSealsPerKill: seals } = CAPITAL_INVASION;
    try {
      const out = await getServices().store.mutate(uid, `invasion-${id}`, (current) => {
        const p = structuredClone(current);
        applyXp(p, xp);
        p.nexium += nexium;
        p.invasionSeals = (p.invasionSeals ?? 0) + seals;
        return { ok: true as const, progress: p, changed: true,
          entry: { kind: "invasion" as const, ref: id, quantity: seals, nexium, balanceAfter: p.nexium } };
      });
      if (out.ok && !out.duplicate) {
        this.applyProgress(uid, out.progress);
        socialHub().notice(uid, `Capital defended: +${xp} XP, +${nexium} Nexium, +${seals} Invasion Seal.`);
        console.info(`[invasion:reward] event=${eventId} uid=${uid} damage=${dealt} xp=${xp} nexium=${nexium} seals=${seals}`);
      }
    } catch (error) { console.error("crediting capital invasion reward failed", error); }
  }

  /** Mirrors the server's one live hire, including in the protected capital. */
  private syncCapitalGuard(uid: string, progress: ProgressDoc) {
    for (const [id, guard] of [...this.state.guards]) if (this.sessions.get(guard.owner)?.uid === uid &&
      (!apprenticeActive(progress.apprentice) || id !== progress.apprentice?.id)) this.state.guards.delete(id);
    const a = progress.apprentice;
    if (!apprenticeActive(a)) return;
    const person = [...this.sessions].find(([, s]) => s.uid === uid);
    if (!person) return;
    const presence = this.state.legends.get(person[0]);
    if (!presence) return;
    const current = this.state.guards.get(a.id);
    if (current) { current.name = apprenticeName(a, person[1].name); current.trainer = a.trainer; return; }
    const guard = new CapitalGuard();
    guard.name = apprenticeName(a, person[1].name);
    guard.owner = person[0]; // ephemeral public session id, never expose Firebase account uid
    guard.rank = a.rank;
    guard.trainer = a.trainer;
    guard.maxHp = apprenticeVitals(a.rank).hp;
    guard.hp = guard.maxHp;
    guard.x = presence.x + 1.3;
    guard.z = presence.z + 1.3;
    guard.gait = 0;
    guard.rotY = presence.rotY;
    guard.socialLine = "";
    guard.socialUntil = 0;
    this.state.guards.set(a.id, guard);
  }

  /** Server-approved greetings while both nearby employers are standing
   * still; passive Denizens never leave public walkable streets for chats. */
  private socializeCapitalGuards(now: number) {
    const guards = [...this.state.guards];
    for (const [id, guard] of guards) {
      if (guard.socialUntil && guard.socialUntil <= now) { guard.socialLine = ""; guard.socialUntil = 0; }
      if (guard.socialUntil > now || (this.guardSocialNext.get(id) ?? 0) > now || guard.gait) continue;
      const a = this.state.legends.get(guard.owner);
      if (!a || a.inside || a.gait || Math.hypot(a.x - guard.x, a.z - guard.z) > 9) continue;
      for (const [otherId, peer] of guards) {
        if (otherId === id || peer.owner === guard.owner || peer.socialUntil > now || peer.gait ||
            (this.guardSocialNext.get(otherId) ?? 0) > now) continue;
        const b = this.state.legends.get(peer.owner);
        if (!b || b.inside || b.gait || Math.hypot(b.x - peer.x,b.z - peer.z)>9 ||
            Math.hypot(a.x-b.x,a.z-b.z)>14 ||
            Math.hypot(guard.x-peer.x,guard.z-peer.z)>6) continue;
        const gap = Math.hypot(guard.x-peer.x,guard.z-peer.z);
        if (gap > 2.7) for (const [p,q] of [[guard,peer],[peer,guard]] as const) {
          const dx=(q.x-p.x)/gap, dz=(q.z-p.z)/gap;
          const nx=p.x+dx*Math.min(.6,(gap-2.7)/2), nz=p.z+dz*Math.min(.6,(gap-2.7)/2);
          if (this.houses.walkable(nx,nz,.35,(x,z)=>isWalkable(town,x,z,.35))) { p.x=nx;p.z=nz;p.gait=1; }
        }
        guard.rotY=Math.atan2(peer.x-guard.x,peer.z-guard.z);
        peer.rotY=Math.atan2(guard.x-peer.x,guard.z-peer.z);
        guard.socialLine="Good day. How fares your charge?";
        peer.socialLine="Well enough. May yours stay safe.";
        guard.socialUntil=now+5500; peer.socialUntil=now+5500;
        this.guardSocialNext.set(id,now+36_000);
        this.guardSocialNext.set(otherId,now+36_000);
        break;
      }
    }
    if (this.guardSocialNext.size > 160)
      for (const [id, until] of this.guardSocialNext) if (until < now) this.guardSocialNext.delete(id);
  }

  private stepCapitalRaid() {
    const now = Date.now();
    for (const [sid, until] of [...this.armedUntil])
      if (now >= until) { this.armedUntil.delete(sid); const p = this.state.legends.get(sid); if (p) p.weaponDrawn = false; }

    // Hired guards follow outside, or protect their owner's loaded house door.
    for (const [id, g] of [...this.state.guards]) {
      const s = this.sessions.get(g.owner);
      const presence = this.state.legends.get(g.owner);
      if (!s || !presence || !apprenticeActive(s.progress.apprentice)) { this.state.guards.delete(id); continue; }
      const loaded = this.houses.houses().find((h) => h.ownerUid === s.uid);
      const door = presence.inside && loaded ? houseDoor(loaded.plot, loaded.type) : null;
      // Melee guards must approach an invader before swinging. Before this,
      // they could deal sword damage from ten metres away while standing idle.
      let foeId: string | null = null;
      let closest = 10;
      if (this.raid) for (const [key, mob] of this.state.invaders) {
        const d = Math.hypot(mob.x - g.x, mob.z - g.z);
        if (d < closest) { closest = d; foeId = key; }
      }
      const enemy = foeId ? this.state.invaders.get(foeId) : null;
      const goal = enemy && !presence.inside ? { x: enemy.x, z: enemy.z } : door ?? { x: presence.x + 1.8, z: presence.z + 1.8 };
      const stop = enemy && !presence.inside ? 2.4 : 1.0;
      const distance = Math.hypot(g.x - goal.x, g.z - goal.z);
      if (distance > 25 && !enemy) { g.x = goal.x; g.z = goal.z; g.gait = 0; }
      else if (distance > stop) {
        const step = Math.min(distance - stop, apprenticeVitals(g.rank).speed * 0.1);
        let advanced = false;
        for (const angle of [0, 0.35, -0.35, 0.8, -0.8, 1.3, -1.3]) {
          const dx = (goal.x - g.x) / distance, dz = (goal.z - g.z) / distance;
          const ox = dx * Math.cos(angle) - dz * Math.sin(angle);
          const oz = dx * Math.sin(angle) + dz * Math.cos(angle);
          const nx = g.x + ox * step, nz = g.z + oz * step;
          if (this.houses.walkable(nx, nz, 0.35, (x, z) => isWalkable(town, x, z, 0.35))) {
            g.x = nx; g.z = nz; g.rotY = Math.atan2(ox, oz); advanced = true; break;
          }
        }
        g.gait = advanced ? 1 : 0;
      } else g.gait = 0;
      if (!this.raid || now < (this.guardNext.get(id) ?? 0)) continue;
      const nearest = foeId && this.state.invaders.get(foeId);
      if (nearest && Math.hypot(nearest.x - g.x, nearest.z - g.z) <= 3.1) {
        this.guardNext.set(id, now + 1500);
        g.rotY = Math.atan2(nearest.x - g.x, nearest.z - g.z);
        const damage = apprenticeVitals(g.rank).damage;
        this.hitInvader(foeId!, damage, s.uid, true, g.name, id);
        console.info(`[apprentice:invasion] rank=${g.rank} target=${foeId} monsterDamage=${damage} pvpDamage=${Math.round(damage * 0.13)}`);
      }
    }
    if (!this.raid) this.socializeCapitalGuards(now);
    if (!this.raid) return;
    if (now >= this.raid.endsAt || this.state.invaders.size === 0) {
      const cleared = this.state.invaders.size === 0;
      this.raid = null;
      this.state.invaders.clear();
      this.state.defenders.clear();
      this.state.invasionEndsAt = 0;
      this.contributions.clear();
      this.chat.system(cleared ? "The capital is secure! The invaders have been repelled." : "The invading horde has retreated. Aetheria stands.");
      return;
    }
    // Invaders advance through actual walkable streets. No house hitbox can be crossed.
    for (const mob of this.state.invaders.values()) {
      let goal: { x: number; z: number } | null = null, distance = 24;
      for (const p of this.state.legends.values()) {
        if (p.inside) continue;
        const d = Math.hypot(p.x - mob.x, p.z - mob.z);
        if (d < distance) { goal = p; distance = d; }
      }
      if (!goal) for (const defender of this.state.defenders.values()) {
        const d = Math.hypot(defender.x - mob.x, defender.z - mob.z);
        if (d < distance) { goal = defender; distance = d; }
      }
      if (!goal || distance < 2.3) { mob.anim = "attack"; continue; }
      const pace = Math.min(distance - 2.1, 0.15); // 1.5 m/s at 100-ms ticks; no teleporting between poses
      const nx = mob.x + (goal.x - mob.x) / distance * pace;
      const nz = mob.z + (goal.z - mob.z) / distance * pace;
      if (this.houses.walkable(nx, nz, 0.65, (x, z) => isWalkable(town, x, z, 0.65))) {
        mob.x = nx; mob.z = nz; mob.anim = "walk";
      } else mob.anim = "attack";
    }

    // Autonomous capital defenders close real distance to the invaders.
    // Melee swordsmen swing inside 3.2m; mages and Seraphina cast at range.
    // Walkable paths are checked on the server and sent to all clients for
    // identical locomotion, aiming and attack animations.
    for (const [npc, detail] of Object.entries(INVASION_DEFENDERS)) {
      const actor = this.state.defenders.get(npc);
      if (!actor) continue;
      let enemyId: string | null = null, distance = 28;
      for (const [id, mob] of this.state.invaders) {
        const d = Math.hypot(actor.x - mob.x, actor.z - mob.z);
        if (d < distance) { distance = d; enemyId = id; }
      }
      const enemy = enemyId ? this.state.invaders.get(enemyId) : undefined;
      if (!enemy) { actor.gait = 0; continue; }
      const dx = enemy.x - actor.x, dz = enemy.z - actor.z;
      const reach = npc === "seraphina" ? 21 : npc === "thalorin" || npc === "lyanna" ? 11 : 3.1;
      actor.rotY = Math.atan2(dx, dz);
      actor.gait = 0;
      if (distance > reach + 0.15) {
        const amount = Math.min(distance - reach, (npc === "seraphina" ? 1.2 : 2.1) * 0.1);
        const vx = dx / distance, vz = dz / distance;
        for (const turn of [0, 0.35, -0.35, 0.75, -0.75, 1.25, -1.25]) {
          const ox = vx * Math.cos(turn) - vz * Math.sin(turn);
          const oz = vx * Math.sin(turn) + vz * Math.cos(turn);
          const nx = actor.x + ox * amount, nz = actor.z + oz * amount;
          if (this.houses.walkable(nx, nz, 0.38, (x, z) => isWalkable(defenderPaths.get(npc) ?? town, x, z, 0.38))) {
            actor.x = nx; actor.z = nz; actor.gait = 1; break;
          }
        }
      }
      if (Math.hypot(enemy.x - actor.x, enemy.z - actor.z) <= reach + 0.2 &&
          now >= (this.npcReady.get(npc) ?? 0)) {
        this.npcReady.set(npc, now + CAPITAL_INVASION.npcHitEverySeconds * 1000);
        this.hitInvader(enemyId!, detail.damage, null, true, npc);
        console.info(`[invasion:denizen] npc=${npc} rank=${detail.rank} dmg=${detail.damage} range=${reach}`);
      }
    }
    // The invaders hit hirelings and Legends, but never houses or other Legends' assets.
    for (const [id, mob] of this.state.invaders) {
      if (now < (this.raidDamageReady.get(id) ?? 0)) continue;
      const guard = [...this.state.guards].find(([, g]) => Math.hypot(g.x - mob.x, g.z - mob.z) < 2.5);
      if (guard) {
        this.raidDamageReady.set(id, now + 2000);
        guard[1].hp = Math.max(0, guard[1].hp - CAPITAL_INVASION.invaderDamage);
        this.broadcast(INVASION_MESSAGES.fx, { kind: "invaderHit", id: guard[0], x: guard[1].x, z: guard[1].z, damage: CAPITAL_INVASION.invaderDamage } satisfies InvasionVisual);
        if (guard[1].hp === 0) {
          const ownerUid = this.sessions.get(guard[1].owner)?.uid, hiredId = guard[0];
          this.state.guards.delete(hiredId);
          if (!ownerUid) continue;
          void getServices().store.mutate(ownerUid, `apprentice-death-${hiredId}`, killApprenticeRule(hiredId, now))
            .then((r) => { if (r.ok) this.applyProgress(ownerUid, r.progress); })
            .catch((e: unknown) => console.error("capital guard death couldn't be saved", e));
          socialHub().notice(ownerUid, "Your apprentice died defending Aetheria. No refund.");
        }
        continue;
      }
      const target = [...this.state.legends].find(([, p]) => !p.inside && Math.hypot(p.x - mob.x, p.z - mob.z) < 2.7);
      if (target) {
        this.raidDamageReady.set(id, now + 2200);
        target[1].raidHp = Math.max(0, target[1].raidHp - CAPITAL_INVASION.invaderDamage);
        if (target[1].raidHp === 0) {
          target[1].raidHp = 100;
          this.place(target[0], spawnSpot());
          socialHub().notice(this.sessions.get(target[0])!.uid,
            "The capital defenders pulled you to safety. No gear, XP or Nexium was lost.");
        }
        this.armedUntil.set(target[0], now + WEAPON_RULES.sheatheAfterMs);
        target[1].weaponDrawn = true;
        this.broadcast(INVASION_MESSAGES.fx, { kind: "invaderHit", id: target[0], x: target[1].x, z: target[1].z, damage: CAPITAL_INVASION.invaderDamage } satisfies InvasionVisual);
      }
    }
  }

  private onWorld: WorldListener = (e: WorldEvent) => this.broadcast(WORLD_MESSAGES.event, e);
  private onAnnounce = (text: string) => this.chat.system(text);

  override onDispose() {
    this.houses.dispose();
    sky().listeners.delete(this.onSky);
    capitalInvasions().listeners.delete(this.onCapitalInvasion);
    worldEvents().listeners.delete(this.onWorld);
    worldEvents().announcers.delete(this.onAnnounce);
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
        p.bounty = bountyNow(progress.bounty, Date.now());
        p.standing = standingOf(progress.karma ?? 0);
        p.rank = progress.martialRank;
        p.path = pathTitle(s.classId, progress);
        p.auraSignal = auraSignal(progress);
        p.auraElement = p.auraSignal > 0 ? auraElement(progress, s.classId) : "";
      }
      if (!wanted(s)) s.wantedSince = null;
    }
    this.syncCapitalGuard(uid, progress);
    this.houses.progressSeen(uid, progress);
    void this.redRoomByStanding(uid, progress);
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
    let newLegend = false;
    await store.mutate(uid, "initial-spawn", (cur) => {
      const out = grantStartingNexium(cur);
      if (out.ok && out.changed) newLegend = true;
      return out;
    });
    if (newLegend) count("newLegends");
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

  override async onJoin(client: Client, options: HubJoinOptions | undefined, auth: AuthData) {
    countPlayer(auth.uid);
    // One body per Legend: a second tab replaces the first, and takes over where the first one stood.
    let takeOver: { x: number; z: number; rotY: number } | null = null;
    for (const [sessionId, other] of this.sessions) {
      if (other.uid !== auth.uid) continue;
      const p = this.state.legends.get(sessionId);
      if (p) takeOver = { x: p.x, z: p.z, rotY: p.rotY };
      this.clients.getById(sessionId)?.leave(CloseCode.CONSENTED, "Signed in from another tab");
    }

    // Where they arrive: the capital's zone policy (saved spot, Portal Gate or plaza).
    const arrived = aetheriaArrival(
      town,
      takeOver ? { zone: "aetheria", leftBy: null, spots: { aetheria: { ...takeOver, at: Date.now() } }, updatedAt: Date.now() } : auth.whereabouts,
      { spawn: spawnSpot, portal: portalSpot, forestGate: forestGateSpot },
    );
    // Moved to this copy to claim a plot: at that plot's sign (or the first free one's).
    const atPlot = !takeOver && typeof options?.plot === "string" ? this.houses.arrivalAt(options.plot) : null;
    const spot = atPlot ?? { x: arrived.x, z: arrived.z, rotY: arrived.rotY };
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
    presence.auraSignal = auraSignal(auth.progress);
    presence.auraElement = presence.auraSignal > 0 ? auraElement(auth.progress, auth.legend.classId) : "";
    presence.panel = 0;
    presence.gear = JSON.stringify(gearLookOf(auth.progress));
    presence.emote = "";
    presence.emoteSeq = 0;
    presence.seat = "";
    presence.crouch = false;
    presence.roll = 0;
    presence.rollKind = "";
    presence.bounty = bountyNow(auth.progress.bounty, Date.now());
    presence.standing = standingOf(auth.progress.karma ?? 0);
    presence.rank = auth.progress.martialRank;
    presence.path = pathTitle(auth.legend.classId, auth.progress);
    presence.inside = "";
    presence.pose = "";
    presence.weaponDrawn = false;
    presence.raidHp = 100;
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
      lastEmoteAt: 0,
      dodgeReadyAt: 0,
      savedSpot: arrived.kind === "saved" && !atPlot ? spot : null,
      savedAt: Date.now(),
      busy: false,
      lastAuraSenseAt: 0,
      welcome: {
        ...spot,
        progress: auth.progress,
        recentChat: this.chat.recent(auth.uid, CHAT_ON_ARRIVAL),
        arrival: atPlot ? "spawn" : arrived.kind,
        controls: auth.controls,
      },
      progress: auth.progress,
      wantedSince: presence.bounty > 0 ? Date.now() : null,
    });
    socialHub().setBounty(auth.uid, auth.legend.name, auth.progress.bounty);
    // They're in the capital now (Terra's "left by" no longer applies).
    void getServices()
      .store.saveWhereabouts(auth.uid, { zone: "aetheria", leftBy: null, updatedAt: Date.now() })
      .catch((e: unknown) => console.error("saving whereabouts failed", e));
    this.chat.join(client.sessionId, auth.uid, auth.legend.name);
    this.houses.join(client.sessionId, auth.uid, auth.legend.name);
    this.syncCapitalGuard(auth.uid, auth.progress);
    void this.redRoomByStanding(auth.uid, auth.progress);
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
    // Fell in the wilds or Terra and last slept in their own bed: they wake there (canon: respawn at the last checkpoint).
    if (!takeOver && !atPlot && auth.whereabouts?.leftBy === "fell") await this.wakeAtHome(client, auth);
  }

  /** Their house goes up on a free plot and they wake beside their bed (housing/host.ts wakeAtHome). */
  private async wakeAtHome(client: Client, auth: AuthData) {
    try {
      const spot = await this.houses.wakeAtHome(client.sessionId, auth.progress.house, auth.progress.rest);
      const s = this.sessions.get(client.sessionId);
      if (!spot || !s) return;
      s.welcome = { ...s.welcome, x: spot.x, z: spot.z, rotY: spot.rotY, arrival: "spawn" };
      s.savedSpot = null;
      this.clock.setTimeout(
        () => client.send(HOUSE_MESSAGES.notice, { text: "You wake in your own bed, at home.", kind: "info" } satisfies HouseNotice),
        1500,
      );
    } catch (e) {
      console.error("waking at home failed", e);
    }
  }

  /** On furniture (or up again): where and how they sit, lie or sleep, as everyone sees it. */
  private setPose(sessionId: string, pose: { kind: string; x: number; z: number; y: number; rotY: number } | null) {
    const s = this.sessions.get(sessionId);
    const p = this.state.legends.get(sessionId);
    if (!s || !p) return;
    if (!pose) {
      p.pose = "";
      p.y = 0;
      return;
    }
    this.leaveSeat(sessionId);
    p.pose = pose.kind;
    p.emote = "";
    p.crouch = false;
    p.x = pose.x;
    p.z = pose.z;
    p.y = pose.y;
    p.rotY = pose.rotY;
    p.gait = 0;
    p.air = false;
    resetMoveTracker(s);
    this.clients.getById(sessionId)?.send(HUB_MESSAGES.snap, { x: p.x, z: p.z, rotY: p.rotY } satisfies SnapMessage);
  }

  /**
   * Forms a duel bubble for two Legends here: on clear ground at their spot,
   * a DuelRoom only they can enter, and a dome onlookers see until it's over.
   */
  private async openDuelBubble(a: string, b: string): Promise<string | null> {
    if (inBubble(a) || inBubble(b)) return "One of you is already in a duel.";
    const at = (uid: string) => {
      for (const [sid, x] of this.sessions) if (x.uid === uid) return this.state.legends.get(sid);
      return undefined;
    };
    const pa = at(a);
    const pb = at(b);
    if (!pa || !pb) return "You both need to be standing here.";
    const ring = bubbleSpot(town, pa, pb);
    if (!ring) return "There's no open ground here for a duel. Try the plaza.";
    const names = { a: socialHub().displayName(a), b: socialHub().displayName(b) };
    const bubble = openBubble(ring, { uid: a, name: names.a }, { uid: b, name: names.b }, this.roomId, () => {
      this.state.bubbles.delete(bubble.id);
    });
    try {
      const room = await matchMaker.createRoom(DUEL_ROOM, { bubbleId: bubble.id });
      const view = new DuelBubbleState();
      view.x = ring.x;
      view.z = ring.z;
      view.r = ring.r;
      view.a = names.a;
      view.b = names.b;
      this.state.bubbles.set(bubble.id, view);
      for (const [uid, other] of [
        [a, names.b],
        [b, names.a],
      ] as const) {
        const ticket = ticketFor(bubble, uid);
        if (!ticket) continue;
        for (const [sid, x] of this.sessions)
          if (x.uid === uid) this.clients.getById(sid)?.send(WILDS_MESSAGES.duelGo, { roomId: room.roomId, ticket, ring, opponent: other } satisfies DuelGo);
      }
      this.chat.system(`${names.a} and ${names.b} step into a duel bubble.`);
      return null;
    } catch (e) {
      console.error("opening a duel bubble failed", e);
      closeBubble(bubble);
      return "The bubble wouldn't form. Try again.";
    }
  }

  override onLeave(client: Client) {
    const s = this.sessions.get(client.sessionId);
    const p = this.state.legends.get(client.sessionId);
    // Saved positions: where they stood as they left (or dropped), seated or not.
    if (s && p) this.saveSpot(s, p, true);
    this.leaveSeat(client.sessionId);
    // Out of any house; their own comes down and its plot is free again.
    void this.houses.leave(client.sessionId);
    this.state.legends.delete(client.sessionId);
    this.armedUntil.delete(client.sessionId);
    this.raidHp.delete(client.sessionId);
    if (s?.progress.apprentice) this.state.guards.delete(s.progress.apprentice.id);
    this.sessions.delete(client.sessionId);
    this.chat.leave(client.sessionId);
    if (s) {
      if (![...this.sessions.values()].some((x) => x.uid === s.uid)) this.duels.leave(s.uid);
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
    // On furniture: moving away gets them up (onto a clear spot beside it); staying put keeps them there.
    if (p.pose) {
      if (Math.hypot(m.x - p.x, m.z - p.z) > 0.04 || m.gait > 0) this.houses.getUp(client.sessionId);
      return;
    }
    const now = Date.now();
    const verdict = checkMove(s, p, m, (x, z) => this.houses.walkable(x, z, SERVER_WALK_RADIUS, (bx, bz) => isWalkable(town, bx, bz, SERVER_WALK_RADIUS)), now);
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
    const p = this.state.legends.get(client.sessionId);
    if (!s || !p) return { ok: false, error: "Not in Aetheria." };
    const id = m?.emote;
    if (!isEmoteId(id)) return { ok: false, error: "Unknown emote." };
    const now = Date.now();
    if (now - s.lastEmoteAt < EMOTE_COOLDOWN_MS) return { ok: false, error: "One at a time." };
    if (p.air) return { ok: false, error: "Not in mid-air." };
    if (p.seat || p.pose) return { ok: false, error: "Stand up first." };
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
    const p = this.state.legends.get(client.sessionId);
    if (!s || !p) return { ok: false, error: "Not in Aetheria." };
    const seat = typeof m?.seatId === "string" ? seatById.get(m.seatId) : undefined;
    if (!seat) return { ok: false, error: "There's no seat there." };
    if (p.air) return { ok: false, error: "Not in mid-air." };
    if (p.pose) return { ok: false, error: "Stand up first." };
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
    const p = this.state.legends.get(client.sessionId);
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
    const p = this.state.legends.get(sessionId);
    if (p) p.emote = "";
  }

  private leaveSeat(sessionId: string) {
    const p = this.state.legends.get(sessionId);
    if (p?.seat) {
      if (this.seated.get(p.seat) === sessionId) this.seated.delete(p.seat);
      p.seat = "";
    }
  }

  /** A dodge roll: allowed once the last one's cooldown is over; the next few moves may cover the extra distance. */
  private handleDodge(client: Client, m: DodgeMessage) {
    const s = this.sessions.get(client.sessionId);
    const p = this.state.legends.get(client.sessionId);
    if (!s || !p || p.seat || p.pose || !isDodgeKind(m?.kind) || !Number.isFinite(m?.dir)) return;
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
      const p = this.state.legends.get(sessionId);
      if (p) this.saveSpot(s, p, all);
    }
  }

  private saveSpot(s: Session, live: LegendPresence, force: boolean) {
    const policy = ZONE_POLICIES.aetheria;
    if (!policy.remembersPosition) return;
    // Inside a house: the spot outside its front door (the house comes down when they leave).
    const sid = [...this.sessions].find(([, x]) => x === s)?.[0];
    const p = (sid && this.houses.outsideSpot(sid)) || live;
    if (isIndoors(p.x, p.z)) return;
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
    const p = this.state.legends.get(client.sessionId);
    if (!s || !p) return { ok: false, error: "Not in Aetheria." };
    // Nobody is shown the way to the Red Room (redRoom.ts) unless they've been let in.
    const hidden = typeof m?.npcId === "string" && m.npcId in NPCS && NPCS[m.npcId as NpcId].secret && !hasRedRoom(s.progress);
    const stand = typeof m?.npcId === "string" && m.npcId in NPCS && !hidden ? npcStand(m.npcId) : undefined;
    const plot = typeof m?.plot === "string" ? town.plots.find((p) => p.id === m.plot) : undefined;
    const place =
      m?.place === "forest-gate" ? town.forestGate.stand
        : m?.place === "enforcers-bureau" ? town.bureau.stand
          : m?.place === "guild-hall" ? town.guildHall.stand
            : plot ? { ...plot.sign, rotY: plot.rotY + Math.PI } : null;
    if (!stand && !place) return { ok: false, error: "Unknown place." };
    const now = Date.now();
    if (now - s.lastTravelAt < TRAVEL_COOLDOWN_MS) return { ok: false, error: "Catch your breath first." };
    s.lastTravelAt = now;
    // A place's stand (facing it), or a clear spot in front of a Denizen.
    const spot = place ? { x: place.x, z: place.z, rotY: m?.place === "forest-gate" ? place.rotY + Math.PI : place.rotY } : visitSpot(town, stand!.id);
    if (!spot) return { ok: false, error: "Unknown place." };
    const { x, z } = spot;
    this.standUp(client.sessionId);
    this.houses.forget(client.sessionId);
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
    if (typeof npcId !== "string" || (!(npcId in NPCS) && !isCivilianId(npcId))) return { ok: false, error: "Nobody by that name here." };
    // Background citizens wander locally and offer no rewards directly, so
    // proximity is validated by client on click; trainer services still use
    // the existing authoritative fixed NPC collision/proximity rule.
    if (!isCivilianId(npcId) && !this.isNear(client, npcId))
      return { ok: false, error: NPCS[npcId as keyof typeof NPCS].secret ? "Nobody by that name here." : `Walk over to ${NPCS[npcId as keyof typeof NPCS].name} to talk.` };
    if (wanted(s)) return { ok: false, error: "The Denizen retreats warily. Your reputation precedes you." };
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
    // Tyrian isn't there at all for Legends the Red Room hasn't let in (redRoom.ts).
    if (NPCS[npc].secret && !hasRedRoom(this.sessions.get(client.sessionId)?.progress ?? {})) return false;
    return Boolean(p && stand && Math.hypot(p.x - stand.x, p.z - stand.z) <= INTERACT_RADIUS);
  }

  /** Canon's reputation threshold: the Red Room opens by itself to a Legend whose standing has grown (redRoom.ts). */
  private async redRoomByStanding(uid: string, progress: ProgressDoc) {
    if (!redRoomByReputation(progress) || this.redRoomOpening.has(uid)) return;
    this.redRoomOpening.add(uid);
    try {
      const out = await getServices().store.mutate(uid, null, (cur) => openByReputation(cur));
      if (!out.ok || out.duplicate) return;
      for (const listen of progressListeners) listen(uid, out.progress);
      socialHub().sendTo(uid, GROWTH_MESSAGES.progress, { progress: out.progress });
      socialHub().notice(uid, redRoomInvitation("reputation"));
    } catch (e) {
      console.error("red room by standing failed", e);
    } finally {
      this.redRoomOpening.delete(uid);
    }
  }

  /** Canon's referral: a member vouches for another Legend by name, from Tyrian's side (a few, ever). */
  private referToRedRoom(client: Client, m: RedRoomReferRequest): Promise<HubResponse> {
    return this.economy(client, async (s) => {
      if (!validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
      if (!this.isNear(client, "tyrian")) return { ok: false, error: "Only at his side, friend." };
      if (referralsLeft(s.progress) <= 0) return { ok: false, error: "You've vouched for all you may." };
      const target = typeof m?.name === "string" ? await socialHub().lookup(m.name) : null;
      if (!target) return { ok: false, error: "There's no Legend by that name." };
      if (target.uid === s.uid) return { ok: false, error: "You're already in, friend." };
      // Count the referral first (so the limit holds), then open the door to them; undo the count if they're already in.
      const spent = await getServices().store.mutate(s.uid, `refer-${m.requestId}`, spendReferral);
      if (!spent.ok || spent.duplicate) return spent;
      const opened = await getServices().store.mutate(target.uid, `referred-${m.requestId}`, (cur) =>
        openByReferral(cur, { uid: s.uid, name: s.name }, target.name),
      );
      if (!opened.ok) {
        const back = await getServices().store.mutate(s.uid, null, returnReferral);
        return { ok: false, error: opened.error, ...(back.ok ? { progress: back.progress } : {}) };
      }
      for (const listen of progressListeners) listen(target.uid, opened.progress);
      socialHub().sendTo(target.uid, GROWTH_MESSAGES.progress, { progress: opened.progress });
      socialHub().notice(target.uid, redRoomInvitation({ name: s.name }));
      return spent;
    });
  }

  /* ---------- The Forest Gate and the Enforcers' Bureau ---------- */

  /** Out through the Forest Gate: a ticket for the Old Forest (the client then joins it). */
  private handleGate(client: Client, m: GateRequest): GateResponse {
    const s = this.sessions.get(client.sessionId);
    const p = this.state.legends.get(client.sessionId);
    if (!s || !p) return { ok: false, error: "Not in Aetheria." };
    if (m?.gateId !== "forest") return { ok: false, error: "There's no such gate." };
    const { stand } = town.forestGate;
    if (Math.hypot(p.x - stand.x, p.z - stand.z) > INTERACT_RADIUS + 1.5) return { ok: false, error: "Walk up to the Forest Gate first." };
    this.saveSpot(s, p, true);
    return { ok: true, to: "forest", ticket: issueTicket(s.uid, "aetheria", "forest") };
  }

  /** Canon "Galactic Map": the Portal Gate to Planet Arcadia, for its fee (paid before the ticket is issued). */
  private async portalToArcadia(client: Client): Promise<GateResponse> {
    const s = this.sessions.get(client.sessionId);
    const p = this.state.legends.get(client.sessionId);
    if (!s || !p) return { ok: false, error: "Not in Aetheria." };
    if (!allowEconomy(s.uid)) return { ok: false, error: ABUSE_ERROR };
    const { stand } = town.portal;
    if (Math.hypot(p.x - stand.x, p.z - stand.z) > INTERACT_RADIUS + 1.5) return { ok: false, error: "Walk up to the Portal Gate first." };
    const out = await getServices().store.mutate(s.uid, null, (cur) =>
      cur.nexium < PORTAL_FEE_ARCADIA
        ? { ok: false, error: `The Portal Gate to Arcadia costs ${PORTAL_FEE_ARCADIA} Nexium.` }
        : chargePortal(cur, "aetheria-arcadia", PORTAL_FEE_ARCADIA),
    );
    if (!out.ok) return { ok: false, error: out.error };
    this.saveSpot(s, p, true);
    socialHub().sendTo(s.uid, GROWTH_MESSAGES.progress, { progress: out.progress });
    return { ok: true, to: "arcadia", ticket: issueTicket(s.uid, "aetheria", "arcadia") };
  }

  /** Canon: the Redemption Fee at the Enforcers' Bureau clears a bounty (and gets the Denizens serving them again). */
  private async handleRedeem(client: Client): Promise<RedeemResponse> {
    const p = this.state.legends.get(client.sessionId);
    const { stand } = town.bureau;
    if (p && Math.hypot(p.x - stand.x, p.z - stand.z) > INTERACT_RADIUS + 1) return { ok: false, error: "Pay the fee at the Enforcers' Bureau, by the Forest Gate." };
    let paid = 0;
    const out = await this.economy(client, async (s) => {
      const r = await getServices().store.mutate(s.uid, null, (cur) => {
        const res = redeemRule(cur, Date.now());
        if (res.ok) paid = res.fee ?? 0;
        return res;
      });
      if (r.ok) {
        socialHub().setBounty(s.uid, s.name, r.progress.bounty);
        this.chat.system(`${s.name} paid the Redemption Fee at the Enforcers' Bureau. Their bounty is lifted.`);
      }
      return r;
    });
    return out.ok ? { ok: true, progress: out.progress, paid } : { ok: false, error: out.error };
  }

  /** The guards' rounds: a bounty Legend who lingers in the capital is escorted to the Bureau. */
  private patrol() {
    const now = Date.now();
    for (const [sessionId, s] of this.sessions) {
      const p = this.state.legends.get(sessionId);
      if (!p) continue;
      // Bounties decay as time passes (canon).
      const amount = bountyNow(s.progress.bounty, now);
      if (p.bounty !== amount) p.bounty = amount;
      if (amount <= 0) {
        s.wantedSince = null;
        continue;
      }
      s.wantedSince ??= now;
      if (now - s.wantedSince < BOUNTY.lingerSeconds * 1000) continue;
      s.wantedSince = now;
      const { stand } = town.bureau;
      if (Math.hypot(p.x - stand.x, p.z - stand.z) < INTERACT_RADIUS + 1) continue;
      this.standUp(sessionId);
      this.houses.forget(sessionId);
      p.x = stand.x;
      p.z = stand.z;
      p.rotY = stand.rotY;
      p.y = 0;
      p.gait = 0;
      p.air = false;
      resetMoveTracker(s, now);
      const c = this.clients.getById(sessionId);
      c?.send(HUB_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
      c?.send(WILDS_MESSAGES.standing, {
        standing: standingOf(s.progress.karma ?? 0),
        bounty: amount,
        note: `The city guard detains you and marches you to the Enforcers' Bureau. Pay the ${redemptionFee(amount).toLocaleString()} Nexium Redemption Fee, or leave the capital.`,
      } satisfies StandingMessage);
    }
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
      let roomId: string;
      if (m?.shared === true) {
        // A shared floor: the party travels as one group onto a floor other Legends may be fighting.
        roomId = (await placeOnSharedFloor(travellers, party.id, start)).roomId;
      } else {
        const ticket = hub.issueRunTicket({ partyId: party.id, members: travellers, start });
        roomId = (await matchMaker.createRoom("terra", { start, ticket } satisfies TerraJoinOptions)).roomId;
      }
      const room = { roomId };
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

  /** A lone Legend through the Portal Gate onto a shared floor (TerraRoom placeOnSharedFloor); the client then joins it. */
  private async handleSharedFloor(client: Client, m: SharedFloorRequest): Promise<SharedFloorResponse> {
    const s = this.sessions.get(client.sessionId);
    if (!s) return { ok: false, error: "Not in Aetheria." };
    if (s.busy) return { ok: false, error: "Still working on your last request." };
    const start = Number(m?.start);
    s.busy = true;
    try {
      const { progress } = await getServices().store.mutate(s.uid, null, readOnly);
      if (!allowedStartFloors(progress.checkpointFloor).includes(start)) return { ok: false, error: "You can't start on that floor." };
      const placed = await placeOnSharedFloor([s.uid], "", start);
      return { ok: true, roomId: placed.roomId, start, others: placed.others };
    } catch (e) {
      console.error("shared floor failed", e);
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

  /* ---------- Martial Arts ranks ---------- */

  /**
   * Registers for the next rank's trial with the class's trainer: canon's
   * conditions are checked and the fee paid (non-refundable) in one
   * transaction, then a ticket into the trial ring is handed over.
   */
  private async handleBeginTrial(client: Client, m: BeginTrialRequest): Promise<BeginTrialResponse> {
    const s = this.sessions.get(client.sessionId);
    if (!s) return { ok: false, error: "Not in Aetheria." };
    if (!validRequestId(m?.requestId)) return { ok: false, error: "Bad request." };
    const trainer = CLASS_TRAINER[s.classId];
    if (wanted(s)) return { ok: false, error: refusal(NPCS[trainer].name) };
    if (!this.isNear(client, trainer)) return { ok: false, error: `Stand next to ${NPCS[trainer].name} to register for your trial.` };
    if (s.busy) return { ok: false, error: "Still working on your last request." };
    if (!allowEconomy(s.uid)) return { ok: false, error: ABUSE_ERROR };
    s.busy = true;
    try {
      let begun: { tier: MartialRankTier; fee: number } | null = null;
      const out = await getServices().store.mutate(s.uid, `trial-${m.requestId}`, (p) => {
        const r = beginTrialRule(p, s.classId, m.requestId, Date.now());
        if (r.ok && r.tier) begun = { tier: r.tier, fee: r.fee ?? 0 };
        return r;
      });
      if (!out.ok) return { ok: false, error: out.error };
      const b = begun as { tier: MartialRankTier; fee: number } | null;
      if (out.duplicate || !b) return { ok: false, error: "That request was already made." };
      this.applyProgress(s.uid, out.progress);
      const ticket = issueTrialTicket({ uid: s.uid, attemptId: m.requestId, classId: s.classId, tier: b.tier });
      return { ok: true, ticket, tier: b.tier, fee: b.fee, nexium: out.progress.nexium };
    } catch (e) {
      console.error("registering for a trial failed", e);
      return { ok: false, error: "The server couldn't do that. Try again." };
    } finally {
      s.busy = false;
    }
  }

  /**
   * The rank ceremony: the trainer presents the rank passed in a trial (the
   * client plays it), it's announced in every zone's chat, and everyone near
   * sees the light. Shown until the Legend has seen it.
   */
  private presentRank(client: Client) {
    const s = this.sessions.get(client.sessionId);
    const c = s?.progress.ceremony;
    if (!s || !c) return;
    const trainer = CLASS_TRAINER[s.classId];
    const rank = getMartialRank(c.tier)!.name;
    client.send(RANK_MESSAGES.ceremony, {
      tier: c.tier,
      trainer,
      lines: ceremonyLines(s.classId, c.tier, trainer),
      unlocks: c.tier === 2 ? "subclass" : c.tier === 3 ? "branch" : null,
    } satisfies CeremonyMessage);
    worldEvents().announceOnce(`rank:${s.uid}:${c.tier}:${c.at}`, `${s.name} has been named ${rank} by ${shortName(trainer)}.`);
    this.broadcast(RANK_MESSAGES.rankedUp, { id: client.sessionId, name: s.name, tier: c.tier } satisfies RankedUpMessage);
  }

  /* ---------- Houses ---------- */

  /** Moves a Legend without walking (into or out of a house, off a plot as walls go up). */
  private place(sessionId: string, spot: { x: number; z: number; rotY: number }) {
    const s = this.sessions.get(sessionId);
    const p = this.state.legends.get(sessionId);
    if (!s || !p) return;
    this.standUp(sessionId);
    p.x = spot.x;
    p.z = spot.z;
    p.rotY = spot.rotY;
    p.y = 0;
    p.gait = 0;
    p.air = false;
    p.crouch = false;
    resetMoveTracker(s);
    this.clients.getById(sessionId)?.send(HUB_MESSAGES.snap, { x: p.x, z: p.z, rotY: p.rotY } satisfies SnapMessage);
  }

  /**
   * Every plot here taken: move to another copy of the capital to claim one
   * there (or a new copy, `copyId` "new"). The client rejoins that copy by id.
   */
  private async handleMoveCopy(client: Client, m: MoveCopyRequest): Promise<MoveCopyResponse> {
    const s = this.sessions.get(client.sessionId);
    if (!s) return { ok: false, error: "Not in Aetheria." };
    const now = Date.now();
    if (now - s.lastTravelAt < TRAVEL_COOLDOWN_MS) return { ok: false, error: "Catch your breath first." };
    s.lastTravelAt = now;
    if (m?.copyId === "new") {
      try {
        const room = await matchMaker.createRoom("aetheria", {});
        const host = copies().byRoom("aetheria", room.roomId);
        return { ok: true, copyId: room.roomId, ...(host?.firstFreePlot() ? { plotId: host.firstFreePlot()! } : {}) };
      } catch (e) {
        console.error("opening a copy of the capital failed", e);
        return { ok: false, error: "Couldn't open another copy. Try again." };
      }
    }
    const host = typeof m?.copyId === "string" && m.copyId !== this.roomId ? copies().byRoom("aetheria", m.copyId) : undefined;
    if (!host) return { ok: false, error: "That copy has closed." };
    const plotId = host.firstFreePlot();
    if (!plotId || host.room.legends() >= host.room.capacity()) return { ok: false, error: "That copy has filled up. Pick another." };
    return { ok: true, copyId: host.room.roomId, plotId };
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

/** A free spot just inside the Forest Gate (back from the Old Forest). */
function forestGateSpot() {
  const { stand } = town.forestGate;
  for (let i = 0; i < 12; i++) {
    const x = stand.x + (Math.random() - 0.5) * 2;
    const z = stand.z + (Math.random() - 0.5) * 2;
    if (isWalkable(town, x, z, 0.4)) return { x, z, rotY: stand.rotY };
  }
  return { ...stand };
}

/** A Legend with a bounty right now (canon: NPC guards and Denizens refuse them service). */
function wanted(s: { progress: ProgressDoc }) {
  return bountyNow(s.progress.bounty, Date.now()) > 0;
}

function refusal(name: string) {
  return `${name} won't serve someone with a bounty on their head. Pay the Redemption Fee at the Enforcers' Bureau first.`;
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
