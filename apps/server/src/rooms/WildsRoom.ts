// The wilds beyond the capital: one room per copy of a zone (the Old Forest,
// the Open Plains), each with its own player cap (WILDS_PLAYER_CAP; another
// copy opens when one is full). Legends arrive through a gate with a ticket
// the last room gave them (world/travel.ts).
//
// - The fight is WildsSim (wilds/sim.ts): monsters in camps by level, Legends
//   against Legends (a Contested Zone, canon), the dragon when it lands.
// - It speaks Terra's combat protocol (DUNGEON_MESSAGES) and keeps Terra's
//   state shape, so the same client code draws and drives both.
// - XP is saved as it comes. Nexium and loot found here are carried: banked
//   when the Legend leaves through a gate, falls, or leaves the game. Canon
//   (Contested Zones): falling drops a random selection of carried items and
//   a portion of carried Nexium in a pouch others can pick up; banked and
//   equipped things are safe; the Legend wakes in the capital.
// - Karma and bounties (canon, economy/standing.ts) follow kills between Legends.
// - Combat logging: a Legend who disconnects within PVP_RULES.combatTag of
//   dealing or taking another Legend's damage stays, defenceless, for
//   PVP_RULES.logoutLinger seconds before vanishing (canon is silent).
// - Fire (wilds/fire.ts): the dragon lights it; it spreads, hurts, and dies in the rain.

import { CloseCode, Room, matchMaker, type AuthContext, type Client } from "@colyseus/core";
import { schema, t, type SchemaType } from "@colyseus/schema";
import {
  ADMIN_MESSAGES,
  DEATH_DROP,
  DRAGON_TUNING,
  mageChantMs,
  DUNGEON_MESSAGES,
  FIRE_TUNING,
  GROWTH_MESSAGES,
  ITEMS,
  KARMA,
  LANDING_AT,
  MONSTERS,
  MONSTER_FX,
  PLAYER_COMBAT,
  APPRENTICE_MESSAGES,
  WEAPON_RULES,
  weaponOutInCombat,
  apprenticeActive,
  houseDoor,
  PVP_BLOCK_TEXT,
  PVP_RULES,
  RECONNECT_SECONDS,
  SKY_MESSAGES,
  WILDS_MESSAGES,
  WILDS_PLAYER_CAP,
  WORLD_MESSAGES,
  ZONE_NAME,
  DODGE,
  EMOTES,
  EMOTE_COOLDOWN_MS,
  bountyNow,
  buildOf,
  dragonBreaths,
  gearLookOf,
  pathTitle,
  isDodgeKind,
  isEmoteId,
  isWildsZone,
  maxVitals,
  redemptionFee,
  standingOf,
  weatherNow,
  windAngle,
  arrivalFrom,
  type AdminDragonRequest,
  type AdminGrantRequest,
  type AdminResponse,
  type AllocateRequest,
  type AttackMessage,
  type BoardResponse,
  type ChatResponse,
  type ChatSendRequest,
  type CombatEvent,
  type ControlPrefs,
  type CooldownMessage,
  type DodgeMessage,
  type DragonFlight,
  type ElementId,
  type EmoteRequest,
  type EmoteResponse,
  type FellInWilds,
  type GateRequest,
  type GateResponse,
  type LeftBy,
  type LootDrop,
  type MasteryTier,
  type MissionEvent,
  type MoveMessage,
  type PanelMessage,
  type PeekRequest,
  type PeekResponse,
  type PotionRequest,
  type PotionResponse,
  type ProgressDoc,
  type ProgressMessage,
  type PvpBlock,
  type ReportRequest,
  type ReportResponse,
  type SkillBarRequest,
  type SkillMessage,
  type SkillResponse,
  type SnapMessage,
  type StandingMessage,
  type WildsJoinOptions,
  type WildsWelcome,
  type WildsZoneId,
  type WorldEvent,
  type WorldNow,
  HOUSE_MESSAGES,
  HOUSE_RAIDS,
  isIndoors,
  type MoveCopyRequest,
  type MoveCopyResponse,
  type DuelChallengeRequest,
  type DuelReplyRequest,
  type SocialResponse,
  homeMods,
  xpToNext,
} from "@eternal-nexus/shared";

import { HouseHost } from "../housing/host";
import { HousePlot, registerHouseHandlers, showPlot } from "../housing/rooms";
import { copies } from "../housing/registry";
import { HouseRaids } from "../wilds/raids";
import { grantDetails, grantNexium, registerAdminAccountHandlers, runAdmin } from "../admin/tools";
import { killApprenticeRule, awardApprenticeXpRule } from "../economy/apprentices";
import { trackMissions } from "../missions";
import { consumePotion, masteryRule, setSkillBar } from "../economy/rules";
import { allocatePoints, awardXp, grantLevels, recordBestiary, recordSkillUses } from "../economy/growth";

/** Share of a level's XP a first discovery pays (before canon's x1.2 exploration multiplier). */
const DISCOVERY_SHARE = 0.3;
import { bankWilds, bountyClaimedRule, judgeKill, karmaGainRule, killerRule, type KillVerdict } from "../economy/standing";
import { progressListeners, type ProgressListener } from "./live";
import { allowBurst, checkMove, newMoveTracker, resetMoveTracker, type MoveTracker } from "../movement";
import { loadControls, registerControlsHandlers } from "../prefs";
import { getServices, type LegendIdentity } from "../services";
import { sky, type SkyListener } from "../world/sky";
import { pickOne, socialHub } from "../social/hub";
import { RoomChat, registerSocialHandlers } from "../social/rooms";
import { guilds } from "../social/guilds";
import { monitorSessions } from "../security/sessions";
import { ABUSE_ERROR, allowSocial } from "../security/limits";
import { serial } from "../security/serial";
import { WildsSim } from "../wilds/sim";
import { FireField } from "../wilds/fire";
import { dragonTool, worldEvents, type WorldListener } from "../world/events";
import { Duels, registerDuelHandlers } from "../pvp/duels";
import { issueTicket, peekTicket, takeTicket, type TravelTicket } from "../world/travel";
import { DungeonField, DungeonMark, DungeonMonster, DungeonShot, DungeonTrap, DungeonTurret, DungeonWall, DungeonChest, sync } from "./TerraRoom";
import { legendFx, monsterFx, type SimPlayer } from "../dungeon/sim";

/* ---------- State seen by clients (Terra's shape, plus the wilds' own) ---------- */

export const WildsLegend = schema(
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
    /** Nexium carried (found here, not yet banked). */
    uncollected: t.uint32(),
    guarding: t.boolean(),
    warded: t.boolean(),
    /** Disconnected and out of reach (or, combat-logged, still here and defenceless: `away` false). */
    away: t.boolean(),
    damage: t.uint32(),
    level: t.uint16(),
    panel: t.uint8(),
    gear: t.string(),
    /** Pieces of loot carried. */
    loot: t.uint16(),
    emote: t.string(),
    emoteSeq: t.uint16(),
    crouch: t.boolean(),
    light: t.boolean(),
    cloaked: t.boolean(),
    /** Martial Arts rank (1–10) and path ("Knight · Guardian", or ""), for name tags. */
    rank: t.uint8(),
    path: t.string(),
    /** A buff's look while it lasts (combat.ts "buff"), or "". */
    buff: t.string(),
    /** Conditions other Legends' spells left (MONSTER_FX bits). */
    fx: t.uint16(),
    /** In a duel: the other duellist's key in legends (everyone sees the bubble around the two), or "". */
    duel: t.string(),
    /** The wilds: a bounty on them (Nexium now; 0 none), and how NPCs see them. */
    bounty: t.uint32(),
    standing: t.string(),
    /** Spawn protection, and new-player protection (below PVP_RULES.minLevel). */
    shielded: t.boolean(),
    newcomer: t.boolean(),
    /** Disconnected mid-fight: still here, defenceless, for a few seconds. */
    defenceless: t.boolean(),
    isApprentice: t.boolean(),
    ownerName: t.string(),
    /** Server-authored short social line, visible above apprentices. */
    socialLine: t.string(),
    socialUntil: t.float64(),
    armedUntil: t.float64(),
    weaponDrawn: t.boolean(),
    /** The house they're in (its plot id), or "" out in the zone: clients draw only who shares their place. */
    inside: t.string(),
    /** On furniture in a house: "sit", "lie", "sleep" or "floor" (housing/decor.ts PoseKind), or "". `y` is the seat's height. */
    pose: t.string(),
  },
  "WildsLegend",
);
export type WildsLegend = SchemaType<typeof WildsLegend>;

/** A wild monster: Terra's, plus its level. */
export const WildsMonster = schema(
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
    shielded: t.boolean(),
    fx: t.uint16(),
    level: t.uint8(),
  },
  "WildsMonster",
);
export type WildsMonster = SchemaType<typeof WildsMonster>;

/** A pouch dropped by a fallen Legend: anyone can pick it up. */
export const WildsPouch = schema({ x: t.float32(), z: t.float32(), nexium: t.uint32(), items: t.uint8(), left: t.float32() }, "WildsPouch");
export type WildsPouch = SchemaType<typeof WildsPouch>;

/** A cell of the fire grid that isn't untouched: how hot (0–255) and how scorched (0–255). */
export const WildsFire = schema({ heat: t.uint8(), scorch: t.uint8() }, "WildsFire");
export type WildsFire = SchemaType<typeof WildsFire>;

export const WildsState = schema(
  {
    zone: t.string(),
    // Terra's fields, so the shared combat client reads this state as it reads a floor.
    floor: t.uint8(),
    phase: t.string(),
    wave: t.uint8(),
    waves: t.uint8(),
    exitOpen: t.boolean(),
    night: t.boolean(),
    /** The landed dragon (its key in `monsters`), so the boss bar shows it. */
    bossId: t.string(),
    leaderId: t.string(),
    gathering: t.uint8(),
    legends: t.map(WildsLegend),
    monsters: t.map(WildsMonster),
    shots: t.map(DungeonShot),
    marks: t.map(DungeonMark),
    traps: t.map(DungeonTrap),
    chests: t.map(DungeonChest),
    fields: t.map(DungeonField),
    walls: t.map(DungeonWall),
    turrets: t.map(DungeonTurret),
    pouches: t.map(WildsPouch),
    /** Fire cells by grid index. */
    fire: t.map(WildsFire),
    /** Houses loaded on this copy's plots (free plots aren't here). */
    plots: t.map(HousePlot),
  },
  "WildsState",
);
export type WildsState = SchemaType<typeof WildsState>;

// Unused here but part of the shape the client reads.
void DungeonMonster;

/* ---------- Bookkeeping ---------- */

interface AuthData {
  uid: string;
  token: string;
  legend: LegendIdentity;
  progress: ProgressDoc;
  admin: boolean;
  controls: ControlPrefs | null;
  ticket: string;
}

interface Session {
  uid: string;
  token: string;
  name: string;
  classId: LegendIdentity["classId"];
  playerId: string;
  move: MoveTracker;
  lastSnapAt: number;
  potionReadyAt: number;
  busy: boolean;
  ready: boolean;
  lastEmoteAt: number;
  welcome: WildsWelcome;
  /** Leaving through a gate (banked already) or fallen (banked already): nothing more to bank. */
  gone: boolean;
  /** Until when (ms) they're in a fight with another Legend (combat logging). */
  pvpUntil: number;
  /** XP and karma waiting to be saved. */
  xpPending: number;
  karmaPending: number;
  lastBlockedAt: number;
}

interface Pouch {
  id: string;
  x: number;
  z: number;
  nexium: number;
  items: LootDrop[];
  expires: number;
}

const TICK_HZ = 30;
const SERVER_WALK_RADIUS = PLAYER_COMBAT.radius - 0.15;
const CHAT_ON_ARRIVAL = 20;
/** XP, karma and missions are saved this often (ms). */
const FLUSH_MS = 8000;
/** A fallen Legend's body stays this long before they wake in the capital (ms). */
const FALL_MS = 3500;

/** Which wilds room each Legend is in (a second tab replaces the first). */
const activeWilds = new Map<string, WildsRoom>();
const joining = new Map<string, Promise<unknown>>();
/** Recent kills between Legends (killer > victim → when), for "the same victim again". */
const recentKills = new Map<string, number>();

export class WildsRoom extends Room<{ state: WildsState }> {
  override maxMessagesPerSecond = 60;
  override state = new WildsState();
  zone!: WildsZoneId;
  sim!: WildsSim;
  fire!: FireField;
  private sessions = new Map<string, Session>();
  private disintegrationChants = new Map<string, {
    session: string; skillId: "disintegration"; since: number; duration: number;
    x: number; z: number; aim: number; dist?: number; assist: boolean; released: boolean;
  }>();

  private reconnecting = new Map<string, ReturnType<Room["allowReconnection"]>>();
  /** Combat-logged bodies still in the world (playerId → when they vanish, ms). */
  private lingering = new Map<string, { uid: string; name: string; until: number }>();
  private pouches = new Map<string, Pouch>();
  private chat = new RoomChat(this);
  private pendingFx: CombatEvent[] = [];
  private seq = 0;
  private missionEvents = new Map<string, MissionEvent[]>();
  /** Who struck whom first (attacker > victim → ms), for provoked kills. */
  private aggression = new Map<string, number>();
  private fireAcc = 0;
  private lastFlushAt = Date.now();
  private flights = new Set<string>();
  private onProgress!: ProgressListener;
  /** Player houses on this copy's plots, and the monsters that raid them. */
  houses!: HouseHost;
  raids!: HouseRaids;
  private raidAcc = 0;
  private socialAcc = 0;
  private apprenticeSocialCooldown = new Map<string, number>();
  /** Duels in this copy (wilds/duels.ts). */
  duels!: Duels;

  override onCreate(options: { zone?: unknown }) {
    if (!isWildsZone(options?.zone)) throw new Error("Unknown zone.");
    this.zone = options.zone;
    this.maxClients = WILDS_PLAYER_CAP[this.zone];
    void this.setMetadata({ zone: this.zone });
    monitorSessions(this, (client) => this.sessions.get(client.sessionId));
    this.state.zone = this.zone;
    this.state.phase = "fight";
    this.sim = new WildsSim(
      this.zone,
      {
        isNight: () => sky().isNight(),
        skillDrops: true,
        onCooldown: (playerId, id, seconds) => this.sendTo(playerId, DUNGEON_MESSAGES.cooldown, { id, seconds } satisfies CooldownMessage),
        // A dash moved them: their client goes there too, and the movement check starts afresh.
        onMoved: (p) => {
          for (const [sessionId, x] of this.sessions) {
            if (x.playerId !== p.id) continue;
            resetMoveTracker(x.move);
            this.clients.getById(sessionId)?.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
          }
        },
        onFell: (p) => { if (this.sim.apprentices.has(p.id)) void this.apprenticeFell(p); else this.fell(p); },
        onScorch: (x, z, r) => this.fire.ignite(x, z, r),
        allies: (a, b) => this.allies(a, b),
        sameParty: (a, b) => this.sameParty(a, b),
        onApprenticeXp: (uid, hireId, xp, killId) => {
          void getServices().store.mutate(uid, `ap-xp-wild-${this.roomId}-${killId}`, awardApprenticeXpRule(hireId, xp))
            .catch(e => console.error("[apprentice] XP persistence failed", e));
        },
        onXp: (p, xp) => {
          const s = this.sessionOf(p.id);
          if (s) s.xpPending += xp;
        },
        onWildKill: (kind, level, credited) => {
          const type = MONSTERS[kind]?.canonType;
          for (const p of credited) {
            const s = this.sessionOf(p.id);
            if (s) s.karmaPending += KARMA.monsterKill;
            if (type) {
              this.missionEvent(p.id, { kind: "kill", type, count: 1 });
              this.missionEvent(p.id, { kind: "wildKill", type, level });
            }
          }
        },
        onPvpHit: (a, v) => { this.sim.markAggressor(v.id, a.id); this.pvpHit(a, v); },
        onPvpKill: (a, v) => void this.pvpKill(a, v),
        onPvpBlocked: (a, _v, why) => this.pvpBlocked(a, why),
        onDragonSlain: (killer, present) => this.dragonSlain(killer, present),
        // Duels first, then the party's friendly sparring (pvp/duels.ts, social/hub.ts).
        pvp: (a, b) => {
          const ua = this.uidOfBody(a.id);
          const ub = this.uidOfBody(b.id);
          if (!ua || !ub) return null;
          return this.duels.between(ua, ub) ?? (socialHub().sparring(ua, ub) ? "spar" : null);
        },
        onPushed: (p, distance) => {
          const s = this.sessionOf(p.id);
          if (s) allowBurst(s.move, distance, 900);
        },
        onWindFire: (x, z, r) => {
          if (this.fire.fan(x, z, r) > 0) this.sim.emit({ t: "react", kind: "spread", x, z, el: "wind" });
        },
        spare: (p, attacker) => {
          const uv = this.uidOfBody(p.id);
          const ua = this.uidOfBody(attacker.id);
          return Boolean(uv && ua && this.duels.spare(uv, ua));
        },
        onHouseHit: (plotId) => this.houses.damage(plotId, HOUSE_RAIDS.damagePerHit),
        apprenticeAnchor: (owner) => {
          const s = this.sessionOf(owner.id);
          const h = s && this.houses.houses().find((x) => x.ownerUid === s.uid);
          if (!h || !isIndoors(owner.x, owner.z)) return null;
          const door = houseDoor(h.plot, h.type);
          return { x: door.x + 1.5, z: door.z + 1.5 };
        },
      },
      Math.floor(Math.random() * 2 ** 31),
    );
    this.fire = new FireField(this.sim.layout);
    this.duels = new Duels({
      body: (uid) => {
        for (const x of this.sessions.values()) {
          if (x.uid !== uid || x.gone) continue;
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
    this.houses = new HouseHost(
      {
        zone: this.zone,
        roomId: this.roomId,
        body: (sid) => {
          const s = this.sessions.get(sid);
          const p = s && !s.gone ? this.sim.players.get(s.playerId) : undefined;
          return p && p.alive ? { x: p.x, z: p.z, rotY: p.rotY } : null;
        },
        place: (sid, spot) => this.place(sid, spot),
        setInside: (sid, plotId) => {
          const s = this.sessions.get(sid);
          const l = s && this.state.legends.get(s.playerId);
          if (l) l.inside = plotId;
        },
        showPlot: (plot, view) => showPlot(this.state.plots, plot, view),
        send: (sid, type, message) => this.clients.getById(sid)?.send(type, message),
        progressChanged: (sid, progress) => {
          const s = this.sessions.get(sid);
          if (s) this.syncProgress(s, progress);
        },
        legends: () => this.sessions.size,
        capacity: () => this.maxClients,
        pose: (sid, pose) => this.setPose(sid, pose),
        key: (sid) => this.sessions.get(sid)?.playerId ?? "",
        restore: (sid) => {
          const s = this.sessions.get(sid);
          const p = s && this.sim.players.get(s.playerId);
          if (!p || !p.alive) return;
          p.hp = p.maxHp;
          p.mana = p.maxMana;
        },
        fighter: (sid) => {
          const s = this.sessions.get(sid);
          const p = s && this.sim.players.get(s.playerId);
          if (!s || !p) return null;
          return { classId: s.classId, stats: p.stats, power: p.power, damage: p.mods.damage, crit: p.mods.crit, critDamage: p.mods.critDamage, skills: [...p.skills] };
        },
        refreshLook: async (sid) => {
          const s = this.sessions.get(sid);
          const legend = s ? await getServices().store.loadLegend(s.uid) : null;
          const l = s && this.state.legends.get(s.playerId);
          if (legend && l) l.appearance = JSON.stringify(legend.appearance);
        },
      },
      this.sim.layout.plots,
    );
    this.sim.houses = this.houses;
    this.raids = new HouseRaids(this.sim, this.houses);
    registerHouseHandlers(
      this,
      () => this.houses,
      (client) => !!this.player(client),
    );
    this.onMessage(HOUSE_MESSAGES.moveCopy, (client, m: MoveCopyRequest) => this.moveCopy(client, m));

    this.onMessage(DUNGEON_MESSAGES.hello, (client) => {
      const s = this.sessions.get(client.sessionId);
      if (!s) return null;
      s.ready = true;
      client.send(SKY_MESSAGES.state, sky().state("aetheria"));
      client.send(WORLD_MESSAGES.now, { serverTime: Date.now(), events: worldEvents().current() } satisfies WorldNow);
      const p = this.sim.players.get(s.playerId);
      if (p) client.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
      return s.welcome;
    });
    this.onMessage(DUNGEON_MESSAGES.move, (client, m: MoveMessage) => this.handleMove(client, m));
    // No fighting inside a house.
    this.onMessage(DUNGEON_MESSAGES.attack, (client, m: AttackMessage) => {
      const me = this.player(client);
      if (me && typeof m?.aim === "number" && !isIndoors(me.p.x, me.p.z)) this.sim.attack(me.p.id, m.aim, m.assist === true);
    });
    this.onMessage(DUNGEON_MESSAGES.skill, (client, m: SkillMessage): SkillResponse => {
      const me = this.player(client);
      if (!me || typeof m?.skillId !== "string" || !Number.isFinite(m.aim)) return { ok: false, error: "Bad request." };
      if (isIndoors(me.p.x, me.p.z)) return { ok: false, error: "Cannot fight inside a house." };
      const id = client.sessionId;
      const dist = typeof m.dist === "number" && Number.isFinite(m.dist) ? m.dist : undefined;
      if (m.phase === "begin") {
        if (m.skillId !== "disintegration" || me.s.classId !== "mage" || !me.p.skills.has(m.skillId))
          return { ok: false, error: "Only Disintegration requires a chant." };
        if (this.disintegrationChants.has(id)) return { ok: false, error: "Already chanting." };
        if ((me.p.readyAt.get(m.skillId) ?? -Infinity) > this.sim.time) return { ok: false, error: "Spell still cooling down." };
        const duration = mageChantMs(m.skillId, me.p.stats.intelligence);
        this.disintegrationChants.set(id, {
          session: me.s.playerId, skillId: "disintegration", since: Date.now(), duration,
          x: me.p.x, z: me.p.z, aim: m.aim, ...(dist === undefined ? {} : { dist }), assist: m.assist === true, released: false,
        });
        return { ok: true, chantMs: duration };
      }
      if (m.phase === "release") {
        const ritual = this.disintegrationChants.get(id);
        if (!ritual || ritual.skillId !== m.skillId || ritual.released)
          return { ok: false, error: "Begin the Disintegration chant first." };
        ritual.released = true;
        const remaining = Math.max(0, ritual.duration - (Date.now() - ritual.since));
        const finish = () => {
          if (this.disintegrationChants.get(id) !== ritual) return;
          this.disintegrationChants.delete(id);
          const current = this.sessions.get(id);
          const body = current && this.sim.players.get(current.playerId);
          if (!current || current.gone || current.playerId !== ritual.session || !body?.alive) return;
          if (isIndoors(body.x, body.z) || Math.hypot(body.x - ritual.x, body.z - ritual.z) > 0.85) return;
          this.sim.skill(body.id, ritual.skillId, ritual.aim, ritual.dist, ritual.assist, 1, current.welcome.progress.disintegrationTier ?? 1);
        };
        if (remaining) this.clock.setTimeout(finish, remaining);
        else finish();
        return { ok: true };
      }
      if (m.phase || this.disintegrationChants.has(id)) return { ok: false, error: "Finish the chant first." };
      if (m.skillId === "disintegration") return { ok: false, error: "Disintegration requires chanting." };
      const error = this.sim.skill(me.p.id, m.skillId, m.aim, dist, m.assist === true);
      return error ? { ok: false, error } : { ok: true };
    });
    this.onMessage(DUNGEON_MESSAGES.potion, (client, m: PotionRequest) => this.handlePotion(client, m));
    this.onMessage(DUNGEON_MESSAGES.dodge, (client, m: DodgeMessage) => {
      const me = this.player(client);
      if (!me || !isDodgeKind(m?.kind) || !Number.isFinite(m?.dir) || isIndoors(me.p.x, me.p.z)) return;
      if (!this.sim.dodge(me.p.id, m.kind)) return;
      allowBurst(me.s.move, DODGE.distance, DODGE.seconds * 1000 + 600);
      const l = this.state.legends.get(me.p.id);
      if (l) {
        l.emote = "";
        l.crouch = false;
      }
    });
    this.onMessage(DUNGEON_MESSAGES.emote, (client, m: EmoteRequest) => this.handleEmote(client, m));
    this.onMessage(DUNGEON_MESSAGES.chat, (client, m: ChatSendRequest): ChatResponse => this.chat.say(client, m?.text));
    this.onMessage(DUNGEON_MESSAGES.report, (client, m: ReportRequest): Promise<ReportResponse> => this.chat.report(client, m?.messageId, m?.reason));
    registerSocialHandlers(this, (client) => this.sessions.get(client.sessionId)?.uid);
    registerControlsHandlers(this, (client) => this.sessions.get(client.sessionId)?.uid);
    this.onMessage(GROWTH_MESSAGES.allocate, (client, m: AllocateRequest) => this.handleAllocate(client, m));
    this.onMessage(GROWTH_MESSAGES.panel, (client, m: PanelMessage) => {
      const s = this.sessions.get(client.sessionId);
      const l = s && this.state.legends.get(s.playerId);
      if (l) l.panel = m?.state === 1 || m?.state === 2 ? m.state : 0;
    });
    this.onMessage(GROWTH_MESSAGES.peek, (client, m: PeekRequest): PeekResponse => {
      const other = typeof m?.id === "string" ? this.sim.players.get(m.id) : undefined;
      const l = typeof m?.id === "string" ? this.state.legends.get(m.id) : undefined;
      if (!other || !l || !this.sessions.has(client.sessionId)) return { ok: false, error: "They're not here." };
      if (l.panel !== 2) return { ok: false, error: `${other.name} keeps their stats to themselves.` };
      return { ok: true, name: other.name, classId: other.classId, level: other.level, stats: other.stats, power: other.power };
    });
    this.onMessage(GROWTH_MESSAGES.skillBar, async (client, m: SkillBarRequest) => {
      const s = this.sessions.get(client.sessionId);
      if (!s) return { ok: false, error: "Not here." };
      if (typeof m?.requestId !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(m.requestId)) return { ok: false, error: "Bad request." };
      const out = await getServices().store.mutate(s.uid, null, (cur) => setSkillBar(cur, s.classId, m.bar));
      if (out.ok) s.welcome = { ...s.welcome, progress: out.progress };
      return out.ok ? { ok: true, progress: out.progress } : { ok: false, error: out.error };
    });
    this.onMessage(WILDS_MESSAGES.gate, (client, m: GateRequest) => this.useGate(client, m));
    this.onMessage(WILDS_MESSAGES.board, (client): BoardResponse => {
      const s = this.sessions.get(client.sessionId);
      if (!s) return { ok: false, error: "Not here." };
      const amount = bountyNow(s.welcome.progress.bounty, Date.now());
      return { ok: true, bounties: socialHub().board(Date.now()), mine: amount > 0 ? { amount, fee: redemptionFee(amount) } : null };
    });

    // Duels (pvp/duels.ts): challenge by name or the start of one, answer, yield.
    registerDuelHandlers(
      this,
      this.duels,
      (client) => this.sessions.get(client.sessionId)?.uid ?? null,
      (uid) => [...this.sessions.values()].some((x) => x.uid === uid),
    );

    // Daily-mission XP can level a Legend while they're here.
    this.onProgress = (uid, progress) => {
      for (const s of this.sessions.values()) if (s.uid === uid) this.syncProgress(s, progress);
      this.houses.progressSeen(uid, progress);
    };
    progressListeners.add(this.onProgress);

    // Owner tools.
    this.onMessage(ADMIN_MESSAGES.grant, (client, m: AdminGrantRequest) => {
      const actor = this.actor(client);
      return runAdmin(actor, "grant", grantDetails(m), this.where(), () => grantNexium(actor!, m));
    });
    this.onMessage(ADMIN_MESSAGES.refill, (client) =>
      runAdmin(this.actor(client), "refill", { zone: this.zone }, this.where(), (): AdminResponse => {
        const me = this.player(client);
        if (!me || !me.p.alive) return { ok: false, error: "Not standing in the wilds." };
        this.sim.heal(me.p.id, me.p.maxHp, me.p.maxMana);
        return { ok: true, note: "HP and mana refilled." };
      }),
    );
    this.onMessage(ADMIN_MESSAGES.dragon, (client, m: AdminDragonRequest) =>
      runAdmin(this.actor(client), "dragon", { kind: String(m?.kind) }, this.where(), (): AdminResponse => dragonTool(m)),
    );
    this.onMessage(ADMIN_MESSAGES.raid, (client) =>
      runAdmin(this.actor(client), "raid", { zone: this.zone }, this.where(), (): AdminResponse => {
        const s = this.sessions.get(client.sessionId);
        const mine = s && this.houses.houses().find((h) => h.ownerUid === s.uid);
        if (!mine) return { ok: false, error: "Load your house in this zone first." };
        return this.raids.start(mine.plot.id) ? { ok: true, note: `Monsters are on their way to your house on plot ${mine.plot.id}.` } : { ok: false, error: "A raid is already on." };
      }),
    );
    registerAdminAccountHandlers(
      this,
      (client) => this.actor(client),
      () => this.where(),
    );

    sky().start();
    sky().listeners.add(this.onSky);
    worldEvents().start();
    worldEvents().listeners.add(this.onWorld);
    worldEvents().announcers.add(this.onAnnounce);
    // A flight already in the sky when this copy opened.
    for (const e of worldEvents().current()) this.onWorld(e);

    this.setSimulationInterval((ms) => this.step(Math.min(ms, 100) / 1000), 1000 / TICK_HZ);
  }

  private where() {
    return `${this.zone}:${this.roomId}`;
  }

  override async onAuth(_client: Client, options: WildsJoinOptions, context: AuthContext): Promise<AuthData> {
    if (!context.token) throw new Error("Missing auth token");
    const { verifyToken, store } = getServices();
    const { uid, adult, admin } = await verifyToken(context.token);
    if (!adult) throw new Error("Confirm your age first");
    // Only through a gate: a ticket for this zone, made out to this Legend.
    const ticket = peekTicket(options?.ticket, uid, this.zone);
    if (!ticket || (ticket.copy && ticket.copy !== this.roomId)) throw new Error("Enter the wilds through a gate.");
    const legend = await store.loadLegend(uid);
    if (!legend) throw new Error("No Legend for this account yet");
    const granted = await store.mutate(uid, "level-grant", grantLevels);
    if (!granted.ok) throw new Error("This account has been closed.");
    await socialHub().prepare(uid, admin);
    const controls = await loadControls(uid);
    return { uid, token: context.token, legend, progress: granted.progress, admin, controls, ticket: options.ticket };
  }

  override async onJoin(client: Client, _options: unknown, auth: AuthData) {
    return serial(joining, auth.uid, () => this.joinLegend(client, auth));
  }

  private async joinLegend(client: Client, auth: AuthData) {
    const ticket: TravelTicket | null = takeTicket(auth.ticket, auth.uid, this.zone);
    if (!ticket || (ticket.copy && ticket.copy !== this.roomId)) throw new Error("Enter the wilds through a gate.");
    // One body per Legend in the wilds: another tab's goes.
    const other = activeWilds.get(auth.uid);
    if (other && other !== this) other.removeLegend(auth.uid, "You entered the wilds from another tab.");
    for (const [sessionId, s] of this.sessions) {
      if (s.uid !== auth.uid) continue;
      this.clients.getById(sessionId)?.leave(CloseCode.CONSENTED, "Signed in from another tab");
      this.reconnecting.get(sessionId)?.reject(new Error("Rejoined"));
    }
    activeWilds.set(auth.uid, this);

    const progress = auth.progress;
    const build = buildOf(progress);
    const vitals = maxVitals(build.stats);
    const playerId = `W-${++this.seq}-${client.sessionId}`;
    const p = this.sim.addPlayer({
      id: playerId,
      name: auth.legend.name,
      classId: auth.legend.classId,
      appearance: auth.legend.appearance,
      stats: build.stats,
      power: build.power,
      level: progress.level,
      deepestFloor: progress.deepestFloor,
      bestiary: new Set(progress.bestiary ?? []),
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
    this.sim.setHome(p.id, homeMods(progress, Date.now()));
    // Moved to this copy to claim a plot: at that plot's sign (or the first free one's).
    const spot = (ticket.copy ? this.houses.arrivalAt(ticket.plot) : null) ?? arrivalFrom(this.sim.layout, ticket.from);
    p.x = spot.x;
    p.z = spot.z;
    p.rotY = spot.rotY;
    this.sim.shield(p);
    const l = new WildsLegend();
    l.name = auth.legend.name;
    l.classId = auth.legend.classId;
    l.appearance = JSON.stringify(auth.legend.appearance);
    l.level = progress.level;
    l.gear = JSON.stringify(gearLookOf(progress));
    l.rank = progress.martialRank;
    l.path = pathTitle(auth.legend.classId, progress);
    l.emote = "";
    l.standing = standingOf(progress.karma ?? 0);
    l.bounty = bountyNow(progress.bounty, Date.now());
    l.inside = "";
    l.pose = "";
    l.isApprentice = false;
    l.ownerName = "";
    l.armedUntil = 0;
    l.weaponDrawn = false;
    this.state.legends.set(playerId, l);
    socialHub().setBounty(auth.uid, auth.legend.name, progress.bounty);

    const welcome: WildsWelcome = {
      zone: this.zone,
      playerId,
      progress,
      skills: progress.skills,
      inventory: progress.inventory,
      recentChat: this.chat.recent(auth.uid, CHAT_ON_ARRIVAL),
      controls: auth.controls,
      standing: standingOf(progress.karma ?? 0),
      bounty: l.bounty,
      spot,
      runId: this.roomId,
      startFloor: 0,
      portalFee: 0,
      party: false,
      rejoined: false,
    };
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
      ready: false,
      lastEmoteAt: 0,
      welcome,
      gone: false,
      pvpUntil: 0,
      xpPending: 0,
      karmaPending: 0,
      lastBlockedAt: 0,
    });
    this.sessions.get(client.sessionId)!.move.speedMult = p.fx.moveSpeed;
    if (apprenticeActive(progress.apprentice)) {
      const body = this.sim.addApprentice(p, auth.uid, progress.apprentice);
      if (body) {
        const follower = new WildsLegend();
        follower.name = body.name;
        follower.classId = body.classId;
        follower.appearance = JSON.stringify(body.appearance);
        follower.level = body.level;
        follower.gear = "";
        follower.rank = progress.apprentice.rank;
        follower.path = "Hired Denizen";
        follower.emote = "";
        follower.standing = "neutral";
        follower.bounty = 0;
        follower.inside = "";
        follower.pose = "";
        follower.isApprentice = true;
        follower.ownerName = auth.legend.name;
        follower.armedUntil = 0;
        follower.weaponDrawn = true;
        this.state.legends.set(body.id, follower);
      }
    }
    this.chat.join(client.sessionId, auth.uid, auth.legend.name);
    this.houses.join(client.sessionId, auth.uid, auth.legend.name);
    socialHub().attach({
      uid: auth.uid,
      name: auth.legend.name,
      classId: auth.legend.classId,
      level: progress.level,
      client,
      room: this.zone,
      roomId: this.roomId,
      hp: p.hp,
      maxHp: p.maxHp,
      mana: p.mana,
      maxMana: p.maxMana,
      alive: true,
      floor: 0,
      checkpoint: progress.checkpointFloor,
    });
    // Saved positions: in the wilds now. Unless they come back through the forest's gate, the capital puts them at the plaza.
    void this.markWhereabouts(auth.uid, { zone: this.zone, leftBy: null });
    // Canon "Exploration & Discovery" (x1.2): a one-time bonus the first time a Legend reaches a place.
    if (!progress.discovered?.includes(this.zone)) void this.discover(auth.uid, playerId);
    this.missionEvent(playerId, { kind: "zoneEntered", zone: this.zone });
    this.flushMissions(playerId);
    if (l.bounty > 0) this.chat.system(`${auth.legend.name} has a bounty of ${l.bounty.toLocaleString()} Nexium on their head.`);
  }

  override onDrop(client: Client) {
    const s = this.sessions.get(client.sessionId);
    const p = s && this.sim.players.get(s.playerId);
    const wait = this.allowReconnection(client, RECONNECT_SECONDS);
    this.reconnecting.set(client.sessionId, wait);
    const done = () => this.reconnecting.delete(client.sessionId);
    wait.then(done, done);
    if (!s || !p || !p.alive) return;
    if (Date.now() < s.pvpUntil) {
      // Combat logging: they stay where they are, defenceless, for a while.
      this.lingering.set(p.id, { uid: s.uid, name: s.name, until: Date.now() + PVP_RULES.logoutLinger * 1000 });
      this.chat.system(`${s.name} lost their connection mid-fight. They stand defenceless for ${PVP_RULES.logoutLinger} seconds.`);
    } else p.away = true;
  }

  override onReconnect(client: Client) {
    const s = this.sessions.get(client.sessionId);
    const p = s && this.sim.players.get(s.playerId);
    if (s && p) {
      p.away = false;
      this.lingering.delete(p.id);
      resetMoveTracker(s.move);
      client.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
    }
  }

  override onLeave(client: Client) {
    this.disintegrationChants.delete(client.sessionId);
    const s = this.sessions.get(client.sessionId);
    if (!s) return;
    // Out of any house; their own comes down and its plot is free again (leaving the zone frees the plot).
    void this.houses.leave(client.sessionId);
    this.sessions.delete(client.sessionId);
    if (![...this.sessions.values()].some((x) => x.uid === s.uid)) this.duels.leave(s.uid);
    this.chat.leave(client.sessionId);
    socialHub().detach(s.uid, client);
    if (activeWilds.get(s.uid) === this && ![...this.sessions.values()].some((x) => x.uid === s.uid)) activeWilds.delete(s.uid);
    const linger = this.lingering.get(s.playerId);
    if (linger && !s.gone) {
      // Still standing there, defenceless: they go when the time is up (unless they fall first).
      this.clock.setTimeout(() => void this.finishLeaving(s), Math.max(0, linger.until - Date.now()));
      return;
    }
    void this.finishLeaving(s);
  }

  /** The Legend is gone from this zone: what they carried is banked (unless that's done), and their body goes. */
  private async finishLeaving(s: Session) {
    this.lingering.delete(s.playerId);
    const p = this.sim.players.get(s.playerId);
    await this.flushPlayer(s);
    if (p && !s.gone) {
      s.gone = true;
      await this.bank(s, p, "left");
      // Left the game in the wilds: the capital's plaza next time (canon has no checkpoint here).
      await this.markWhereabouts(s.uid, { zone: this.zone, leftBy: null });
    }
    this.removeBody(s.playerId);
  }

  private removeBody(playerId: string) {
    this.sim.removeApprentice(playerId);
    void this.flushMastery(playerId);
    this.sim.removePlayer(playerId);
    this.state.legends.delete(playerId);
    this.missionEvents.delete(playerId);
  }

  /** Another tab took over this Legend. */
  removeLegend(uid: string, reason: string) {
    for (const [sessionId, s] of this.sessions) if (s.uid === uid) this.clients.getById(sessionId)?.leave(CloseCode.CONSENTED, reason);
  }

  private onSky: SkyListener = (zone, state) => {
    if (zone === "aetheria") this.broadcast(SKY_MESSAGES.state, state);
  };

  private onAnnounce = (text: string) => this.chat.system(text);

  private onWorld: WorldListener = (e: WorldEvent) => {
    this.broadcast(WORLD_MESSAGES.event, e);
    if (e.kind === "dragon") this.plan(e.flight);
    if (e.kind === "dragonEnd" && !e.slain && this.sim.dragonId) {
      this.sim.dismissDragon();
      this.chat.system("Emberwing beats its wings and climbs away into the clouds.");
    }
  };

  /** A flight: fire where it breathes over this zone, and (plains, landing) the dragon comes down. */
  private plan(f: DragonFlight) {
    if (this.flights.has(f.id)) return;
    this.flights.add(f.id);
    const now = Date.now();
    for (const b of dragonBreaths(this.zone, f)) {
      const at = f.startAt + b.t * 1000 - now;
      if (at < 0) continue;
      this.clock.setTimeout(() => this.fire.ignite(b.x, b.z, DRAGON_TUNING.breathRadius), at);
    }
    if (f.kind === "landing" && this.zone === "plains" && this.sim.layout.landing) {
      const at = f.startAt + LANDING_AT * 1000 - now;
      if (at < -DRAGON_TUNING.stayMinutes * 60_000) return;
      this.clock.setTimeout(
        () => {
          if (this.sim.dragonId) return;
          const L = this.sim.layout.landing!;
          this.sim.spawnDragon(L.x, L.z);
          this.fire.ignite(L.x, L.z, 7);
          worldEvents().announceOnce(`${f.id}:landed`, `Emberwing, the Sky Tyrant, has landed on the Scorched Rise in the Open Plains! Legends, to arms.`);
          const stay = (worldEvents().landed?.until ?? Date.now() + DRAGON_TUNING.stayMinutes * 60_000) - Date.now();
          this.clock.setTimeout(() => {
            if (this.sim.dragonId) worldEvents().end(f.id, false);
          }, Math.max(1000, stay));
        },
        Math.max(0, at),
      );
    }
  }

  private dragonSlain(killer: SimPlayer | null, present: SimPlayer[]) {
    // The dragon slayers' board: everyone who stood in the fight when it fell.
    for (const p of present) {
      this.missionEvent(p.id, { kind: "dragonSlain" });
      this.flushMissions(p.id);
    }
    const flight = worldEvents().landed?.id;
    const text = killer ? `Emberwing, the Sky Tyrant, has been slain in the Open Plains! ${killer.name} landed the killing blow.` : "Emberwing, the Sky Tyrant, has been slain in the Open Plains!";
    // Everywhere for the first kill; another copy of the plains finishing its own fight later only hears it here.
    if (flight) {
      worldEvents().announce(text);
      worldEvents().end(flight, true, killer?.name);
    } else this.chat.system(text);
  }

  override onDispose() {
    this.raids.clear();
    this.houses.dispose();
    sky().listeners.delete(this.onSky);
    worldEvents().listeners.delete(this.onWorld);
    worldEvents().announcers.delete(this.onAnnounce);
    progressListeners.delete(this.onProgress);
    for (const [uid, room] of activeWilds) if (room === this) activeWilds.delete(uid);
  }

  /* ---------- Tick ---------- */

  private step(dt: number) {
    if (![...this.sessions.values()].some((s) => s.ready) && !this.lingering.size) return;
    this.sim.step(dt);
    this.socialAcc += dt;
    if (this.socialAcc >= 0.75) { this.socialAcc = 0; this.stepApprenticeSocial(); }
    // Defenceless bodies whose time is up go (their leaving was already handled, or will be).
    for (const [id, l] of this.lingering) {
      if (Date.now() < l.until) continue;
      this.lingering.delete(id);
      const p = this.sim.players.get(id);
      if (p) p.away = true;
    }
    this.stepFire(dt);
    this.stepPouches();
    this.duels.step();
    this.raidAcc += dt;
    if (this.raidAcc >= 1) {
      this.raidAcc = 0;
      this.raids.step();
    }
    const events = this.sim.drainEvents();
    for (const e of events) {
      // Healing another Legend is a kindness (karma).
      if (e.t === "heal" && e.by) {
        const s = this.sessionOf(e.by);
        if (s) s.karmaPending += KARMA.healOther;
      }
    }
    if (events.length) this.broadcast(DUNGEON_MESSAGES.fx, events satisfies CombatEvent[]);
    this.mirror();
    if (Date.now() - this.lastFlushAt > FLUSH_MS) {
      this.lastFlushAt = Date.now();
      for (const s of this.sessions.values()) void this.flushPlayer(s);
      void this.houses.flushDamage();
      this.reportStatus();
    }
  }

  /** Two owners must be idle and physically present near both guards.
   * Never interrupts combat or an ongoing chase; server positions and timers
   * make the same conversation visible to every connected player. */
  private stepApprenticeSocial() {
    const now = Date.now();
    const sim = this.sim;
    for (const [id, l] of this.state.legends) {
      if (!l.isApprentice || !l.socialUntil || l.socialUntil > now) continue;
      l.socialUntil = 0;
      l.socialLine = "";
      l.emote = "";
    }
    const ready = [...sim.apprentices].flatMap(([id, meta]) => {
      const guard = sim.players.get(id), owner = sim.players.get(meta.owner);
      if (!guard || !owner || !guard.alive || !owner.alive ||
          guard.away || owner.away || guard.gait || owner.gait ||
          sim.time < owner.status.combatUntil || meta.focus ||
          Math.hypot(owner.x-guard.x,owner.z-guard.z) > 9 ||
          this.apprenticeSocialCooldown.get(id)! > now) return [];
      return [{ id, meta, guard, owner }];
    });
    for (let i = 0; i < ready.length; i++) {
      const a = ready[i]!;
      const stateA = this.state.legends.get(a.id);
      if (!stateA || stateA.socialUntil > now) continue;
      for (let j = i + 1; j < ready.length; j++) {
        const b = ready[j]!;
        const stateB = this.state.legends.get(b.id);
        if (!stateB || stateB.socialUntil > now || a.owner.id === b.owner.id ||
            Math.hypot(a.owner.x-b.owner.x,a.owner.z-b.owner.z) > 14 ||
            Math.hypot(a.guard.x-b.guard.x,a.guard.z-b.guard.z) > 6) continue;
        const nearbyThreat = [...sim.monsters.values()].some(m =>
          m.hp > 0 && m.anim !== "dead" && (
            Math.hypot(m.x-a.guard.x,m.z-a.guard.z) < 11 ||
            Math.hypot(m.x-b.guard.x,m.z-b.guard.z) < 11));
        if (nearbyThreat) continue;
        const distance = Math.hypot(a.guard.x-b.guard.x,a.guard.z-b.guard.z);
        // A few steps toward a peer: all path checks remain authoritative.
        if (distance > 2.8) for (const [guard, peer] of [[a.guard,b.guard],[b.guard,a.guard]] as const) {
          const dx = (peer.x-guard.x)/distance, dz = (peer.z-guard.z)/distance;
          const nx = guard.x + dx * Math.min(1.0,(distance-2.7)/2);
          const nz = guard.z + dz * Math.min(1.0,(distance-2.7)/2);
          if (sim.walkable(nx,nz,0.35)) { guard.x=nx; guard.z=nz; guard.gait=1; }
        }
        a.guard.rotY = Math.atan2(b.guard.x-a.guard.x,b.guard.z-a.guard.z);
        b.guard.rotY = Math.atan2(a.guard.x-b.guard.x,a.guard.z-b.guard.z);
        const lines = [
          ["Keeping your Legend out of trouble?", "A full-time occupation."],
          ["How fares your patrol?", "Quiet for now. I prefer it that way."],
          ["Good to meet another sworn guardian.", "May both our contracts see another sunrise."],
          ["Have you seen the dragon?", "From afar. Far is good."],
        ] as const;
        const pair = lines[Math.floor(now / 35_000 + i+j) % lines.length]!;
        stateA.socialLine = pair[0];
        stateB.socialLine = pair[1];
        stateA.socialUntil = now+5600;
        stateB.socialUntil = now+5600;
        stateA.emote = "wave"; stateB.emote = "wave";
        stateA.emoteSeq++; stateB.emoteSeq++;
        this.apprenticeSocialCooldown.set(a.id, now+40_000);
        this.apprenticeSocialCooldown.set(b.id, now+40_000);
        break;
      }
    }
    if (this.apprenticeSocialCooldown.size > 150) {
      for (const [id, until] of this.apprenticeSocialCooldown) if (until < now) this.apprenticeSocialCooldown.delete(id);
    }
  }

  private stepFire(dt: number) {
    const weather = weatherNow(sky().weather("aetheria"), Date.now());
    this.fire.step(dt, weather, windAngle(Date.now()));
    this.fireAcc += dt;
    if (this.fireAcc < FIRE_TUNING.tick) return;
    const t = this.fireAcc;
    this.fireAcc = 0;
    for (const c of this.fire.drainChanges()) {
      const key = String(c.i);
      if (c.heat === 0 && c.scorch === 0) {
        this.state.fire.delete(key);
        continue;
      }
      let o = this.state.fire.get(key);
      if (!o) {
        o = new WildsFire();
        this.state.fire.set(key, o);
      }
      o.heat = c.heat;
      o.scorch = c.scorch;
    }
    // Standing in flames hurts.
    if (!this.fire.burning.size) return;
    for (const p of this.sim.alivePlayers()) {
      const heat = this.fire.heatAt(p.x, p.z);
      if (heat > 0.15) this.sim.hurtPlayer(p, FIRE_TUNING.dps * heat * t, "fire:ground");
    }
  }

  private stepPouches() {
    const now = Date.now();
    for (const pouch of [...this.pouches.values()]) {
      if (now > pouch.expires) {
        this.pouches.delete(pouch.id);
        continue;
      }
      const taker = this.sim.alivePlayers().find((p) => !this.sim.apprentices.has(p.id) && Math.hypot(p.x - pouch.x, p.z - pouch.z) < DEATH_DROP.pickupReach);
      if (!taker) continue;
      this.pouches.delete(pouch.id);
      taker.uncollected += pouch.nexium;
      taker.loot.push(...pouch.items);
      this.sim.emit({ t: "pickup", id: taker.id, x: pouch.x, z: pouch.z, nexium: pouch.nexium, items: pouch.items.length });
    }
  }

  private reportStatus() {
    const hub = socialHub();
    for (const s of this.sessions.values()) {
      const p = this.sim.players.get(s.playerId);
      if (p) hub.update(s.uid, { hp: p.hp, maxHp: p.maxHp, mana: p.mana, maxMana: p.maxMana, alive: p.alive, floor: 0 });
    }
  }

  private mirror() {
    // Expired contracts disappear in real time, even without client messages.
    for (const [id, meta] of [...this.sim.apprentices]) if (!apprenticeActive(meta.hire)) {
      this.sim.removeApprentice(meta.owner);
      this.state.legends.delete(id);
    }
    const sim = this.sim;
    const st = this.state;
    // Recover companions from the authoritative simulation even when the
    // owner's streamed welcome raced with a zone join or a reconnect. Earlier
    // we only made the schema row once in onJoin; a missing row meant an
    // invisible apprentice while the server still simulated its combat.
    for (const [id, escort] of sim.apprentices) {
      if (st.legends.has(id)) continue;
      const actor = sim.players.get(id);
      const owner = sim.players.get(escort.owner);
      if (!actor || !owner || !actor.alive) continue;
      const follower = new WildsLegend();
      follower.name = actor.name;
      follower.classId = actor.classId;
      follower.appearance = JSON.stringify(actor.appearance);
      follower.level = actor.level;
      follower.gear = "";
      follower.rank = escort.hire.rank;
      follower.path = "Hired Denizen";
      follower.emote = "";
      follower.standing = "neutral";
      follower.bounty = 0;
      follower.inside = "";
      follower.pose = "";
      follower.isApprentice = true;
      follower.ownerName = owner.name;
      follower.weaponDrawn = true;
      follower.x = actor.x;
      follower.z = actor.z;
      follower.rotY = actor.rotY;
      st.legends.set(id, follower);
      console.info(`[apprentice:replicate] visible actor ${id} restored in ${this.zone}`);
    }
    // A guard can disappear when its owner leaves, dies, or its contract expires.
    // Colyseus bodies must also be removed or other Legends see orphaned Denizens.
    for (const [id, l] of [...st.legends]) {
      if (l.isApprentice && !sim.players.has(id)) st.legends.delete(id);
    }
    st.night = sky().isNight();
    st.bossId = sim.dragonId ?? "";
    const now = Date.now();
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
      l.weaponDrawn = (l.isApprentice && p.alive) || weaponOutInCombat(sim.time, p.status.combatUntil, p.alive);
      l.fx = legendFx(sim.time, p);
      const duelUid = this.uidOfBody(p.id);
      l.duel = duelUid ? this.duels.foeBody(duelUid) : "";
      l.shielded = sim.time < p.shieldUntil;
      l.newcomer = p.level < PVP_RULES.minLevel;
      l.defenceless = this.lingering.has(p.id);
    }
    sync(st.monsters, sim.monsters, WildsMonster, (o, m) => {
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
      o.level = sim.levelOf(m);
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
    sync(st.pouches, this.pouches, WildsPouch, (o, p) => {
      o.x = p.x;
      o.z = p.z;
      o.nexium = p.nexium;
      o.items = p.items.length;
      o.left = Math.max(0, Math.round((p.expires - now) / 1000));
    });
  }

  /* ---------- Requests ---------- */

  /** The account behind a body in the zone (a connected Legend, or one combat-logged and still standing). */
  private uidOfBody(playerId: string): string | undefined {
    return this.sessionOf(playerId)?.uid ?? this.lingering.get(playerId)?.uid;
  }

  private sessionOf(playerId: string): Session | undefined {
    for (const s of this.sessions.values()) if (s.playerId === playerId) return s;
    return undefined;
  }

  private player(client: Client): { s: Session; p: SimPlayer } | null {
    const s = this.sessions.get(client.sessionId);
    const p = s && this.sim.players.get(s.playerId);
    return s && p && s.ready && !s.gone && p.alive ? { s, p } : null;
  }

  private handleMove(client: Client, m: MoveMessage) {
    const me = this.player(client);
    if (!me) return;
    const { s, p } = me;
    // On furniture: moving away gets them up (onto a clear spot beside it); staying put keeps them there.
    if (this.state.legends.get(p.id)?.pose) {
      if (Math.hypot(m.x - p.x, m.z - p.z) > 0.04 || m.gait > 0) this.houses.getUp(client.sessionId);
      return;
    }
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

  private handleEmote(client: Client, m: EmoteRequest): EmoteResponse {
    const me = this.player(client);
    if (!me) return { ok: false, error: "Not now." };
    const id = m?.emote;
    if (!isEmoteId(id)) return { ok: false, error: "Unknown emote." };
    const now = Date.now();
    if (now - me.s.lastEmoteAt < EMOTE_COOLDOWN_MS) return { ok: false, error: "One at a time." };
    if (me.p.air) return { ok: false, error: "Not in mid-air." };
    const l = this.state.legends.get(me.p.id);
    if (!l) return { ok: false, error: "Not now." };
    if (l.pose) return { ok: false, error: "Stand up first." };
    const def = EMOTES[id];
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

  private async handlePotion(client: Client, m: PotionRequest): Promise<PotionResponse> {
    const me = this.player(client);
    if (!me) return { ok: false, error: "Can't drink now." };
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
      s.welcome = { ...s.welcome, progress: out.progress, inventory: out.progress.inventory };
      return { ok: true, inventory: out.progress.inventory };
    } catch (e) {
      console.error("potion failed", e);
      return { ok: false, error: "The server couldn't do that." };
    } finally {
      s.busy = false;
    }
  }

  private async handleAllocate(client: Client, m: AllocateRequest) {
    const s = this.sessions.get(client.sessionId);
    if (!s) return { ok: false, error: "Not here." };
    if (typeof m?.requestId !== "string") return { ok: false, error: "Bad request." };
    const out = await getServices().store.mutate(s.uid, `alloc-${m.requestId}`, (cur) => allocatePoints(cur, s.classId, m.points));
    if (!out.ok) return { ok: false, error: out.error };
    this.syncProgress(s, out.progress);
    return { ok: true, progress: out.progress };
  }

  /** Using a gate: the Legend leaves for the next zone (what they carry is banked first). */
  private async useGate(client: Client, m: GateRequest): Promise<GateResponse> {
    const me = this.player(client);
    if (!me) return { ok: false, error: "You can't travel right now." };
    const gate = this.sim.layout.gates.find((g) => g.id === m?.gateId);
    if (!gate) return { ok: false, error: "There's no such gate." };
    if (Math.hypot(me.p.x - gate.stand.x, me.p.z - gate.stand.z) > gate.reach + 1.5) return { ok: false, error: "Walk up to the gate first." };
    const { s, p } = me;
    s.gone = true;
    await this.flushPlayer(s);
    const banked = await this.bank(s, p, "gate");
    await this.markWhereabouts(s.uid, { zone: this.zone, leftBy: "gate" });
    const ticket = issueTicket(s.uid, this.zone, gate.to);
    // Out of the fight at once (the client is on its way).
    p.away = true;
    return { ok: true, to: gate.to, ticket, banked };
  }

  /** On furniture (or up again): where and how they sit, lie or sleep, as everyone sees it. */
  private setPose(sessionId: string, pose: { kind: string; x: number; z: number; y: number; rotY: number } | null) {
    const s = this.sessions.get(sessionId);
    const p = s && this.sim.players.get(s.playerId);
    const l = s && this.state.legends.get(s.playerId);
    if (!s || !p || !l) return;
    if (!pose) {
      l.pose = "";
      p.y = 0;
      return;
    }
    l.pose = pose.kind;
    l.emote = "";
    l.crouch = false;
    p.x = pose.x;
    p.z = pose.z;
    p.y = pose.y;
    p.rotY = pose.rotY;
    p.gait = 0;
    p.air = false;
    resetMoveTracker(s.move);
    this.clients.getById(sessionId)?.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z, rotY: p.rotY } satisfies SnapMessage);
  }

  /** Moves a Legend without walking (into or out of a house, off a plot as walls go up). */
  private place(sessionId: string, spot: { x: number; z: number; rotY: number }) {
    const s = this.sessions.get(sessionId);
    const p = s && this.sim.players.get(s.playerId);
    if (!s || !p) return;
    p.x = spot.x;
    p.z = spot.z;
    p.rotY = spot.rotY;
    p.y = 0;
    p.air = false;
    p.gait = 0;
    resetMoveTracker(s.move);
    const l = this.state.legends.get(p.id);
    if (l) {
      l.emote = "";
      l.crouch = false;
    }
    this.clients.getById(sessionId)?.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z, rotY: p.rotY } satisfies SnapMessage);
  }

  /**
   * Every plot here taken: move to another copy of this zone to claim one
   * there (or a new copy, `copyId` "new"). Like a gate, what they carry is
   * banked first; the ticket only works for that copy.
   */
  private async moveCopy(client: Client, m: MoveCopyRequest): Promise<MoveCopyResponse> {
    const me = this.player(client);
    if (!me) return { ok: false, error: "You can't travel right now." };
    if (isIndoors(me.p.x, me.p.z)) return { ok: false, error: "Step outside first." };
    let host = typeof m?.copyId === "string" && m.copyId !== "new" && m.copyId !== this.roomId ? copies().byRoom(this.zone, m.copyId) : undefined;
    if (m?.copyId === "new") {
      try {
        const room = await matchMaker.createRoom("wilds", { zone: this.zone });
        host = copies().byRoom(this.zone, room.roomId);
      } catch (e) {
        console.error("opening a copy of the wilds failed", e);
        return { ok: false, error: "Couldn't open another copy. Try again." };
      }
    }
    if (!host) return { ok: false, error: "That copy has closed." };
    const plotId = host.firstFreePlot();
    if (!plotId || host.room.legends() >= host.room.capacity()) return { ok: false, error: "That copy has filled up. Pick another." };
    const { s, p } = me;
    s.gone = true;
    await this.flushPlayer(s);
    await this.bank(s, p, "gate");
    await this.markWhereabouts(s.uid, { zone: this.zone, leftBy: null });
    p.away = true;
    const ticket = issueTicket(s.uid, this.zone, this.zone, Date.now(), { copy: host.room.roomId, plot: plotId });
    return { ok: true, copyId: host.room.roomId, ticket, plotId };
  }

  /** Banks what a Legend carried (Nexium and loot). Returns the Nexium banked (loot sold for want of space included). */
  private async bank(s: Session, p: SimPlayer, why: "gate" | "left" | "fell"): Promise<number> {
    const nexium = p.uncollected;
    const loot = p.loot;
    p.uncollected = 0;
    p.loot = [];
    if (nexium <= 0 && !loot.length) return 0;
    try {
      const out = await getServices().store.mutate(s.uid, null, (cur) => bankWilds(cur, `${this.zone}-${why}`, nexium, loot));
      if (!out.ok) throw new Error(out.error);
      s.welcome = { ...s.welcome, progress: out.progress, inventory: out.progress.inventory };
      return nexium;
    } catch (e) {
      console.error("banking the wilds failed", e);
      return 0;
    }
  }

  /* ---------- Falling ---------- */

  private async apprenticeFell(p: SimPlayer) {
    const meta = this.sim.apprentices.get(p.id);
    if (!meta) return;
    this.sim.removeApprentice(meta.owner);
    this.state.legends.delete(p.id);
    this.broadcast(APPRENTICE_MESSAGES.death, { id: p.id, name: p.name, owner: meta.owner });
    console.info(`[apprentice:death] owner=${meta.uid} rank=${meta.hire.rank} id=${p.id} killer=monster-or-Legend noRefund=true`);
    try {
      const out = await getServices().store.mutate(meta.uid, `apprentice-death-${meta.hire.id}`, killApprenticeRule(meta.hire.id, Date.now()));
      if (out.ok) {
        this.onProgress(meta.uid, out.progress);
        socialHub().notice(meta.uid, "Your apprentice was slain. The remaining contract has ended with no refund.");
      }
    } catch (err) { console.error("saving apprentice death failed", err); }
  }

  private fell(p: SimPlayer) {
    const s = this.sessionOf(p.id);
    const linger = this.lingering.get(p.id);
    const uid = s?.uid ?? linger?.uid;
    // Canon (Contested Zones): a random selection of carried items and a portion of carried Nexium drop.
    const split = this.sim.splitDrop(p);
    p.fallen = null;
    p.uncollected = split.keptNexium;
    p.loot = split.keptItems;
    if (split.nexium > 0 || split.items.length) {
      const id = `pouch-${++this.seq}`;
      this.pouches.set(id, { id, x: p.x, z: p.z, nexium: split.nexium, items: split.items, expires: Date.now() + DEATH_DROP.pouchSeconds * 1000 });
    }
    if (!uid) return;
    if (linger) this.lingering.delete(p.id);
    const by = this.lastFallBy(p);
    const finish = async () => {
      let banked = 0;
      if (s) {
        s.gone = true;
        await this.flushPlayer(s);
        banked = await this.bank(s, p, "fell");
      }
      await this.markWhereabouts(uid, { zone: this.zone, leftBy: "fell" });
      if (s)
        this.sendTo(p.id, WILDS_MESSAGES.fell, {
          zone: this.zone,
          by,
          droppedNexium: split.nexium,
          droppedItems: split.items.length,
          banked,
        } satisfies FellInWilds);
      this.clock.setTimeout(() => {
        if (!s || ![...this.sessions.values()].includes(s)) this.removeBody(p.id);
      }, FALL_MS);
    };
    void finish();
  }

  /** Who felled them, from the "fell" event the sim just emitted. */
  private lastFallBy(p: SimPlayer): string {
    for (let i = this.sim.events.length - 1; i >= 0; i--) {
      const e = this.sim.events[i]!;
      if (e.t === "fell" && e.id === p.id) return e.by;
    }
    return "the wilds";
  }

  /* ---------- Legends against Legends ---------- */

  private allies(a: SimPlayer, b: SimPlayer): "party" | "friend" | null {
    if (this.sameParty(a, b)) return "party";
    const ua = this.sessionOf(a.id)?.uid;
    const ub = this.sessionOf(b.id)?.uid;
    if (ua && ub && socialHub().areFriends(ua, ub)) return "friend";
    return null;
  }

  private sameParty(a: SimPlayer, b: SimPlayer): boolean {
    const ua = this.sessionOf(a.id)?.uid ?? this.lingering.get(a.id)?.uid;
    const ub = this.sessionOf(b.id)?.uid ?? this.lingering.get(b.id)?.uid;
    if (!ua || !ub) return false;
    const party = socialHub().partyFor(ua);
    return Boolean(party && party.members.includes(ub));
  }

  private pvpHit(a: SimPlayer, v: SimPlayer) {
    const now = Date.now();
    const sa = this.sessionOf(a.id);
    const sv = this.sessionOf(v.id);
    if (sa) sa.pvpUntil = now + PVP_RULES.combatTag * 1000;
    if (sv) sv.pvpUntil = now + PVP_RULES.combatTag * 1000;
    // Who struck first: `a` is the aggressor unless `v` hit them recently.
    const back = this.aggression.get(`${v.id}>${a.id}`);
    if (!back || now - back > PVP_RULES.aggressor * 1000) {
      if (!this.aggression.has(`${a.id}>${v.id}`) || now - this.aggression.get(`${a.id}>${v.id}`)! > PVP_RULES.aggressor * 1000)
        this.aggression.set(`${a.id}>${v.id}`, now);
    }
  }

  private pvpBlocked(a: SimPlayer, why: PvpBlock) {
    const s = this.sessionOf(a.id);
    if (!s || Date.now() - s.lastBlockedAt < 2500) return;
    s.lastBlockedAt = Date.now();
    this.sendTo(a.id, WILDS_MESSAGES.blocked, { text: PVP_BLOCK_TEXT[why] });
  }

  /** A Legend felled another: karma and bounties (canon), told to everyone near. */
  private async pvpKill(a: SimPlayer, v: SimPlayer) {
    const now = Date.now();
    const killerUid = this.sessionOf(a.id)?.uid;
    const victimUid = this.sessionOf(v.id)?.uid ?? this.lingering.get(v.id)?.uid;
    if (!killerUid || !victimUid) return;
    // Self-defence: the victim struck the killer first.
    const victimStruck = this.aggression.get(`${v.id}>${a.id}`);
    const killerStruck = this.aggression.get(`${a.id}>${v.id}`);
    const provoked = Boolean(victimStruck && now - victimStruck < PVP_RULES.aggressor * 1000 && (!killerStruck || victimStruck <= killerStruck));
    const key = `${killerUid}>${victimUid}`;
    const repeat = now - (recentKills.get(key) ?? 0) < PVP_RULES.sameVictimMinutes * 60_000;
    recentKills.set(key, now);
    let verdict: KillVerdict = { kind: "provoked" };
    try {
      const out = await getServices().store.mutate(victimUid, null, (cur) => {
        verdict = judgeKill(cur, provoked, repeat, now);
        return verdict.kind === "bounty" ? bountyClaimedRule(cur) : { ok: true, progress: cur, changed: false };
      });
      if (out.ok) this.applyStanding(victimUid, v.name, out.progress);
      const out2 = await getServices().store.mutate(killerUid, null, (cur) => killerRule(cur, verdict, v.name, now));
      if (out2.ok) this.applyStanding(killerUid, a.name, out2.progress);
    } catch (e) {
      console.error("karma after a kill failed", e);
    }
    const v2 = verdict as KillVerdict;
    this.sim.emit({ t: "slain", id: v.id, by: a.name, ...(v2.kind === "bounty" ? { bounty: v2.amount } : {}) });
    if (v2.kind === "bounty") {
      worldEvents().announce(`${a.name} brought in ${v.name} and collected the ${v2.amount.toLocaleString()} Nexium bounty.`);
      this.sendStanding(killerUid, `You collected the bounty on ${v.name}: ${v2.amount.toLocaleString()} Nexium, banked.`);
    } else if (v2.kind === "unprovoked") {
      const b = bountyNow(this.progressOf(killerUid)?.bounty, now);
      worldEvents().announce(`A bounty of ${b.toLocaleString()} Nexium is posted on ${a.name} for slaying ${v.name}.`);
      this.sendStanding(killerUid, `You slew ${v.name} unprovoked. A bounty of ${b.toLocaleString()} Nexium is on your head.`);
    } else if (v2.kind === "provoked") this.chat.system(`${a.name} defended themselves against ${v.name}.`);
    else this.chat.system(`${a.name} slew ${v.name}.`);
  }

  private progressOf(uid: string): ProgressDoc | undefined {
    for (const s of this.sessions.values()) if (s.uid === uid) return s.welcome.progress;
    return undefined;
  }

  /** New karma or bounty for a Legend in this room: their progress, their name tag, the bounty board. */
  private applyStanding(uid: string, name: string, progress: ProgressDoc) {
    socialHub().setBounty(uid, name, progress.bounty);
    for (const s of this.sessions.values()) {
      if (s.uid !== uid) continue;
      s.welcome = { ...s.welcome, progress, standing: standingOf(progress.karma ?? 0), bounty: bountyNow(progress.bounty, Date.now()) };
      const l = this.state.legends.get(s.playerId);
      if (l) {
        l.standing = standingOf(progress.karma ?? 0);
        l.bounty = bountyNow(progress.bounty, Date.now());
      }
      this.sendTo(s.playerId, GROWTH_MESSAGES.progress, { progress } satisfies ProgressMessage);
    }
  }

  private sendStanding(uid: string, note: string) {
    for (const s of this.sessions.values()) {
      if (s.uid !== uid) continue;
      const p = s.welcome.progress;
      this.sendTo(s.playerId, WILDS_MESSAGES.standing, {
        standing: standingOf(p.karma ?? 0),
        bounty: bountyNow(p.bounty, Date.now()),
        note,
      } satisfies StandingMessage);
    }
  }

  /* ---------- Saving as they go ---------- */

  private async discover(uid: string, playerId: string) {
    const zone = this.zone;
    let bonus = 0;
    try {
      const out = await getServices().store.mutate(uid, `discover-${zone}`, (cur) => {
        if (cur.discovered?.includes(zone)) return { ok: true, progress: cur, changed: false };
        bonus = Math.round(xpToNext(cur.level) * DISCOVERY_SHARE * 1.2);
        const r = awardXp(cur, bonus);
        if (!r.ok) return r;
        r.progress.discovered = [...(r.progress.discovered ?? []), zone];
        return { ...r, changed: true };
      });
      if (!out.ok || out.duplicate || !bonus) return;
      const s = [...this.sessions.values()].find((x) => x.playerId === playerId);
      if (s) this.syncProgress(s, out.progress, { xp: bonus });
      socialHub().notice(uid, `Discovered: ${this.sim.layout.name}. +${bonus.toLocaleString()} XP for exploring.`);
    } catch (e) {
      console.error("discovery bonus failed", e);
    }
  }

  /** XP, karma, mastery and missions so far. */
  private async flushPlayer(s: Session) {
    const xp = s.xpPending;
    const karma = s.karmaPending;
    s.xpPending = 0;
    s.karmaPending = 0;
    this.flushMissions(s.playerId);
    void this.flushMastery(s.playerId);
    const sp = this.sim.players.get(s.playerId);
    const kinds = sp?.newKinds?.splice(0) ?? [];
    const uses = sp?.usesPending ?? {};
    if (sp) {
      sp.usesPending = {};
      if (sp.skillUses) for (const [k, n] of Object.entries(uses)) sp.skillUses[k] = (sp.skillUses[k] ?? 0) + n;
    }
    if (xp <= 0 && karma <= 0 && !kinds.length && !Object.keys(uses).length) return;
    try {
      let levelsGained = 0;
      let gained = xp;
      const out = await getServices().store.mutate(s.uid, null, (cur) => {
        const r = awardXp(cur, xp);
        if (!r.ok) return r;
        if (kinds.length || Object.keys(uses).length) {
          if (!r.changed) r.progress = structuredClone(r.progress);
          recordBestiary(r.progress, kinds);
          recordSkillUses(r.progress, uses);
          r.changed = true;
        }
        levelsGained = r.levelsGained ?? 0;
        gained = r.xp ?? xp;
        const k = karmaGainRule(r.progress, karma, Date.now());
        return k.ok ? { ...k, changed: r.changed || k.changed } : r;
      });
      if (!out.ok) throw new Error(out.error);
      guilds().contribute(s.uid, gained);
      this.syncProgress(s, out.progress, { xp: gained, levelsGained });
    } catch (e) {
      console.error("wilds XP save failed", e);
    }
  }

  private syncProgress(s: Session, progress: ProgressDoc, news: { xp?: number; levelsGained?: number } = {}) {
    const p = this.sim.players.get(s.playerId);
    s.welcome = { ...s.welcome, progress, inventory: progress.inventory, standing: standingOf(progress.karma ?? 0) };
    if (p) {
      const build = buildOf(progress);
      this.sim.setBuild(p.id, build, maxVitals(build.stats), progress.level);
      s.move.speedMult = p.fx.moveSpeed;
      if (news.levelsGained) this.sim.levelUp(p.id, progress.level);
      const l = this.state.legends.get(p.id);
      if (l) {
        l.gear = JSON.stringify(gearLookOf(progress));
        l.standing = standingOf(progress.karma ?? 0);
        l.rank = progress.martialRank;
        l.path = pathTitle(s.classId, progress);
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

  private async flushMastery(playerId: string) {
    const p = this.sim.players.get(playerId);
    const uid = this.sessionOf(playerId)?.uid ?? this.lingering.get(playerId)?.uid;
    if (!p || !uid) return;
    const points = p.masteryPending;
    if (!Object.values(points).some((n) => (n ?? 0) > 0)) return;
    p.masteryPending = {};
    const reached: Array<{ element: ElementId; tier: MasteryTier }> = [];
    try {
      const out = await getServices().store.mutate(uid, null, masteryRule(points, reached));
      if (!out.ok) throw new Error(out.error);
      const s = this.sessionOf(playerId);
      if (s) {
        s.welcome = { ...s.welcome, progress: out.progress };
        this.sendTo(playerId, GROWTH_MESSAGES.progress, { progress: out.progress, ...(reached.length ? { mastery: reached } : {}) } satisfies ProgressMessage);
      }
    } catch (e) {
      console.error("mastery save failed", e);
    }
  }

  private missionEvent(playerId: string, e: MissionEvent) {
    const list = this.missionEvents.get(playerId) ?? [];
    const same = e.kind === "kill" ? list.find((x) => x.kind === "kill" && x.type === e.type) : undefined;
    if (same && "count" in same && "count" in e) same.count += e.count;
    else list.push(e);
    this.missionEvents.set(playerId, list);
  }

  private flushMissions(playerId: string) {
    const events = this.missionEvents.get(playerId);
    this.missionEvents.delete(playerId);
    const uid = this.sessionOf(playerId)?.uid ?? this.lingering.get(playerId)?.uid;
    if (events?.length && uid) void trackMissions(uid, events);
  }

  /** Saves where the Legend is (awaited where the next zone reads it straight away). */
  private markWhereabouts(uid: string, change: { zone?: WildsZoneId; leftBy: LeftBy }): Promise<void> {
    return getServices()
      .store.saveWhereabouts(uid, { ...change, updatedAt: Date.now() })
      .catch((e: unknown) => console.error("saving whereabouts failed", e));
  }

  private actor(client: Client) {
    const s = this.sessions.get(client.sessionId);
    return s ? { uid: s.uid, name: s.name, token: s.token } : null;
  }

  private sendTo(playerId: string, type: string, message: unknown) {
    for (const [sessionId, s] of this.sessions) if (s.playerId === playerId) this.clients.getById(sessionId)?.send(type, message);
  }
}

/** Names of the zones a Legend can be told about (for notices). */
export const zoneName = (z: WildsZoneId) => ZONE_NAME[z];
