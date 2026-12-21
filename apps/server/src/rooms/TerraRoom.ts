// Terra dungeon room: one floor-by-floor run of the Architect's dungeon.
//
// - A solo run is created by its Legend. A party run is created by the server
//   when the party leader opens the Portal Gate (AetheriaRoom, with a one-time
//   ticket from the social hub); only the members who travelled may join, and
//   the fight waits until they've all arrived (or a short time has passed).
// - Shared floors (CLAUDE.md, canon): a lone Legend or a party can instead be
//   placed on a floor other Legends are already fighting (placeOnSharedFloor).
//   Strangers meet there; a monster's drops go to the killing blow's party,
//   boss loot to everyone present with the bonus roll for the killing blow.
//   Each party's leader says when they're ready at the doorway; the way down
//   opens for everyone once all are ready, or SHARED_FLOOR.descendWaitSeconds
//   after the first (the others can bank and return meanwhile).
// - The server decides everything that matters: hits, damage, deaths, drops,
//   floor clears, banking and checkpoints. Clients send where they are and
//   which attack, skill or potion they used.
// - Canon: dying forfeits the Legend's uncollected rewards. Each Legend has
//   their own; they are banked when the Legend leaves from a cleared floor or
//   arrives on a checkpoint floor (every 10th), which is also saved.
// - A fallen party member watches the others until the floor is cleared, then
//   goes back to Aetheria. If everyone falls, the run is over.
// - A member who drops out (lost signal, closed tab) keeps their place for
//   REJOIN_SECONDS and can come back to the same run; meanwhile monsters
//   ignore them. Leaving on purpose without banking forfeits the run.
// - In a party run only the run leader (the party leader, or the first member
//   still standing) leads the way down; anyone can bank and leave a cleared floor.
// - Floors 1–100: a boss guards every tenth floor up to 90; floor 100 is the
//   Architect's sealed door (canon), which never opens here.
// - Getting here costs the Portal Gate fee once per run (waived if the Legend can't pay).

import { count, countFall, countPlayer } from "../insights";
import { CloseCode, Room, matchMaker, type AuthContext, type Client } from "@colyseus/core";
import { schema, t, type SchemaType } from "@colyseus/schema";
import {
  ADMIN_MESSAGES,
  auraSignal,
  auraElement,
  BUILT_FLOORS,
  DUNGEON_MESSAGES,
  GROWTH_MESSAGES,
  ITEMS,
  MONSTERS,
  MONSTER_FX,
  PLAYER_COMBAT,
  PORTAL_FEE_TERRA,
  RECONNECT_SECONDS,
  REVIVAL_CHARM,
  REJOIN_SECONDS,
  SHARED_FLOOR,
  TERRA_ROOM,
  allowedStartFloors,
  revivalCost,
  atExit,
  buildOf,
  gearLookOf,
  maxVitals,
  pathTitle,
  type AllocateRequest,
  type ClassId,
  type PanelMessage,
  type PeekRequest,
  type PeekResponse,
  type ProgressMessage,
  type AdminFloorRequest,
  type AdminGrantRequest,
  type AdminResponse,
  type AttackMessage,
  type ChatResponse,
  type ChatSendRequest,
  type CombatEvent,
  monsterDef,
  type MonsterKind,
  type CooldownMessage,
  type RevivalOffer,
  weaponOutInCombat,
  type ElementId,
  type MasteryTier,
  type SkillBarRequest,
  type ReviveResponse,
  type DescendResponse,
  type DungeonWelcome,
  type LeaveResponse,
  type MissionEvent,
  type MoveMessage,
  type PotionRequest,
  type PotionResponse,
  type ProgressDoc,
  type ReportRequest,
  type ReportResponse,
  type SentHomeMessage,
  type SkillMessage,
  type SkillResponse,
  type SnapMessage,
  type TerraJoinOptions,
  SKY_MESSAGES,
  DODGE,
  SKILLS,
  SKILL_COMBAT,
  mageChantMs,
  chargedSpellMultiplier,
  EMOTES,
  EMOTE_COOLDOWN_MS,
  isDodgeKind,
  isEmoteId,
  type ControlPrefs,
  type DodgeMessage,
  type EmoteRequest,
  type EmoteResponse,
  type LeftBy,
  homeMods,
  apprenticeActive,
  APPRENTICE_MESSAGES,
  apprenticeRankName,
} from "@eternal-nexus/shared";
import { grantDetails, grantNexium, registerAdminAccountHandlers, runAdmin } from "../admin/tools";
import { trackMissions } from "../missions";
import { bankRun, chargePortal, consumePotion, masteryRule, readOnly, refundRevive, reviveRule, setSkillBar } from "../economy/rules";
import { allocatePoints, awardXp, grantLevels, recordBestiary, recordSkillUses } from "../economy/growth";
import { progressListeners, type ProgressListener } from "./live";
import { allowBurst, checkMove, newMoveTracker, resetMoveTracker, type MoveTracker } from "../movement";
import { loadControls, registerControlsHandlers } from "../prefs";
import { getServices, type LegendIdentity } from "../services";
import { DungeonSim, legendFx, monsterFx, type FloorXpAward, type SimPlayer } from "../dungeon/sim";
import { EscortDungeonSim } from "../dungeon/escorts";
import { killApprenticeRule, awardApprenticeXpRule } from "../economy/apprentices";
import { sky, type SkyListener } from "../world/sky";
import { worldEvents } from "../world/events";
import { bossDown } from "../economy/books";
import { socialHub, type RunTicket } from "../social/hub";
import { RoomChat, registerSocialHandlers } from "../social/rooms";
import { guilds } from "../social/guilds";
import { monitorSessions } from "../security/sessions";
import { serial } from "../security/serial";
import { Duels, registerDuelHandlers } from "../pvp/duels";

/* ---------- State seen by clients ---------- */

export const DungeonLegend = schema(
  {
    name: t.string(),
    classId: t.string(),
    appearance: t.string(),
    x: t.float32(),
    z: t.float32(),
    y: t.float32(),
    rotY: t.float32(),
    gait: t.uint8(),
    air: t.boolean(),
    hp: t.float32(),
    maxHp: t.float32(),
    mana: t.float32(),
    maxMana: t.float32(),
    alive: t.boolean(),
    /** Nexium earned this run, not yet banked. */
    uncollected: t.uint32(),
    guarding: t.boolean(),
    warded: t.boolean(),
    /** Disconnected, keeping their place for a while (party runs). */
    away: t.boolean(),
    /** Damage dealt to monsters this run (the party's damage list). */
    damage: t.uint32(),
    level: t.uint16(),
    auraSignal: t.uint8(),
    auraElement: t.string(),
    /** Stats panel: 0 closed, 1 open (private), 2 open and shared. Others see the gesture. */
    panel: t.uint8(),
    /** Whether the game server says this Legend is in combat. */
    weaponDrawn: t.boolean(),
    /** Equipped gear's look (growth/protocol.ts GearLookRecipe), JSON-encoded. */
    gear: t.string(),
    /** Pieces of loot found this run, not yet banked. */
    loot: t.uint16(),
    /** The emote they're doing (emotes.ts EmoteId), or "", and a count of emotes started. */
    emote: t.string(),
    emoteSeq: t.uint16(),
    crouch: t.boolean(),
    /** The Light Orb is on. */
    light: t.boolean(),
    /** Hidden in smoke (monsters can't see them). */
    cloaked: t.boolean(),
    /** Martial Arts rank (1–10) and path ("Knight · Guardian", or ""), for name tags. */
    rank: t.uint8(),
    path: t.string(),
    /** A buff's look while it lasts (combat.ts "buff"), or "". */
    buff: t.string(),
    /** Conditions other Legends' spells left (duels, sparring): MONSTER_FX bits. */
    fx: t.uint16(),
    /** In a duel: the other duellist's key in legends (everyone sees the bubble around the two), or "". */
    duel: t.string(),
    /** Shared floors: which party (or lone Legend) they're with, as a short label ("" otherwise). */
    group: t.string(),
    /** Leads their party (or themselves) down the stairs. */
    leads: t.boolean(),
  },
  "DungeonLegend",
);
export type DungeonLegend = SchemaType<typeof DungeonLegend>;

export const DungeonMonster = schema(
  {
    kind: t.string(),
    x: t.float32(),
    z: t.float32(),
    y: t.float32(),
    rotY: t.float32(),
    hp: t.float32(),
    maxHp: t.float32(),
    anim: t.string(),
    rooted: t.boolean(),
    /** Can't be hurt right now (a boss behind its phylacteries' ward). */
    shielded: t.boolean(),
    /** Conditions from Legends' skills (dungeon/protocol.ts MONSTER_FX bits). */
    fx: t.uint16(),
  },
  "DungeonMonster",
);
export type DungeonMonster = SchemaType<typeof DungeonMonster>;

export const DungeonShot = schema(
  {
    kind: t.string(),
    hostile: t.boolean(),
    x: t.float32(),
    z: t.float32(),
    vx: t.float32(),
    vz: t.float32(),
    radius: t.float32(),
  },
  "DungeonShot",
);
export type DungeonShot = SchemaType<typeof DungeonShot>;

/** A telegraph (where an enemy attack is about to land) or a lasting hazard (sim.ts SimMark). */
export const DungeonMark = schema(
  {
    /** circle | line | cone | ring | safe | room */
    shape: t.string(),
    x: t.float32(),
    z: t.float32(),
    r: t.float32(),
    len: t.float32(),
    width: t.float32(),
    angle: t.float32(),
    duration: t.float32(),
    left: t.float32(),
    heavy: t.boolean(),
    arc: t.float32(),
    inner: t.float32(),
    hazard: t.boolean(),
  },
  "DungeonMark",
);
export type DungeonMark = SchemaType<typeof DungeonMark>;

export const DungeonTrap = schema({ x: t.float32(), z: t.float32(), r: t.float32() }, "DungeonTrap");
export type DungeonTrap = SchemaType<typeof DungeonTrap>;

export const DungeonChest = schema({ x: t.float32(), z: t.float32(), gold: t.boolean(), opened: t.boolean() }, "DungeonChest");
export type DungeonChest = SchemaType<typeof DungeonChest>;

/** A Legend's area spell or field (Inferno, Blizzard, Thunderstorm, Caltrops, smoke). */
export const DungeonField = schema(
  { look: t.string(), x: t.float32(), z: t.float32(), r: t.float32(), left: t.float32(), seconds: t.float32() },
  "DungeonField",
);
export type DungeonField = SchemaType<typeof DungeonField>;

/** Terraform's stone wall. */
export const DungeonWall = schema(
  { x: t.float32(), z: t.float32(), angle: t.float32(), len: t.float32(), thick: t.float32(), left: t.float32(), look: t.string() },
  "DungeonWall",
);
export type DungeonWall = SchemaType<typeof DungeonWall>;

/** A Clockwork Turret. */
export const DungeonTurret = schema({ x: t.float32(), z: t.float32(), rotY: t.float32(), left: t.float32(), look: t.string() }, "DungeonTurret");
export type DungeonTurret = SchemaType<typeof DungeonTurret>;

export const TerraState = schema(
  {
    floor: t.uint8(),
    /** "intro" | "fight" | "cleared" | "sealed" (floor 100) */
    phase: t.string(),
    wave: t.uint8(),
    waves: t.uint8(),
    exitOpen: t.boolean(),
    /** This floor began at night: stronger monsters, richer rewards (world/sky.ts NIGHT_BONUS). */
    night: t.boolean(),
    bossId: t.string(),
    legends: t.map(DungeonLegend),
    monsters: t.map(DungeonMonster),
    shots: t.map(DungeonShot),
    marks: t.map(DungeonMark),
    traps: t.map(DungeonTrap),
    chests: t.map(DungeonChest),
    fields: t.map(DungeonField),
    walls: t.map(DungeonWall),
    turrets: t.map(DungeonTurret),
    /** Party runs: the Legend who leads the way down (their key in `legends`). */
    leaderId: t.string(),
    /** Party runs: members still on their way through the Portal Gate (the fight waits for them). */
    gathering: t.uint8(),
    /** Several parties and lone Legends share this floor. */
    shared: t.boolean(),
    /** Shared floors: seconds until the way down opens for everyone (0: nobody is ready yet). */
    descendIn: t.uint8(),
  },
  "TerraState",
);
export type TerraState = SchemaType<typeof TerraState>;

/* ---------- Server-side bookkeeping ---------- */

interface AuthData {
  uid: string;
  token: string;
  legend: LegendIdentity;
  progress: ProgressDoc;
  start: number;
  admin: boolean;
  controls: ControlPrefs | null;
}

interface Session {
  uid: string;
  token: string;
  name: string;
  classId: ClassId;
  /** The Legend's id inside the fight (stable across reconnects and rejoins). */
  playerId: string;
  move: MoveTracker;
  lastSnapAt: number;
  potionReadyAt: number;
  /** One database request at a time per Legend. */
  busy: boolean;
  /** Banked and on the way out: leaving now forfeits nothing. */
  done: boolean;
  /** The client has loaded the floor and said hello. */
  ready: boolean;
  /** Told their part in the run is over (fell). */
  sentHome: boolean;
  /** Fallen and said no to the Revival Charm (or can't be offered one). */
  declined: boolean;
  /** Paying for a Revival Charm right now: nobody is sent home meanwhile. */
  reviving: boolean;
  lastEmoteAt: number;
  welcome: DungeonWelcome;
}

/** A party member who dropped out, keeping their place for a while. */
interface Away {
  uid: string;
  name: string;
  playerId: string;
  welcome: DungeonWelcome;
  timer: ReturnType<typeof setTimeout>;
}

const TICK_HZ = 30;
const SERVER_WALK_RADIUS = PLAYER_COMBAT.radius - 0.15;
/** A party run starts this long after the first member is ready, even if others are still on their way, ms. */
const GATHER_MS = 15_000;
/** A party room nobody joins closes after this long, ms. */
const EMPTY_ROOM_MS = 60_000;
/** A fallen member is sent home this long after the floor is cleared (or everyone fell), ms. */
const SEND_HOME_MS = 2500;
/** Chat lines a (re)joining Legend sees. */
const CHAT_ON_ARRIVAL = 20;

/** Which run each Legend is in, so a second tab ends the first run. */
const activeRuns = new Map<string, TerraRoom>();
/** Shared floors open in this server process (one process for now; see docs/decisions.md). */
const sharedFloors = new Set<TerraRoom>();

/**
 * Places a lone Legend (partyId "") or a travelling party on a shared floor:
 * the fullest open floor on that start floor that has room for them and holds
 * nobody they blocked (or who blocked them), else a new one. The client then
 * joins the room by id; only Legends placed there get in.
 */
export async function placeOnSharedFloor(uids: string[], partyId: string, start: number): Promise<{ roomId: string; others: number }> {
  const open = [...sharedFloors].filter((r) => r.canAdmit(uids, start)).sort((a, b) => b.headcount() - a.headcount());
  const room = open[0];
  if (room) {
    const others = room.headcount();
    room.admitGroup(uids, partyId, start);
    return { roomId: room.roomId, others };
  }
  const ticket = socialHub().issueRunTicket({ partyId, members: uids, start, shared: true });
  const created = await matchMaker.createRoom(TERRA_ROOM, { start, ticket } satisfies TerraJoinOptions);
  return { roomId: created.roomId, others: 0 };
}

/** Test-only: the shared floors open now. */
export function sharedFloorsForTests(): ReadonlySet<TerraRoom> {
  return sharedFloors;
}
const joiningRuns = new Map<string, Promise<unknown>>();

export class TerraRoom extends Room<{ state: TerraState }> {
  override maxClients = 1;
  override maxMessagesPerSecond = 60;
  override state = new TerraState();
  /** Legends allowed in this run: the opener, or the party members who travelled. */
  readonly members = new Set<string>();
  /** Party runs: from the server's ticket. */
  private party: RunTicket | null = null;
  private sessions = new Map<string, Session>();
  private chants = new Map<string, { skillId: string; since: number; chantMs: number; x: number; z: number; floor: number; aim: number; dist?: number; assist: boolean }>();
  private away = new Map<string, Away>();
  /** Dropped connections the SDK may still bring back (cancelled if the Legend rejoins from a new one). */
  private reconnecting = new Map<string, ReturnType<Room["allowReconnection"]>>();
  private sim!: EscortDungeonSim;
  private runId = "";
  private chat = new RoomChat(this);
  private firstReadyAt = 0;
  private everJoined = false;
  /** Legends who have arrived at least once (party runs wait for the rest). */
  private arrived = new Set<string>();
  private lastStatusAt = 0;
  private sendHomeAt = 0;
  private seq = 0;
  /** Daily-mission events per Legend (by playerId), saved at each floor clear and when they leave. */
  private missionEvents = new Map<string, MissionEvent[]>();
  /** Every Legend who has been in this run: their account. */
  private uidOfPlayer = new Map<string, string>();
  /** Duels between Legends on this floor (pvp/duels.ts). */
  private duels!: Duels;
  /** Several parties and lone Legends share this floor (placeOnSharedFloor). */
  shared = false;
  /** Shared floors: Legends placed here who haven't arrived yet (the floor they were placed on, and until when). */
  private admissions = new Map<string, { start: number; expires: number }>();
  /** Shared floors: each account's group, a party id or "solo:<uid>" ("" on other runs). */
  private groupOfUid = new Map<string, string>();
  /** Each Legend's group by their key in the fight. */
  private groupOfPlayer = new Map<string, string>();
  /** Short public labels for the groups (g1, g2…), for name tags. */
  private groupLabels = new Map<string, string>();
  /** Parties on this floor and the floor each began on (party HUD, rejoining). */
  private partyStarts = new Map<string, number>();
  /** Shared floors: groups whose leader is ready at the open doorway, and when the way down opens for all. */
  private descentReady = new Set<string>();
  private descendAt = 0;

  override onCreate(options: TerraJoinOptions) {
    monitorSessions(this, (client) => this.sessions.get(client.sessionId));
    // Expire paid veils without waiting for a floor clear or a reconnect.
    this.clock.setInterval(() => {
      for (const session of this.sessions.values()) {
        const legend = this.state.legends.get(session.playerId);
        if (legend) {
          legend.auraSignal = auraSignal(session.welcome.progress);
          legend.auraElement = legend.auraSignal > 0 ? auraElement(session.welcome.progress, session.classId) : "";
        }
      }
    }, 5000);
    this.runId = `${Date.now().toString(36)}-${this.roomId}`;
    // A party run only with a ticket the server issued (clients can't make one up).
    this.party = options?.ticket ? (socialHub().takeRunTicket(options.ticket) ?? null) : null;
    if (this.party) {
      for (const uid of this.party.members) this.members.add(uid);
      // Room for a member to come back from a new connection while the old one is still closing;
      // only members get in anyway (onAuth).
      this.maxClients = this.party.members.length * 2;
      if (this.party.partyId) this.partyStarts.set(this.party.partyId, this.party.start);
      // Closed by the room itself (closeIfEmpty, EMPTY_ROOM_MS), so a stranger's refused join
      // before the party arrives can't close it (Colyseus would dispose an empty room then).
      this.autoDispose = false;
      if (this.party.shared) {
        this.shared = true;
        this.state.shared = true;
        this.maxClients = SHARED_FLOOR.cap * 2;
        this.admitGroup(this.party.members, this.party.partyId, this.party.start);
        sharedFloors.add(this);
        // Places given to Legends who never arrived lapse, so the floor has room again.
        this.clock.setInterval(() => this.expireAdmissions(), 1000);
      }
    }
    this.sim = new EscortDungeonSim(
      {
        onCheckpoint: (floor) => void this.checkpoint(floor),
        onApprenticeXp: (uid, hireId, amount, killId) => {
          void getServices().store.mutate(uid, `ap-xp-terra-${this.runId}-${killId}`, awardApprenticeXpRule(hireId, amount))
            .catch(e => console.error("[apprentice] dungeon XP persistence failed", e));
        },
        onFell: (p) => {
          if (this.sim.escorts.has(p.id)) return this.escortDied(p.id);
          countFall(this.sim.floor);
          return this.offerRevival(p);
        },
        onCooldown: (playerId, id, seconds) => this.sendTo(playerId, DUNGEON_MESSAGES.cooldown, { id, seconds } satisfies CooldownMessage),
        // A dash moved them: their client goes there too, and the movement check starts afresh.
        onMoved: (p) => {
          for (const [sessionId, x] of this.sessions) {
            if (x.playerId !== p.id) continue;
            resetMoveTracker(x.move);
            this.clients.getById(sessionId)?.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
          }
        },
        onKill: (kind, credited) => {
          const type = MONSTERS[kind]?.canonType;
          if (type) for (const p of credited) this.missionEvent(p.id, { kind: "kill", type, count: 1 });
        },
        onChest: (count, credited) => {
          for (const p of credited) this.missionEvent(p.id, { kind: "chest", count });
        },
        onFloorXp: (awards) => void this.saveFloorXp(awards),
        isNight: () => sky().isNight(),
        // The Eternium Ingot drops only in Terra (from floor 50).
        terra: true,
        skillDrops: true,
        onBossDown: (kind, killer, present) => void this.bossDown(kind, killer, present),
        // Shared floors: a kill pays the killing blow's party (canon: rivalry and stolen kills).
        ...(this.shared ? { groupOf: (p: SimPlayer) => this.groupOfPlayer.get(p.id) ?? "" } : {}),
        // Duels, then the party's friendly sparring: blows between Legends land only with consent here.
        pvp: (a, b) => {
          const ua = this.uidOfPlayer.get(a.id);
          const ub = this.uidOfPlayer.get(b.id);
          if (!ua || !ub) return null;
          return this.duels.between(ua, ub) ?? (socialHub().sparring(ua, ub) ? "spar" : null);
        },
        spare: (p, attacker) => {
          const uv = this.uidOfPlayer.get(p.id);
          const ua = this.uidOfPlayer.get(attacker.id);
          return Boolean(uv && ua && this.duels.spare(uv, ua));
        },
        onPushed: (p, distance) => {
          for (const x of this.sessions.values()) if (x.playerId === p.id) allowBurst(x.move, distance, 900);
        },
        onFloorCleared: (boss, standing) => {
          count("floorsCleared", standing.filter((p) => !p.id.startsWith("ap-")).length);
          for (const x of this.sessions.values()) void this.flushMastery(x.playerId, x.uid);
          const party = this.sim.partySize() > 1;
          for (const p of standing) {
            this.missionEvent(p.id, { kind: "floorCleared", party });
            if (boss) this.missionEvent(p.id, { kind: "bossDefeated" });
          }
          // Floors and bosses count at once; kills and chests ride along.
          for (const id of [...this.missionEvents.keys()]) this.flushMissions(id);
        },
      },
      Math.floor(Math.random() * 2 ** 31),
    );
    this.duels = new Duels({
      body: (uid) => {
        for (const x of this.sessions.values()) {
          if (x.uid !== uid) continue;
          const p = this.sim.players.get(x.playerId);
          return p && p.alive && !p.away ? { id: p.id, x: p.x, z: p.z, alive: p.alive } : null;
        }
        return null;
      },
      name: (uid) => socialHub().displayName(uid),
      send: (uid, type, message) => {
        for (const [sid, x] of this.sessions) if (x.uid === uid) this.clients.getById(sid)?.send(type, message);
      },
      announce: (text) => this.chat.system(text),
      now: () => Date.now(),
    });
    registerDuelHandlers(
      this,
      this.duels,
      (client) => this.sessions.get(client.sessionId)?.uid ?? null,
      (uid) => [...this.sessions.values()].some((x) => x.uid === uid),
    );
    // Terra's weather reaches the dungeon as its atmosphere; the clock decides night.
    sky().listeners.add(this.onSky);
    this.sim.startFloor(this.party ? this.party.start : (validStart(options?.start) ?? 1));
    this.mirror();

    // "hello" also says the client has loaded the floor: the fight waits for it.
    this.onMessage(DUNGEON_MESSAGES.hello, (client) => {
      const s = this.sessions.get(client.sessionId);
      if (!s) return null;
      s.ready = true;
      this.firstReadyAt ||= Date.now();
      // Terra's sky (the clock, and the weather that becomes the dungeon's atmosphere), now the client listens.
      client.send(SKY_MESSAGES.state, sky().state("terra"));
      return s.welcome;
    });
    this.onMessage(DUNGEON_MESSAGES.move, (client, m: MoveMessage) => this.handleMove(client, m));
    this.onMessage(DUNGEON_MESSAGES.attack, (client, m: AttackMessage) => {
      const s = this.sessions.get(client.sessionId);
      if (s?.ready && !s.done && typeof m?.aim === "number") this.sim.attack(s.playerId, m.aim, m.assist === true);
    });
    this.onMessage(DUNGEON_MESSAGES.skill, (client, m: SkillMessage): SkillResponse => {
      const sessionId = client.sessionId;
      const s = this.sessions.get(sessionId);
      if (!s?.ready || s.done || typeof m?.skillId !== "string" || !Number.isFinite(m.aim))
        return { ok: false, error: "Bad request." };
      const p = this.sim.players.get(s.playerId);
      // Mages cast spells; Swordsmen and Merchants use skills.
      const word = s.classId === "mage" ? "spell" : "skill";
      if (!p?.alive) return { ok: false, error: s.classId === "mage" ? "You can't cast now." : "You can't do that now." };
      const def = SKILL_COMBAT[m.skillId];
      const info = SKILLS[m.skillId];
      if (!def || !info || !p.skills.has(m.skillId) || (info.classId !== "any" && info.classId !== s.classId && !s.welcome?.progress?.grace))
        return { ok: false, error: `You haven't learned that ${word}.` };
      const dist = typeof m.dist === "number" && Number.isFinite(m.dist) ? m.dist : undefined;
      const required = s.classId === "mage" ? mageChantMs(m.skillId, p.stats.intelligence) : 0;
      if (m.phase === "begin") {
        if (this.chants.has(sessionId)) return { ok: false, error: "Finish the current chant first." };
        if ((p.readyAt.get(m.skillId) ?? -Infinity) > this.sim.time) return { ok: false, error: "Spell still cooling down." };
        this.chants.set(sessionId, {
          skillId: m.skillId, since: Date.now(), chantMs: required, x: p.x, z: p.z, floor: this.sim.floor,
          aim: m.aim, ...(dist === undefined ? {} : { dist }), assist: m.assist === true,
        });
        return { ok: true, chantMs: required };
      }
      if (m.phase === "release") {
        const started = this.chants.get(sessionId);
        if (!started || started.skillId !== m.skillId) return { ok: false, error: "Begin the chant before releasing." };
        const heldMs = Math.max(0, Date.now() - started.since);
        // Client cannot claim an arbitrary charge duration. Only time actually
        // elapsed on the server counts; early release finishes chanting first.
        const extra = chargedSpellMultiplier(m.skillId, Math.max(0, heldMs - started.chantMs));
        const delayMs = Math.max(0, started.chantMs - heldMs);
        const finish = () => {
          if (this.chants.get(sessionId) !== started) return;
          this.chants.delete(sessionId);
          const current = this.sessions.get(sessionId);
          const body = current && this.sim.players.get(current.playerId);
          if (!current || current !== s || !body?.alive || current.done || this.sim.floor !== started.floor) return;
          // Casting while running or dodging would defeat the vulnerability of a chant.
          if (Math.hypot(body.x - started.x, body.z - started.z) > 0.85) return;
          this.sim.skill(current.playerId, started.skillId, started.aim, started.dist, started.assist, extra, current.welcome.progress.disintegrationTier ?? 1);
        };
        if (delayMs) this.clock.setTimeout(finish, delayMs);
        else finish();
        return { ok: true };
      }
      if (s.classId === "mage" && required > 0) return { ok: false, error: "Begin the chant first." };
      if (this.chants.has(sessionId)) return { ok: false, error: "Already chanting." };
      const error = this.sim.skill(s.playerId, m.skillId, m.aim, dist, m.assist === true);
      return error ? { ok: false, error } : { ok: true };
    });
    this.onMessage(DUNGEON_MESSAGES.potion, (client, m: PotionRequest) => this.handlePotion(client, m));
    this.onMessage(DUNGEON_MESSAGES.descend, (client) => this.handleDescend(client));
    this.onMessage(DUNGEON_MESSAGES.leave, (client) => this.handleLeave(client));
    this.onMessage(DUNGEON_MESSAGES.chat, (client, m: ChatSendRequest): ChatResponse => this.chat.say(client, m?.text));
    this.onMessage(
      DUNGEON_MESSAGES.report,
      (client, m: ReportRequest): Promise<ReportResponse> => this.chat.report(client, m?.messageId, m?.reason),
    );
    registerSocialHandlers(this, (client) => this.sessions.get(client.sessionId)?.uid);
    registerControlsHandlers(this, (client) => this.sessions.get(client.sessionId)?.uid);
    this.onMessage(DUNGEON_MESSAGES.emote, (client, m: EmoteRequest) => this.handleEmote(client, m));
    this.onMessage(DUNGEON_MESSAGES.revive, (client) => this.handleRevive(client));
    this.onMessage(GROWTH_MESSAGES.skillBar, async (client, m: SkillBarRequest) => {
      const s = this.sessions.get(client.sessionId);
      if (!s) return { ok: false, error: "Not in Terra." };
      if (typeof m?.requestId !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(m.requestId)) return { ok: false, error: "Bad request." };
      const out = await getServices().store.mutate(s.uid, null, (cur) => setSkillBar(cur, s.classId, m.bar));
      if (out.ok) s.welcome = { ...s.welcome, progress: out.progress };
      return out.ok ? { ok: true, progress: out.progress } : { ok: false, error: out.error };
    });
    this.onMessage(DUNGEON_MESSAGES.decline, (client) => {
      const s = this.sessions.get(client.sessionId);
      if (s && !this.sim.players.get(s.playerId)?.alive) s.declined = true;
    });
    this.onMessage(DUNGEON_MESSAGES.dodge, (client, m: DodgeMessage) => {
      const me = this.player(client);
      if (!me || !isDodgeKind(m?.kind) || !Number.isFinite(m?.dir)) return;
      if (!this.sim.dodge(me.p.id, m.kind)) return;
      // The roll covers more ground than running; the next few moves may.
      allowBurst(me.s.move, DODGE.distance, DODGE.seconds * 1000 + 600);
      const l = this.state.legends.get(me.p.id);
      if (l) {
        l.emote = "";
        l.crouch = false;
      }
    });

    // Placing stat points works mid-run too (the fight picks up the new stats at once).
    this.onMessage(GROWTH_MESSAGES.allocate, (client, m: AllocateRequest) => this.handleAllocate(client, m));
    this.onMessage(GROWTH_MESSAGES.panel, (client, m: PanelMessage) => {
      const s = this.sessions.get(client.sessionId);
      const l = s && this.state.legends.get(s.playerId);
      if (!s || !l) return;
      // The room's message limit keeps this from flooding; only the latest state matters.
      l.panel = m?.state === 1 || m?.state === 2 ? m.state : 0;
    });
    this.onMessage(GROWTH_MESSAGES.peek, (client, m: PeekRequest): PeekResponse => {
      const other = typeof m?.id === "string" ? this.sim.players.get(m.id) : undefined;
      const l = typeof m?.id === "string" ? this.state.legends.get(m.id) : undefined;
      if (!other || !l || !this.sessions.has(client.sessionId)) return { ok: false, error: "They're not here." };
      if (l.panel !== 2) return { ok: false, error: `${other.name} keeps their stats to themselves.` };
      return { ok: true, name: other.name, classId: other.classId, level: other.level, stats: other.stats, power: other.power };
    });
    // Daily-mission XP can level a Legend mid-run.
    this.onProgress = (uid, progress) => {
      for (const s of this.sessions.values()) if (s.uid === uid) this.syncProgress(s, progress);
    };
    progressListeners.add(this.onProgress);

    // Owner tools: checked against the `admin` claim, logged, invisible to everyone else.
    this.onMessage(ADMIN_MESSAGES.floor, (client, m: AdminFloorRequest) =>
      runAdmin(this.actor(client), "floor", { floor: Number(m?.floor) || 0, from: this.sim.floor }, `terra:${this.roomId}`, () =>
        this.adminJump(Number(m?.floor)),
      ),
    );
    this.onMessage(ADMIN_MESSAGES.grant, (client, m: AdminGrantRequest) => {
      const actor = this.actor(client);
      return runAdmin(actor, "grant", grantDetails(m), `terra:${this.roomId}`, () => grantNexium(actor!, m));
    });
    registerAdminAccountHandlers(
      this,
      (client) => this.actor(client),
      () => `terra:${this.roomId}`,
    );
    this.onMessage(ADMIN_MESSAGES.refill, (client) =>
      runAdmin(this.actor(client), "refill", { floor: this.sim.floor }, `terra:${this.roomId}`, (): AdminResponse => {
        const me = this.player(client);
        if (!me) return { ok: false, error: "Not in Terra." };
        if (!me.p.alive) return { ok: false, error: "You've fallen; refilling can't bring you back." };
        this.sim.heal(me.p.id, me.p.maxHp, me.p.maxMana);
        return { ok: true, note: "HP and mana refilled." };
      }),
    );

    // A party room the party never reached closes by itself.
    if (this.party) {
      this.clock.setTimeout(() => {
        if (!this.everJoined) void this.disconnect();
      }, EMPTY_ROOM_MS);
    }

    this.setSimulationInterval((ms) => this.tick(Math.min(ms, 100) / 1000), 1000 / TICK_HZ);
  }

  override async onAuth(_client: Client, options: TerraJoinOptions, context: AuthContext): Promise<AuthData> {
    if (!context.token) throw new Error("Missing auth token");
    const { verifyToken, store } = getServices();
    const { uid, adult, admin } = await verifyToken(context.token);
    // 18+ only: accounts that haven't confirmed their age can't play.
    if (!adult) throw new Error("Confirm your age first");
    if (this.members.size > 0 && !this.members.has(uid))
      throw new Error(this.shared ? "Your place on this floor has lapsed. Go through the Portal Gate again." : "This run belongs to another Legend.");
    if ([...this.sessions.values()].some((s) => s.uid === uid && (s.done || s.sentHome))) throw new Error("Your run has ended.");
    const legend = await store.loadLegend(uid);
    if (!legend) throw new Error("No Legend for this account yet");
    const granted = await store.mutate(uid, "level-grant", grantLevels);
    if (!granted.ok) throw new Error("This account has been closed.");
    const { progress } = granted;
    const start = validStart(options?.start);
    // Coming back to a run you dropped out of (or still hold a connection to): no checks on the start floor.
    const rejoining = [...this.away.values()].some((a) => a.uid === uid) || [...this.sessions.values()].some((s) => s.uid === uid);
    if (!rejoining) {
      const placed = this.admissions.get(uid);
      if (this.shared) {
        // Placed on this floor at the gate; the way down waits for Legends on their way.
        if (!placed) throw new Error("Your place on this floor has lapsed. Go through the Portal Gate again.");
        if (start !== placed.start || this.sim.floor !== placed.start) throw new Error("This floor moved on. Go through the Portal Gate again.");
      } else if (this.party) {
        // The party's start floor was checked against every member when the gate opened.
        if (start !== this.party.start) throw new Error("This run started on another floor.");
      } else {
        // Owner accounts may start a solo run on any floor (testing; logged when they ask the gate in Aetheria).
        if (!start || (!admin && !allowedStartFloors(progress.checkpointFloor).includes(start)))
          throw new Error("You can't start on that floor.");
        if (start !== this.sim.floor) throw new Error("This run started on another floor.");
      }
    }
    await socialHub().prepare(uid, admin);
    const controls = await loadControls(uid);
    return { uid, token: context.token, legend, progress, start: start ?? this.sim.floor, admin, controls };
  }

  override async onJoin(client: Client, _options: unknown, auth: AuthData) {
    return serial(joiningRuns, auth.uid, () => this.joinLegend(client, auth));
  }

  private async joinLegend(client: Client, auth: AuthData) {
    // Recheck after waiting for another join: onAuth may have preceded banking.
    if ([...this.sessions.values()].some((s) => s.uid === auth.uid && (s.done || s.sentHome))) throw new Error("Your run has ended.");
    // One run per Legend: a run in another tab ends (and forfeits) the older one.
    const other = activeRuns.get(auth.uid);
    if (other && other !== this) other.endRunFor(auth.uid, "You entered Terra from another tab.");
    activeRuns.set(auth.uid, this);
    // Insights: a player seen today (a run begun is counted below, on a fresh arrival).
    countPlayer(auth.uid);
    this.members.add(auth.uid);
    // Saved positions: they're in Terra now. Unless they come back through the gate (or fall), the capital puts them at the plaza.
    this.markWhereabouts(auth.uid, { zone: "terra", leftBy: null });
    this.arrived.add(auth.uid);
    this.everJoined = true;

    // Back while the server still holds the old, dropped connection: take over its place.
    const stale = [...this.sessions.entries()].find(([, s]) => s.uid === auth.uid);
    if (stale) {
      const [oldId, old] = stale;
      this.sessions.delete(oldId);
      this.chat.leave(oldId);
      this.clients.getById(oldId)?.leave(CloseCode.CONSENTED, "Signed in from another tab");
      this.reconnecting.get(oldId)?.reject(new Error("Rejoined from a new connection"));
      this.reconnecting.delete(oldId);
      const p = this.sim.players.get(old.playerId);
      if (p) p.away = false;
      this.addSession(client, auth, old.playerId, {
        ...old.welcome,
        rejoined: true,
        recentChat: this.chat.recent(auth.uid, CHAT_ON_ARRIVAL),
      });
      if (p) client.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
      return;
    }

    const back = [...this.away.values()].find((a) => a.uid === auth.uid);
    if (back) {
      // Rejoining: the same Legend in the fight, nothing charged again.
      clearTimeout(back.timer);
      this.away.delete(back.playerId);
      const p = this.sim.players.get(back.playerId);
      if (p) p.away = false;
      this.addSession(client, auth, back.playerId, {
        ...back.welcome,
        rejoined: true,
        recentChat: this.chat.recent(auth.uid, CHAT_ON_ARRIVAL),
      });
      if (p) client.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
      this.chat.system(`${auth.legend.name} is back.`);
      this.mirror();
      return;
    }

    // A fresh arrival: a run begun, and on a shared floor, their place taken up.
    count("runs");
    this.admissions.delete(auth.uid);
    // The Portal Gate fee, once per run (waived if the Legend can't pay).
    let portalFee = 0;
    let progress = auth.progress;
    const paid = await getServices().store.mutate(auth.uid, `portal-${this.runId}`, (p) => {
      const out = chargePortal(p, "aetheria-terra", PORTAL_FEE_TERRA);
      portalFee = out.charged ?? 0;
      return out;
    });
    progress = paid.progress;
    if (!paid.ok) throw new Error("This account has been closed.");

    const build = buildOf(progress);
    const vitals = maxVitals(build.stats);
    const playerId = `L-${++this.seq}-${client.sessionId}`;
    // Shared floors: their party (or themselves alone), set before the fight knows them.
    const group = this.shared ? (this.groupOfUid.get(auth.uid) ?? `solo:${auth.uid}`) : "";
    this.groupOfPlayer.set(playerId, group);
    if (group && !this.groupLabels.has(group)) this.groupLabels.set(group, `g${this.groupLabels.size + 1}`);
    this.sim.addPlayer({
      id: playerId,
      name: auth.legend.name,
      classId: auth.legend.classId,
      appearance: auth.legend.appearance,
      stats: build.stats,
      power: build.power,
      level: progress.level,
      deepestFloor: progress.deepestFloor,
      bestiary: new Set(progress.bestiary ?? []),
      firstBlood: new Set(progress.firstBlood ?? []),
      grace: progress.grace === true,
      skillUses: { ...(progress.skillUses ?? {}) },
      skills: new Set(progress.skills),
      path: progress,
      affinities: progress.magic?.affinities ?? [],
      hp: vitals.hp,
      maxHp: vitals.hp,
      mana: vitals.mana,
      maxMana: vitals.mana,
    });
    const legend = new DungeonLegend();
    legend.name = auth.legend.name;
    legend.classId = auth.legend.classId;
    legend.appearance = JSON.stringify(auth.legend.appearance);
    legend.level = progress.level;
    legend.auraSignal = auraSignal(progress);
    legend.auraElement = legend.auraSignal > 0 ? auraElement(progress, auth.legend.classId) : "";
    legend.panel = 0;
    legend.gear = JSON.stringify(gearLookOf(progress));
    legend.rank = progress.martialRank;
    legend.path = pathTitle(auth.legend.classId, progress);
    legend.emote = "";
    legend.emoteSeq = 0;
    legend.crouch = false;
    this.state.legends.set(playerId, legend);
    this.addSession(client, auth, playerId, {
      runId: this.runId,
      startFloor: auth.start,
      portalFee,
      skills: progress.skills,
      inventory: progress.inventory,
      progress,
      playerId,
      party: this.shared ? Boolean(group) && !group.startsWith("solo:") : Boolean(this.party),
      shared: this.shared,
      rejoined: false,
      recentChat: this.chat.recent(auth.uid, CHAT_ON_ARRIVAL),
      controls: auth.controls,
    });
    if (this.party) this.chat.system(`${auth.legend.name} came through the Portal Gate.`);
    if (this.shared) this.updatePartyRun();
    this.mirror();
  }

  private addSession(client: Client, auth: AuthData, playerId: string, welcome: DungeonWelcome) {
    this.uidOfPlayer.set(playerId, auth.uid);
    this.sessions.set(client.sessionId, {
      uid: auth.uid,
      token: auth.token,
      name: auth.legend.name,
      classId: auth.legend.classId,
      playerId,
      move: newMoveTracker(),
      lastSnapAt: 0,
      potionReadyAt: 0,
      busy: false,
      done: false,
      ready: false,
      sentHome: false,
      declined: false,
      reviving: false,
      lastEmoteAt: 0,
      welcome: { ...welcome, controls: auth.controls },
    });
    this.chat.join(client.sessionId, auth.uid, auth.legend.name);
    const p = this.sim.players.get(playerId);
    // Agility's speed bonus, for the server's movement check.
    this.sessions.get(client.sessionId)!.move.speedMult = p?.fx.moveSpeed ?? 1;
    socialHub().attach({
      uid: auth.uid,
      name: auth.legend.name,
      classId: auth.legend.classId,
      level: welcome.progress.level,
      client,
      room: "terra",
      roomId: this.roomId,
      hp: p?.hp ?? 0,
      maxHp: p?.maxHp ?? 0,
      mana: p?.mana ?? 0,
      maxMana: p?.maxMana ?? 0,
      alive: p?.alive ?? true,
      floor: this.sim.floor,
      checkpoint: welcome.progress.checkpointFloor,
    });
    // A persistent hire crosses the Portal Gate with its owner. It is a
    // real monster-targetable actor but receives no dungeon loot or XP.
    const hire = welcome.progress.apprentice;
    if (p && apprenticeActive(hire)) {
      const escort = this.sim.addEscort(p, auth.uid, hire);
      if (escort && !this.state.legends.has(escort.id)) {
        const follower = new DungeonLegend();
        follower.name = escort.name;
        follower.classId = escort.classId;
        follower.appearance = JSON.stringify(escort.appearance);
        follower.level = escort.level;
        follower.rank = hire.rank;
        follower.path = apprenticeRankName(hire.rank);
        follower.gear = "";
        follower.emote = "";
        follower.weaponDrawn = true;
        this.state.legends.set(escort.id, follower);
      }
    }
    this.updatePartyRun();
    // Today's missions, for the missions panel.
    void trackMissions(auth.uid, []);
  }

  override onDrop(client: Client) {
    this.chants.delete(client.sessionId);
    // A dropped connection gets a short grace period with the same session; the fight goes on meanwhile.
    const wait = this.allowReconnection(client, RECONNECT_SECONDS);
    this.reconnecting.set(client.sessionId, wait);
    // In a party run the others fight on; until the Legend is back, monsters leave them be.
    this.setAway(client.sessionId, true);
    wait.then(
      () => this.reconnecting.delete(client.sessionId),
      () => this.reconnecting.delete(client.sessionId),
    );
  }

  override onReconnect(client: Client) {
    const s = this.sessions.get(client.sessionId);
    const p = s && this.sim.players.get(s.playerId);
    this.setAway(client.sessionId, false);
    if (s && p) {
      resetMoveTracker(s.move);
      client.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
    }
  }

  override onLeave(client: Client, code?: number) {
    this.chants.delete(client.sessionId);
    const s = this.sessions.get(client.sessionId);
    if (!s) return;
    this.sessions.delete(client.sessionId);
    this.chat.leave(client.sessionId);
    socialHub().detach(s.uid, client);
    if (activeRuns.get(s.uid) === this) activeRuns.delete(s.uid);
    if (![...this.sessions.values()].some((x) => x.uid === s.uid)) this.duels.leave(s.uid);
    const p = this.sim.players.get(s.playerId);
    // Lost for good without banking: in a party run that's still going, keep their place for a while.
    const keep = this.party && !s.done && !s.sentHome && code !== CloseCode.CONSENTED && p?.alive && this.sessions.size > 0;
    if (keep && p) {
      p.away = true;
      this.away.set(s.playerId, {
        uid: s.uid,
        name: s.name,
        playerId: s.playerId,
        welcome: s.welcome,
        timer: setTimeout(() => this.dropAway(s.playerId), REJOIN_SECONDS * 1000),
      });
      this.chat.system(`${s.name} lost their connection. They have ${REJOIN_SECONDS} seconds to come back.`);
      this.mirror();
      this.updatePartyRun();
      return;
    }
    // Otherwise (banked, fell, abandoned, or a solo run) they're gone; anything unbanked is forfeit.
    // What they did still counts for their daily missions.
    this.flushMissions(s.playerId);
    this.removePlayer(s.playerId, s.uid);
  }

  /** An apprentice's death is permanent and non-refundable, even mid-run. */
  private escortDied(id: string) {
    const meta = this.sim.escorts.get(id);
    if (!meta) return;
    this.sim.removeEscort(meta.ownerId);
    this.state.legends.delete(id);
    void getServices().store.mutate(meta.uid, `apprentice-death-${id}`, killApprenticeRule(id, Date.now()))
      .then(result => {
        if (result.ok) this.syncProgressForOwner(meta.uid, result.progress);
      }).catch(error => console.error("Terra escort death persist failed", error));
    socialHub().notice(meta.uid, "Your apprentice fell in Terra. The contract has ended; there is no refund.");
    console.info(`[apprentice:terra-death] owner=${meta.uid} rank=${apprenticeRankName(meta.hire.rank)} id=${id}`);
  }

  /** Canon First Blood and Legendary Skills when a boss falls (economy/books.ts). */
  private async bossDown(kind: MonsterKind, killer: SimPlayer | undefined, present: SimPlayer[]) {
    count("bosses");
    const witness = (p: SimPlayer) => {
      const uid = this.uidOfPlayer.get(p.id);
      return uid ? { uid, name: p.name, classId: p.classId } : null;
    };
    const seen = present.map(witness).filter((w): w is NonNullable<typeof w> => w !== null);
    try {
      const out = await bossDown(kind, killer ? (witness(killer) ?? undefined) : undefined, seen);
      const boss = monsterDef(kind).name;
      if (out.firstBlood) {
        for (const p of present) p.firstBlood?.add(kind);
        const names = seen.map((w) => w.name).join(", ");
        worldEvents().announce(`First Blood: ${names} brought down ${boss} for the first time in the Nexus. Their XP on its floors is raised for good.`);
      }
      if (out.legendary) {
        const skill = SKILLS[out.legendary.skill]!;
        const p = killer;
        p?.skills.add(skill.id);
        worldEvents().announce(`The Nexus has chosen: ${out.legendary.name} struck the killing blow on ${boss} and holds the Legendary Skill ${skill.name}. No other Legend can ever hold it.`);
        if (p) this.sim.emit({ t: "banner", title: "Legendary Skill", sub: `${skill.name} binds itself to ${out.legendary.name}` });
      }
      for (const [uid, progress] of out.progress) this.syncProgressForOwner(uid, progress);
    } catch (err) {
      console.error("boss-down firsts failed", err);
    }
  }

  private syncProgressForOwner(uid: string, progress: ProgressDoc) {
    for (const session of this.sessions.values())
      if (session.uid === uid) this.syncProgress(session, progress);
  }

  /** A party member whose connection dropped: out of the fight (not hurt, not counted) until back. */
  private setAway(sessionId: string, away: boolean) {
    const s = this.sessions.get(sessionId);
    const p = this.party && s ? this.sim.players.get(s.playerId) : undefined;
    if (!p || p.away === away) return;
    p.away = away;
    this.mirror();
  }

  private dropAway(playerId: string) {
    const a = this.away.get(playerId);
    if (!a) return;
    this.away.delete(playerId);
    this.chat.system(`${a.name} didn't come back and leaves the run.`);
    this.flushMissions(playerId);
    this.removePlayer(playerId, a.uid);
  }

  private removePlayer(playerId: string, uid: string) {
    this.sim.removeEscort(playerId);
    // Mastery earned is never lost: it's saved as they go.
    void this.flushMastery(playerId, uid);
    this.sim.removePlayer(playerId);
    this.state.legends.delete(playerId);
    this.members.delete(uid);
    this.updatePartyRun();
    this.closeIfEmpty();
  }

  /** Nobody left, and nobody on their way: the run is over. */
  private closeIfEmpty() {
    if (this.sessions.size === 0 && this.away.size === 0 && this.admissions.size === 0) void this.disconnect();
  }

  private onSky: SkyListener = (zone, state) => {
    if (zone === "terra") this.broadcast(SKY_MESSAGES.state, state);
  };

  override onDispose() {
    sharedFloors.delete(this);
    this.chants.clear();
    sky().listeners.delete(this.onSky);
    progressListeners.delete(this.onProgress);
    for (const id of [...this.missionEvents.keys()]) this.flushMissions(id);
    for (const a of this.away.values()) clearTimeout(a.timer);
    for (const [uid, room] of activeRuns) if (room === this) activeRuns.delete(uid);
    socialHub().endRun(this.roomId);
  }

  /** Ends this Legend's part in the run (another tab took over). */
  endRunFor(uid: string, reason: string) {
    for (const [sessionId, s] of this.sessions) {
      if (s.uid === uid) this.clients.getById(sessionId)?.leave(CloseCode.CONSENTED, reason);
    }
    for (const a of this.away.values()) if (a.uid === uid) this.dropAway(a.playerId);
  }

  /** Keeps the party's run record (who is on it) up to date for the party HUD and rejoining. */
  private updatePartyRun() {
    if (!this.party) return;
    const members = [...this.sessions.values()].map((s) => s.uid).concat([...this.away.values()].map((a) => a.uid));
    if (!this.shared) {
      socialHub().setRun(this.party.partyId, members.length ? { roomId: this.roomId, members, start: this.party.start } : null);
      return;
    }
    // A shared floor: each party here keeps its own record (members still arriving count too).
    const placed = [...new Set([...members, ...this.admissions.keys()])];
    for (const [partyId, start] of this.partyStarts) {
      const mine = placed.filter((uid) => this.groupOfUid.get(uid) === partyId);
      socialHub().setRun(partyId, mine.length ? { roomId: this.roomId, members: mine, start } : null);
      if (!mine.length) this.partyStarts.delete(partyId);
    }
  }

  /* ---------- Tick ---------- */

  private tick(dt: number) {
    // Nothing moves until someone has the floor loaded (phones can take a few seconds),
    // and a party run waits for everyone who travelled (or GATHER_MS).
    const ready = [...this.sessions.values()].filter((s) => s.ready).length;
    if (!ready) return;
    const gathering = this.party ? this.party.members.filter((uid) => !this.arrived.has(uid)).length + (this.sessions.size - ready) : 0;
    if (this.state.gathering !== gathering) this.state.gathering = gathering;
    if (gathering > 0 && Date.now() - this.firstReadyAt < GATHER_MS && this.sim.time === 0) return;
    this.sim.step(dt);
    // Expiry uses real time, not simulated seconds. Cleaning here also
    // removes the actor from combat targeting and public replication.
    for (const [id, escort] of [...this.sim.escorts]) if (!apprenticeActive(escort.hire)) {
      this.sim.removeEscort(escort.ownerId);
      this.state.legends.delete(id);
    }
    this.duels.step();
    const events = this.sim.drainEvents();
    if (events.length) this.broadcast(DUNGEON_MESSAGES.fx, events satisfies CombatEvent[]);
    this.sendFallenHome();
    if (this.shared) this.tryDescendShared();
    this.mirror();
    if (Date.now() - this.lastStatusAt > 500) {
      this.lastStatusAt = Date.now();
      this.reportStatus();
    }
  }

  /**
   * A fallen Legend watches the others until the floor is cleared, then goes
   * back to Aetheria. If everyone has fallen, everyone goes.
   */
  private sendFallenHome() {
    const fallen = [...this.sessions.entries()].filter(([, s]) => !s.sentHome && !this.sim.players.get(s.playerId)?.alive);
    if (!fallen.length) {
      this.sendHomeAt = 0;
      return;
    }
    // Someone may still get up with a Revival Charm: wait for them to decide.
    if (fallen.some(([, s]) => this.deciding(s))) {
      this.sendHomeAt = 0;
      return;
    }
    const allDown = this.sim.alivePlayers().length === 0;
    if (!allDown && !this.sim.canLeave()) return;
    this.sendHomeAt ||= Date.now() + SEND_HOME_MS;
    if (Date.now() < this.sendHomeAt) return;
    this.sendHomeAt = 0;
    for (const [sessionId, s] of fallen) {
      s.sentHome = true;
      this.sim.forfeitFallen(s.playerId);
      this.markWhereabouts(s.uid, { leftBy: "fell" });
      this.clients
        .getById(sessionId)
        ?.send(DUNGEON_MESSAGES.sentHome, { reason: allDown ? "party-fell" : "fell" } satisfies SentHomeMessage);
    }
  }

  /** Each Legend's HP, mana and floor, for their party's HUD. */
  private reportStatus() {
    const hub = socialHub();
    for (const s of this.sessions.values()) {
      const p = this.sim.players.get(s.playerId);
      if (p) hub.update(s.uid, { hp: p.hp, maxHp: p.maxHp, mana: p.mana, maxMana: p.maxMana, alive: p.alive, floor: this.sim.floor });
    }
  }

  /** Who leads the way down: the party leader if they're here and standing, else the first member standing. */
  private runLeader(): string {
    return this.leaderOf("");
  }

  /** Standing Legends still in the run (not banked, not away) of one group ("" on a run with one party). */
  private standingIn(group: string): Session[] {
    return [...this.sessions.values()].filter((s) => {
      const p = this.sim.players.get(s.playerId);
      return !s.done && p?.alive && !p.away && (this.groupOfPlayer.get(s.playerId) ?? "") === group;
    });
  }

  /** A group's leader down the stairs: their party leader if here and standing, else their first member standing. */
  private leaderOf(group: string): string {
    const standing = this.standingIn(group);
    if (standing.length <= 1 || (!this.party && !this.shared)) return standing[0]?.playerId ?? "";
    const leaderUid = socialHub().partyFor(standing[0]!.uid)?.leader;
    return (standing.find((s) => s.uid === leaderUid) ?? standing[0])!.playerId;
  }

  /** Groups with someone standing on this floor. */
  private standingGroups(): Set<string> {
    const out = new Set<string>();
    for (const s of this.sessions.values()) {
      const p = this.sim.players.get(s.playerId);
      if (!s.done && p?.alive && !p.away) out.add(this.groupOfPlayer.get(s.playerId) ?? "");
    }
    return out;
  }

  /* ---------- Shared floors ---------- */

  /** Legends on this floor or on their way to it (banked and fallen ones who were sent home don't count). */
  headcount(): number {
    let n = this.admissions.size + this.away.size;
    for (const s of this.sessions.values()) if (!s.done && !s.sentHome) n++;
    return n;
  }

  /** Whether these Legends can be placed here: the same floor, still being fought, room for them, nobody blocked. */
  canAdmit(uids: string[], start: number): boolean {
    if (!this.shared || this.sim.floor !== start || this.descendAt || this.descentReady.size) return false;
    if (this.sim.phase !== "intro" && this.sim.phase !== "fight") return false;
    // Closing: everyone has gone.
    if (this.everJoined && this.sessions.size === 0 && this.away.size === 0) return false;
    if (uids.some((u) => this.members.has(u))) return false;
    if (this.headcount() + uids.length > SHARED_FLOOR.cap) return false;
    const hub = socialHub();
    const here = [...this.members];
    return !uids.some((a) => here.some((b) => hub.blockedEither(a, b)));
  }

  /** Gives these Legends a place here (a party travels as one group; a lone Legend is their own). */
  admitGroup(uids: string[], partyId: string, start: number) {
    const expires = Date.now() + SHARED_FLOOR.admitSeconds * 1000;
    for (const uid of uids) {
      this.members.add(uid);
      this.groupOfUid.set(uid, partyId || `solo:${uid}`);
      this.admissions.set(uid, { start, expires });
    }
    if (partyId) this.partyStarts.set(partyId, start);
  }

  private expireAdmissions() {
    const now = Date.now();
    let lapsed = false;
    for (const [uid, a] of this.admissions) {
      if (a.expires > now) continue;
      lapsed = true;
      this.admissions.delete(uid);
      if (![...this.sessions.values()].some((s) => s.uid === uid)) {
        this.members.delete(uid);
        this.groupOfUid.delete(uid);
      }
    }
    if (!lapsed) return;
    this.updatePartyRun();
    if (this.everJoined) this.closeIfEmpty();
  }

  /**
   * Shared floors: a group's leader at the open doorway says they're ready.
   * The way down opens for everyone standing once every group is ready, or
   * SHARED_FLOOR.descendWaitSeconds after the first one was.
   */
  private readyToDescend(s: Session): DescendResponse {
    const group = this.groupOfPlayer.get(s.playerId) ?? "";
    const leader = this.leaderOf(group);
    if (leader !== s.playerId) return { ok: false, error: `${this.state.legends.get(leader)?.name ?? "Your party leader"} leads your party down.` };
    if (!this.descentReady.has(group)) {
      this.descentReady.add(group);
      if (!this.descendAt && !this.everyoneReady()) {
        this.descendAt = Date.now() + SHARED_FLOOR.descendWaitSeconds * 1000;
        this.chat.system(
          `${s.name} is ready to go down. The way down opens for everyone on this floor in ${SHARED_FLOOR.descendWaitSeconds} seconds. Bank and return before then if you'd rather not go.`,
        );
      }
    }
    this.tryDescendShared();
    return { ok: true };
  }

  private everyoneReady(): boolean {
    return this.admissions.size === 0 && [...this.standingGroups()].every((g) => this.descentReady.has(g));
  }

  /** Takes the shared floor down once everyone is ready or the wait is over (never while someone is still arriving or deciding). */
  private tryDescendShared() {
    if (!this.descentReady.size) return;
    if (!this.sim.canDescend() || this.sim.phase === "sealed" || this.sim.floor >= BUILT_FLOORS) return;
    if (!this.everyoneReady() && Date.now() < this.descendAt) return;
    if (this.admissions.size) return;
    if ([...this.sessions.values()].some((x) => !x.sentHome && this.deciding(x))) return;
    // Nobody ready is still standing (they banked or fell): wait for someone to step up again.
    if (![...this.standingGroups()].some((g) => this.descentReady.has(g))) {
      this.descentReady.clear();
      this.descendAt = 0;
      return;
    }
    this.descendNow();
  }

  /** Copies the fight into the shared state (only what changed is sent). */
  private mirror() {
    const sim = this.sim;
    const st = this.state;
    st.floor = sim.floor;
    st.phase = sim.phase;
    st.wave = sim.wave;
    st.waves = sim.plan.waves.length;
    st.exitOpen = sim.exitOpen;
    st.night = sim.night;
    st.bossId = sim.bossId ?? "";
    st.leaderId = this.shared ? "" : this.runLeader();
    st.descendIn = this.descendAt ? Math.max(1, Math.ceil((this.descendAt - Date.now()) / 1000)) : 0;
    const leaders = new Set<string>();
    if (this.shared) for (const g of this.standingGroups()) leaders.add(this.leaderOf(g));
    else if (st.leaderId) leaders.add(st.leaderId);

    for (const [id] of [...st.legends]) {
      if (id.startsWith("ap-") && !sim.escorts.has(id)) st.legends.delete(id);
    }
    for (const p of sim.players.values()) {
      const l = st.legends.get(p.id);
      if (!l) continue;
      l.x = p.x;
      l.z = p.z;
      l.y = p.y;
      l.rotY = p.rotY;
      l.gait = p.gait;
      l.air = p.air;
      l.hp = Math.ceil(p.hp);
      l.maxHp = p.maxHp;
      l.mana = Math.floor(p.mana);
      l.maxMana = p.maxMana;
      l.alive = p.alive;
      l.uncollected = p.uncollected;
      l.guarding = sim.time < p.guardUntil;
      l.warded = sim.time < p.wardUntil && p.wardLeft > 0;
      l.away = p.away;
      l.damage = p.damage;
      l.level = p.level;
      l.loot = p.loot.length;
      l.light = p.light;
      l.cloaked = sim.time < p.cloakUntil;
      l.buff = sim.time < p.buffUntil ? p.buffLook : "";
      l.weaponDrawn = sim.escorts.has(p.id) || weaponOutInCombat(sim.time, p.status.combatUntil, p.alive);
      l.fx = legendFx(sim.time, p);
      const duelUid = this.uidOfPlayer.get(p.id);
      l.duel = duelUid ? this.duels.foeBody(duelUid) : "";
      l.group = this.groupLabels.get(this.groupOfPlayer.get(p.id) ?? "") ?? "";
      l.leads = leaders.has(p.id);
    }

    sync(st.monsters, sim.monsters, DungeonMonster, (o, m) => {
      o.kind = m.kind;
      o.x = m.x;
      o.z = m.z;
      o.y = m.y;
      o.rotY = m.rotY;
      o.hp = Math.max(0, Math.ceil(m.hp));
      o.maxHp = m.maxHp;
      o.anim = m.anim;
      o.rooted = sim.time < m.rootedUntil;
      o.shielded = m.shielded;
      o.fx = monsterFx(sim.time, m);
    });
    sync(st.shots, sim.shots, DungeonShot, (o, s) => {
      o.kind = s.kind;
      o.hostile = s.from === "monster";
      o.x = s.x;
      o.z = s.z;
      o.vx = s.vx;
      o.vz = s.vz;
      o.radius = s.radius;
    });
    sync(st.marks, sim.marks, DungeonMark, (o, k) => {
      o.shape = k.shape;
      o.x = k.x;
      o.z = k.z;
      o.r = k.r;
      o.len = k.len;
      o.width = k.width;
      o.angle = k.angle;
      o.duration = k.duration;
      o.left = Math.max(0, k.left);
      o.heavy = k.heavy;
      o.arc = k.arc;
      o.inner = k.inner;
      o.hazard = k.hazard;
    });
    sync(st.traps, sim.traps, DungeonTrap, (o, tr) => {
      o.x = tr.x;
      o.z = tr.z;
      o.r = tr.r;
    });
    sync(st.chests, sim.chests, DungeonChest, (o, c) => {
      o.x = c.x;
      o.z = c.z;
      o.gold = c.gold;
      o.opened = c.opened;
    });
    sync(st.fields, sim.fields, DungeonField, (o, f) => {
      o.look = f.look;
      o.x = f.x;
      o.z = f.z;
      o.r = f.r;
      o.left = f.left;
      o.seconds = f.seconds;
    });
    sync(st.walls, sim.walls, DungeonWall, (o, w) => {
      o.x = w.x;
      o.z = w.z;
      o.angle = w.angle;
      o.len = w.len;
      o.thick = w.thick;
      o.left = w.left;
      o.look = w.look;
    });
    sync(st.turrets, sim.turrets, DungeonTurret, (o, u) => {
      o.x = u.x;
      o.z = u.z;
      o.rotY = u.rotY;
      o.left = u.left;
      o.look = u.look;
    });
  }

  /* ---------- Requests ---------- */

  private player(client: Client): { s: Session; p: SimPlayer } | null {
    const s = this.sessions.get(client.sessionId);
    const p = s && this.sim.players.get(s.playerId);
    return s && p && !s.done && s.ready ? { s, p } : null;
  }

  private handleMove(client: Client, m: MoveMessage) {
    const me = this.player(client);
    if (!me || !me.p.alive) return;
    const { s, p } = me;
    const now = Date.now();
    const verdict = checkMove(s.move, p, m, (x, z) => this.sim.walkable(x, z, SERVER_WALK_RADIUS), now);
    if (!verdict.ok) {
      p.y = 0;
      p.air = false;
      if (now - s.lastSnapAt > 500) {
        s.lastSnapAt = now;
        client.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
      }
      return;
    }
    const l = this.state.legends.get(p.id);
    if (l) {
      // Walking or jumping ends an emote; crouching comes with the move.
      if (Math.hypot(m.x - p.x, m.z - p.z) > 0.04 || verdict.gait > 0 || verdict.air) l.emote = "";
      l.crouch = Boolean(m.crouch) && !verdict.air;
    }
    p.x = m.x;
    p.z = m.z;
    p.y = verdict.y;
    p.rotY = m.rotY;
    p.gait = verdict.gait;
    p.air = verdict.air;
  }

  /** Emotes in the dungeon: a quick one any time; sitting or lying down only once the floor is clear. */
  private handleEmote(client: Client, m: EmoteRequest): EmoteResponse {
    const me = this.player(client);
    if (!me || !me.p.alive) return { ok: false, error: "Not now." };
    const id = m?.emote;
    if (!isEmoteId(id)) return { ok: false, error: "Unknown emote." };
    const now = Date.now();
    if (now - me.s.lastEmoteAt < EMOTE_COOLDOWN_MS) return { ok: false, error: "One at a time." };
    if (me.p.air) return { ok: false, error: "Not in mid-air." };
    const def = EMOTES[id];
    if (def.kind === "hold" && this.sim.phase === "fight") return { ok: false, error: "Not in the middle of a fight." };
    const l = this.state.legends.get(me.p.id);
    if (!l) return { ok: false, error: "Not now." };
    me.s.lastEmoteAt = now;
    l.emote = id;
    l.emoteSeq = (l.emoteSeq + 1) % 65536;
    l.crouch = false;
    if (def.kind === "once") {
      const seq = l.emoteSeq;
      this.clock.setTimeout(() => {
        if (l.emoteSeq === seq && l.emote === id) l.emote = "";
      }, def.seconds * 1000);
    }
    return { ok: true };
  }

  /** Saved positions: what the capital should know about this Legend's time in Terra. */
  private markWhereabouts(uid: string, change: { zone?: "terra"; leftBy: LeftBy }) {
    void getServices()
      .store.saveWhereabouts(uid, { ...change, updatedAt: Date.now() })
      .catch((e: unknown) => console.error("saving whereabouts failed", e));
  }

  private async handlePotion(client: Client, m: PotionRequest): Promise<PotionResponse> {
    const me = this.player(client);
    if (!me || !me.p.alive) return { ok: false, error: "Can't drink now." };
    const { s } = me;
    const item = typeof m?.itemId === "string" ? ITEMS[m.itemId] : undefined;
    if (item?.kind !== "potion") return { ok: false, error: "That isn't a potion." };
    if (Date.now() < s.potionReadyAt) return { ok: false, error: "Wait a moment between potions." };
    if (s.busy) return { ok: false, error: "Still drinking." };
    s.busy = true;
    try {
      const out = await getServices().store.mutate(s.uid, null, (p) => consumePotion(p, item.id));
      if (!out.ok) return { ok: false, error: out.error };
      s.potionReadyAt = Date.now() + PLAYER_COMBAT.potionCooldown * 1000;
      this.sim.heal(s.playerId, item.restores.hp ?? 0, item.restores.mana ?? 0);
      this.sendTo(s.playerId, DUNGEON_MESSAGES.cooldown, { id: "potion", seconds: PLAYER_COMBAT.potionCooldown } satisfies CooldownMessage);
      return { ok: true, inventory: out.progress.inventory };
    } catch (e) {
      console.error("potion failed", e);
      return { ok: false, error: "The server couldn't save that. Try again." };
    } finally {
      s.busy = false;
    }
  }

  private actor(client: Client) {
    const s = this.sessions.get(client.sessionId);
    return s ? { uid: s.uid, name: s.name, token: s.token } : null;
  }

  /** Owner tool: moves this whole run to another floor (arriving on a checkpoint banks and saves it, as usual). */
  private adminJump(floor: number): AdminResponse {
    if (!Number.isInteger(floor) || floor < 1 || floor > BUILT_FLOORS)
      return { ok: false, error: `Pick a floor from 1 to ${BUILT_FLOORS}.` };
    this.moveRunTo(floor);
    return { ok: true, note: `The run is now on floor ${floor}.` };
  }

  /** Everyone in the run arrives at a floor's entrance (the way down, or an owner's jump). */
  private moveRunTo(floor: number) {
    this.descentReady.clear();
    this.descendAt = 0;
    this.sim.startFloor(floor);
    // A new floor: everyone on their feet.
    this.state.legends.forEach((l) => {
      l.emote = "";
      l.crouch = false;
    });
    for (const [sessionId, s] of this.sessions) {
      const p = this.sim.players.get(s.playerId);
      resetMoveTracker(s.move);
      if (p) this.clients.getById(sessionId)?.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
    }
    this.mirror();
  }

  /* ---------- Revival Charm (economy.ts REVIVAL_CHARM) ---------- */

  /** Still deciding whether to use a Revival Charm: fallen, offered one, and the offer hasn't run out. */
  private deciding(s: Session): boolean {
    const p = this.sim.players.get(s.playerId);
    if (!p || p.alive || !p.fallen || p.revived) return false;
    if (s.reviving) return true;
    if (s.declined || !this.clients.getById(this.sessionIdOf(s))) return false;
    return this.sim.time - p.fallen.at < REVIVAL_CHARM.decideSeconds;
  }

  private sessionIdOf(s: Session): string {
    for (const [id, x] of this.sessions) if (x === s) return id;
    return "";
  }

  /** A Legend fell: offer the Revival Charm (once per run) with what it costs and what it saves. */
  private offerRevival(p: SimPlayer) {
    const s = [...this.sessions.values()].find((x) => x.playerId === p.id);
    if (!s || p.revived || !p.fallen || this.sim.phase === "sealed") {
      if (s) s.declined = true;
      return;
    }
    s.declined = false;
    this.sendTo(p.id, DUNGEON_MESSAGES.revivalOffer, {
      cost: revivalCost(this.sim.floor),
      uncollected: p.fallen.uncollected,
      items: p.fallen.loot.length,
      seconds: REVIVAL_CHARM.decideSeconds,
      banked: s.welcome.progress.nexium,
    } satisfies RevivalOffer);
  }

  /** Pays for the Revival Charm from the bank, then gets the Legend up where they fell with their rewards. */
  private async handleRevive(client: Client): Promise<ReviveResponse> {
    const s = this.sessions.get(client.sessionId);
    const p = s && this.sim.players.get(s.playerId);
    if (!s || !p || !s.ready || s.done || s.sentHome) return { ok: false, error: "Not now." };
    if (p.alive) return { ok: false, error: "You're still standing." };
    if (p.revived) return { ok: false, error: "You've used your Revival Charm on this run." };
    if (!p.fallen || !this.deciding(s)) return { ok: false, error: "Too late: your rewards are gone." };
    if (s.busy || s.reviving) return { ok: false, error: "Still working on your last request." };
    const floor = this.sim.floor;
    const cost = revivalCost(floor);
    s.busy = true;
    s.reviving = true;
    try {
      const out = await getServices().store.mutate(s.uid, `revive-${this.runId}-${s.playerId}`, (current) => reviveRule(current, cost, `${this.runId}:${floor}`));
      if (!out.ok) return { ok: false, error: out.error };
      if (out.duplicate) return { ok: false, error: "You've used your Revival Charm on this run." };
      if (!this.sim.revive(p.id, REVIVAL_CHARM.restore, REVIVAL_CHARM.invulnerableSeconds)) {
        // Can't happen while `reviving` holds the send-home, but never keep Nexium for nothing.
        await getServices().store.mutate(s.uid, `revive-refund-${this.runId}-${s.playerId}`, (current) => refundRevive(current, cost, `${this.runId}:${floor}`));
        return { ok: false, error: "Couldn't get you up. Your Nexium was returned." };
      }
      this.syncProgress(s, out.progress);
      this.mirror();
      return { ok: true, progress: out.progress };
    } catch (e) {
      console.error("revive failed", e);
      return { ok: false, error: "The server couldn't do that. Try again." };
    } finally {
      s.busy = false;
      s.reviving = false;
    }
  }

  private handleDescend(client: Client): DescendResponse {
    const me = this.player(client);
    if (!me || !me.p.alive) return { ok: false, error: "Can't go down now." };
    if (this.sim.phase === "sealed") return { ok: false, error: "The door is sealed." };
    if (!this.sim.canDescend()) return { ok: false, error: "Clear the floor first." };
    if (this.sim.floor >= BUILT_FLOORS) return { ok: false, error: "The way down isn't open yet." };
    if (!atExit(this.sim.arena, me.p.x, me.p.z)) return { ok: false, error: "Walk to the open doorway." };
    if (this.shared) return this.readyToDescend(me.s);
    if (this.party && this.runLeader() !== me.s.playerId) return { ok: false, error: "Your party leader leads the way down." };
    const deciding = [...this.sessions.values()].find((s) => !s.sentHome && this.deciding(s));
    if (deciding) return { ok: false, error: `Wait a moment: ${deciding.name} is deciding whether to get back up.` };
    this.descendNow();
    return { ok: true };
  }

  /** Down the stairs: everyone standing goes; fallen Legends go home. */
  private descendNow() {
    // Fallen members don't come along: they go home now if they haven't already.
    for (const [sessionId, s] of this.sessions) {
      if (!this.sim.players.get(s.playerId)?.alive && !s.sentHome) {
        s.sentHome = true;
        this.sim.forfeitFallen(s.playerId);
        this.markWhereabouts(s.uid, { leftBy: "fell" });
        this.clients.getById(sessionId)?.send(DUNGEON_MESSAGES.sentHome, { reason: "fell" } satisfies SentHomeMessage);
      }
    }
    this.moveRunTo(this.sim.floor + 1);
  }

  private async handleLeave(client: Client): Promise<LeaveResponse> {
    const me = this.player(client);
    if (!me) return { ok: false, error: "Not in Terra." };
    const { s, p } = me;
    if (p.alive && !this.sim.canLeave()) return { ok: false, error: "You can't leave mid-fight. Clear the floor first." };
    if (s.busy) return { ok: false, error: "Still working on your last request." };
    s.busy = true;
    const amount = this.sim.takeUncollected(s.playerId);
    const loot = this.sim.takeLoot(s.playerId);
    try {
      const out = await getServices().store.mutate(s.uid, `run-${this.runId}-leave-${s.playerId}`, (cur) =>
        bankRun(cur, this.runId, amount, 0, loot),
      );
      if (!out.ok) {
        p.uncollected += amount;
        p.loot.push(...loot);
        return { ok: false, error: out.error };
      }
      s.done = true;
      p.away = true; // A banked player cannot keep fighting/earning while ignoring the return message.
      // Back through the Portal Gate (or, fallen, waking in the capital).
      this.markWhereabouts(s.uid, { leftBy: p.alive ? "gate" : "fell" });
      return { ok: true, banked: amount, progress: out.progress };
    } catch (e) {
      p.uncollected += amount;
      p.loot.push(...loot);
      console.error("bank failed", e);
      return { ok: false, error: "The server couldn't bank your Nexium. Try again." };
    } finally {
      s.busy = false;
    }
  }

  /** Arrived on a checkpoint floor: bank each standing Legend's run and save the floor for them. */
  private async checkpoint(floor: number) {
    for (const s of this.sessions.values()) {
      const p = this.sim.players.get(s.playerId);
      if (!p?.alive || s.done) continue;
      const amount = this.sim.takeUncollected(s.playerId);
      const loot = this.sim.takeLoot(s.playerId);
      try {
        const out = await getServices().store.mutate(s.uid, `run-${this.runId}-cp${floor}-${s.playerId}`, (cur) =>
          bankRun(cur, this.runId, amount, floor, loot),
        );
        if (!out.ok) throw new Error(out.error);
        this.sim.emit({ t: "banked", id: s.playerId, amount, checkpoint: floor });
        socialHub().update(s.uid, { checkpoint: out.progress.checkpointFloor });
        this.syncProgress(s, out.progress);
      } catch (e) {
        // Not saved: the Nexium and loot stay with the run (still at risk) rather than vanishing.
        p.uncollected += amount;
        p.loot.push(...loot);
        console.error("checkpoint bank failed", e);
      }
    }
  }

  /* ---------- Growth ---------- */

  private onProgress: ProgressListener = () => {};

  /** Saves each standing Legend's XP for the floor just cleared; a level-up refills them on the spot. */
  /**
   * Saves the elemental mastery a Legend earned (magic.ts): only spells that
   * hit monsters count. A tier reached is a moment on their screen.
   */
  private async flushMastery(playerId: string, uid: string) {
    const p = this.sim.players.get(playerId);
    if (!p) return;
    const points = p.masteryPending;
    if (!Object.values(points).some((n) => (n ?? 0) > 0)) return;
    p.masteryPending = {};
    const reached: Array<{ element: ElementId; tier: MasteryTier }> = [];
    try {
      const out = await getServices().store.mutate(uid, null, masteryRule(points, reached));
      if (!out.ok) throw new Error(out.error);
      const s = [...this.sessions.values()].find((x) => x.playerId === playerId);
      if (s) {
        s.welcome = { ...s.welcome, progress: out.progress };
        this.sendTo(playerId, GROWTH_MESSAGES.progress, { progress: out.progress, ...(reached.length ? { mastery: reached } : {}) } satisfies ProgressMessage);
      }
    } catch (e) {
      console.error("mastery save failed", e);
      // Keep it for the next try if they're still here.
      const still = this.sim.players.get(playerId);
      if (still) for (const [k, v] of Object.entries(points)) still.masteryPending[k as ElementId] = (still.masteryPending[k as ElementId] ?? 0) + (v ?? 0);
    }
  }

  private async saveFloorXp(awards: FloorXpAward[]) {
    for (const a of awards) {
      const s = [...this.sessions.values()].find((x) => x.playerId === a.player.id);
      if (!s) continue;
      try {
        let levelsGained = 0;
        // The guild's perk: more XP from dungeon runs (guilds.ts guildPerks).
        const earned = Math.round(a.xp * (1 + guilds().dungeonXpBonus(s.uid)));
        let xp = earned;
        const kinds = a.player.newKinds?.splice(0) ?? [];
        const uses = a.player.usesPending ?? {};
        a.player.usesPending = {};
        // The fight keeps the level it reached (saved uses now include these).
        if (a.player.skillUses) for (const [k, n] of Object.entries(uses)) a.player.skillUses[k] = (a.player.skillUses[k] ?? 0) + n;
        const out = await getServices().store.mutate(s.uid, null, (cur) => {
          const r = awardXp(cur, earned, a.floor);
          if (r.ok && kinds.length) recordBestiary(r.progress, kinds);
          if (r.ok) recordSkillUses(r.progress, uses);
          if (r.ok) {
            levelsGained = r.levelsGained ?? 0;
            xp = r.xp ?? earned;
          }
          return r;
        });
        if (!out.ok) throw new Error(out.error);
        guilds().contribute(s.uid, xp);
        this.syncProgress(s, out.progress, { xp, levelsGained });
      } catch (e) {
        console.error("floor XP save failed", e);
      }
    }
  }

  /**
   * Brings a Legend's fight in step with their saved progress (new level or
   * points): stats, max HP and mana; a level-up refills both and everyone sees
   * it. Tells their client.
   */
  private syncProgress(s: Session, progress: ProgressDoc, news: { xp?: number; levelsGained?: number } = {}) {
    const p = this.sim.players.get(s.playerId);
    s.welcome = { ...s.welcome, progress, inventory: progress.inventory };
    if (p) {
      const build = buildOf(progress);
      this.sim.setBuild(p.id, build, maxVitals(build.stats), progress.level);
      s.move.speedMult = p.fx.moveSpeed;
      if (news.levelsGained) this.sim.levelUp(p.id, progress.level);
      const l = this.state.legends.get(p.id);
      if (l) {
        l.gear = JSON.stringify(gearLookOf(progress));
        l.rank = progress.martialRank;
        l.path = pathTitle(s.classId, progress);
        l.auraSignal = auraSignal(progress);
        l.auraElement = l.auraSignal > 0 ? auraElement(progress, s.classId) : "";
      }
      this.sim.setPath(p.id, progress);
      this.sim.setHome(p.id, homeMods(progress, Date.now()));
    }
    if (news.levelsGained) socialHub().update(s.uid, { level: progress.level });
    this.sendTo(s.playerId, GROWTH_MESSAGES.progress, {
      progress,
      ...(news.xp ? { xp: news.xp } : {}),
      ...(news.levelsGained ? { levelsGained: news.levelsGained } : {}),
    } satisfies ProgressMessage);
  }

  private async handleAllocate(client: Client, m: AllocateRequest) {
    const s = this.sessions.get(client.sessionId);
    if (!s) return { ok: false, error: "Not in Terra." };
    if (typeof m?.requestId !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(m.requestId)) return { ok: false, error: "Bad request." };
    if (s.busy) return { ok: false, error: "Still working on your last request." };
    s.busy = true;
    try {
      const out = await getServices().store.mutate(s.uid, `alloc-${m.requestId}`, (p) => allocatePoints(p, s.classId, m.points));
      if (!out.ok) return { ok: false, error: out.error };
      this.syncProgress(s, out.progress);
      return { ok: true, progress: out.progress };
    } catch (e) {
      console.error("allocate failed", e);
      return { ok: false, error: "The server couldn't save that. Try again." };
    } finally {
      s.busy = false;
    }
  }

  /** Notes something for a Legend's daily missions (kills of one type are added up until the next save). */
  private missionEvent(playerId: string, e: MissionEvent) {
    const list = this.missionEvents.get(playerId) ?? [];
    const same =
      e.kind === "kill"
        ? list.find((x) => x.kind === "kill" && x.type === e.type)
        : e.kind === "chest"
          ? list.find((x) => x.kind === "chest")
          : undefined;
    if (same && "count" in same && "count" in e) same.count += e.count;
    else list.push(e);
    this.missionEvents.set(playerId, list);
  }

  /** Saves a Legend's mission events (in the background; the server sends them their missions). */
  private flushMissions(playerId: string) {
    const events = this.missionEvents.get(playerId);
    this.missionEvents.delete(playerId);
    const uid =
      [...this.sessions.values()].find((s) => s.playerId === playerId)?.uid ??
      this.away.get(playerId)?.uid ??
      this.uidOfPlayer.get(playerId);
    if (events?.length && uid) void trackMissions(uid, events);
  }

  private sendTo(playerId: string, type: string, message: unknown) {
    for (const [sessionId, s] of this.sessions) {
      if (s.playerId === playerId) this.clients.getById(sessionId)?.send(type, message);
    }
  }
}

function validStart(n: unknown): number | null {
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= BUILT_FLOORS ? n : null;
}

/** Keeps a schema map in step with a sim map: adds, updates and removes entries. */
export function sync<S, O extends object>(
  target: { get(k: string): O | undefined; set(k: string, v: O): unknown; delete(k: string): unknown; keys(): IterableIterator<string> },
  source: Map<string, S>,
  Ctor: new () => O,
  copy: (o: O, s: S) => void,
) {
  for (const key of [...target.keys()]) if (!source.has(key)) target.delete(key);
  for (const [key, s] of source) {
    let o = target.get(key);
    const fresh = !o;
    o ??= new Ctor();
    copy(o, s);
    if (fresh) target.set(key, o);
  }
}
