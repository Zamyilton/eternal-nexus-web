// The wilds' fight: the Terra simulation (dungeon/sim.ts) opened out into a
// zone of Aetheria. No floors or waves: monsters live in camps (wilds/zones.ts),
// wander until a Legend comes close, chase within a leash, and come back on a
// timer. Their level is the camp's (rising with distance from the capital);
// night makes them stronger and richer. Kills reward the Legends who fought
// them (and their party nearby), at once: XP is saved by the room as it comes,
// Nexium and loot are carried until the Legend gets back to the capital.
//
// Other Legends can be fought here (a Contested Zone, canon): the base
// simulation offers every attack to `foesOf` / `hurtFoe`, and this decides,
// with the rules in wilds/pvp.ts (new-player protection, spawn protection,
// party and friends). Karma, bounties and drops are the room's business
// (rooms/WildsRoom.ts), told through the hooks.

import {
  BossDirector,
} from "../dungeon/bosses";
import {
  DRAGON_LEVEL,
  DEATH_DROP,
  KILLING_BLOW_BONUS,
  MONSTERS,
  PLAYER_COMBAT,
  APPRENTICE_RULES,
  apprenticeVitals, apprenticeClassOf, apprenticeReach, apprenticeAttackId,
  apprenticeLevel,
  apprenticeXpSplit,
  apprenticeName,
  apprenticeActive,
  createBaseStats,
  DEFAULT_APPEARANCE,
  type ApprenticeState,
  PVP_RULES,
  WILDS_TUNING,
  floorPlan,
  monsterDef,
  pvpBlock,
  wildsKillXp,
  wildsLayout,
  wildsScale,
  wildsWalkable,
  isIndoors,
  HOUSE_RAIDS,
  type Arena,
  type ElementId,
  type LootSource,
  type MonsterDef,
  type PvpBlock,
  type SpawnCamp,
  type WildsLayout,
  type WildsZoneId,
  isBoundBook,
} from "@eternal-nexus/shared";
import { DungeonSim, type LegendBlow, type SimHooks, type SimMonster, type SimPlayer } from "../dungeon/sim";

const angleTo = (fromX: number, fromZ: number, toX: number, toZ: number) => Math.atan2(toX - fromX, toZ - fromZ);

/** How far a boss looks for Legends to fight, metres. */
const BOSS_REACH = 45;
/** How far an attack is offered to other Legends (anything further can't be reached anyway), metres. */
const FOE_REACH = 30;
/** Party members this close share a kill's rewards, metres. */
const SHARE_REACH = 28;
/** Legends this close when the dragon falls are "present" (canon: boss loot to all present), metres. */
const PRESENT_REACH = 60;

export interface WildsHooks extends SimHooks {
  /** Party members or friends: they can't hurt each other. */
  allies?(a: SimPlayer, b: SimPlayer): "party" | "friend" | null;
  /** In the same party (they share kills). */
  sameParty?(a: SimPlayer, b: SimPlayer): boolean;
  /** XP earned (the room saves it). */
  onXp?(p: SimPlayer, xp: number): void;
  onApprenticeXp?(uid: string, hireId: string, xp: number, killId: string): void;
  /** A wild monster fell; `credited` are the Legends rewarded. */
  onWildKill?(kind: string, level: number, credited: SimPlayer[]): void;
  /** One Legend hit another (dealt > 0). */
  onPvpHit?(attacker: SimPlayer, victim: SimPlayer, dealt: number): void;
  /** One Legend felled another. */
  onPvpKill?(attacker: SimPlayer, victim: SimPlayer): void;
  /** An attack on a Legend was nullified. */
  onPvpBlocked?(attacker: SimPlayer, victim: SimPlayer, why: PvpBlock): void;
  /** The dragon fell (killer: who landed the blow). */
  onDragonSlain?(killer: SimPlayer | null, present: SimPlayer[]): void;
  /** A raider struck a house (housing: the room takes condition off it). */
  onHouseHit?(plotId: string, monster: SimMonster): void;
  /** House owners are protected even when inside: guards stand by the door and fight raiders. */
  apprenticeAnchor?(owner: SimPlayer): { x: number; z: number } | null;
}

/** Player houses standing in this copy (housing/host.ts): solid outside, walkable inside. */
export interface HouseWalls {
  walkable(x: number, z: number, radius: number, base: (x: number, z: number) => boolean): boolean;
  solidAt(x: number, z: number, radius: number): boolean;
}

/** A raider's target: a house on its plot. */
export interface RaidTarget {
  plotId: string;
  x: number;
  z: number;
  /** How close it stands to strike (the walls' radius plus its own). */
  reach: number;
}

interface CampSlot {
  camp: SpawnCamp;
  /** The monster alive in this slot, or when it comes back (sim time). */
  monsterId: string | null;
  respawnAt: number;
}

/** What the wilds know about one of their monsters. */
interface WildMeta {
  camp: SpawnCamp | null;
  level: number;
  floor: number;
  home: { x: number; z: number };
  /** Legends who hurt it (for rewards). */
  taggers: Set<string>;
  /** Who it's angry with, and until when (sim time). */
  angryWith: string | null;
  angryUntil: number;
  /** Where it's wandering to. */
  wander: { x: number; z: number } | null;
  wanderAt: number;
  night: boolean;
  /** Raiding a house (housing), and when its next blow lands (sim time). */
  raid?: RaidTarget;
  hitAt?: number;
}

/** The arena the base simulation clamps to: the zone's bounds (trees are checked through the layout's grid). */
function zoneArena(L: WildsLayout): Arena {
  return {
    floor: 1,
    layout: "hall" as Arena["layout"],
    halfW: L.halfW,
    halfD: L.halfD,
    tiles: [],
    walls: [],
    props: [],
    solids: [],
    boxes: [],
    spikes: [],
    start: { ...L.gates[0]!.stand },
    exit: { x: 0, z: -L.halfD },
    spawns: [],
    chest: { x: 0, z: 0 },
    sealedDoor: null,
  };
}

export class WildsSim extends DungeonSim {
  readonly layout: WildsLayout;
  private slots: CampSlot[] = [];
  readonly meta = new Map<string, WildMeta>();
  /** The landed dragon's id, if it's here. */
  dragonId: string | null = null;
  /** Houses loaded in this copy (set by the room). */
  houses: HouseWalls | null = null;
  private wildsHooks: WildsHooks;
  private strikingGuard: { uid: string; hire: ApprenticeState } | null = null;
  readonly apprentices = new Map<string, { owner: string; uid: string; hire: ApprenticeState; nextHit: number; retaliation: Map<string, number>; focus: { id: string; kind: "monster" | "legend" } | null }>();

  constructor(
    readonly zone: WildsZoneId,
    hooks: WildsHooks = {},
    seed = Date.now(),
  ) {
    super(hooks, seed);
    this.wildsHooks = hooks;
    this.layout = wildsLayout(zone);
    this.floors = false;
    this.floor = 1;
    this.plan = floorPlan(1);
    this.arena = zoneArena(this.layout);
    this.phase = "fight";
    for (const camp of this.layout.camps) for (let i = 0; i < camp.count; i++) this.slots.push({ camp, monsterId: null, respawnAt: i * 0.4 });
  }

  override walkable(x: number, z: number, radius = PLAYER_COMBAT.radius - 0.15) {
    const base = (bx: number, bz: number) => wildsWalkable(this.layout, bx, bz, radius);
    return this.houses ? this.houses.walkable(x, z, radius, base) : base(x, z);
  }

  /** Open ground for a monster (houses are solid to them too). */
  private free(x: number, z: number, radius: number) {
    return wildsWalkable(this.layout, x, z, radius) && !this.houses?.solidAt(x, z, radius);
  }

  /** Legends inside a house are out of reach: no monster goes after them, no Legend can fight there. */
  override nearestPlayer(x: number, z: number) {
    let best: SimPlayer | null = null;
    let bestD = Infinity;
    for (const p of this.players.values()) {
      if (!p.alive || p.away || this.time < p.cloakUntil || isIndoors(p.x, p.z)) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best ? { p: best, d: bestD } : null;
  }

  /** Night now (asked as each monster spawns: it keeps that strength). */
  private isNight() {
    return !!this.wildsHooks.isNight?.();
  }

  override step(dt: number) {
    this.stepApprentices(dt);
    super.step(dt);
    for (const slot of this.slots) {
      const m = slot.monsterId ? this.monsters.get(slot.monsterId) : null;
      if (m) continue;
      if (slot.monsterId) {
        // It fell (and its body has gone): come back later.
        slot.monsterId = null;
        slot.respawnAt = this.time + slot.camp.respawn * (0.8 + this.rand() * 0.4);
      }
      if (this.time >= slot.respawnAt) this.spawnInCamp(slot);
    }
  }

  private spawnInCamp(slot: CampSlot) {
    const camp = slot.camp;
    const total = camp.kinds.reduce((s, [, w]) => s + w, 0);
    let roll = this.rand() * total;
    let kind = camp.kinds[0]![0];
    for (const [k, w] of camp.kinds) {
      roll -= w;
      if (roll <= 0) {
        kind = k;
        break;
      }
    }
    // A spot in the camp a Legend isn't standing on.
    let x = camp.x;
    let z = camp.z;
    for (let i = 0; i < 12; i++) {
      const a = this.rand() * Math.PI * 2;
      const r = this.rand() * camp.r;
      const tx = camp.x + Math.sin(a) * r;
      const tz = camp.z + Math.cos(a) * r;
      if (!this.free(tx, tz, 0.6)) continue;
      if (this.alivePlayers().some((p) => Math.hypot(p.x - tx, p.z - tz) < 4)) continue;
      x = tx;
      z = tz;
      break;
    }
    const level = Math.max(1, camp.level + Math.round((this.rand() * 2 - 1) * WILDS_TUNING.spread));
    const m = this.spawnWild(kind, x, z, level, camp);
    slot.monsterId = m.id;
  }

  /** A wild monster of `level` (its strength at night if it's night now). */
  spawnWild(kind: string, x: number, z: number, level: number, camp: SpawnCamp | null, spawnLeft = 0.9): SimMonster {
    const night = this.isNight();
    const sc = wildsScale(level, night);
    const m = this.spawn(kind, x, z, spawnLeft, { hp: sc.hp, damage: sc.damage });
    m.rotY = this.rand() * Math.PI * 2;
    this.meta.set(m.id, {
      camp,
      level,
      floor: sc.floor,
      home: { x, z },
      taggers: new Set(),
      angryWith: null,
      angryUntil: 0,
      wander: null,
      wanderAt: this.time + 1 + this.rand() * 4,
      night,
    });
    return m;
  }

  levelOf(m: SimMonster): number {
    return this.meta.get(m.id)?.level ?? 1;
  }

  protected override floorOf(m: SimMonster): number {
    return this.meta.get(m.id)?.floor ?? 1;
  }

  /** An apprentice is a real, damageable simulation body, not a client-driven cosmetic pet. */
  addApprentice(owner: SimPlayer, uid: string, hire: ApprenticeState): SimPlayer | null {
    if (!apprenticeActive(hire)) return null;
    this.removeApprentice(owner.id);
    const vitals = apprenticeVitals(hire.rank, hire.xp);
    const stats = createBaseStats();
    stats.hp = vitals.hp;
    stats.defense += hire.rank * 2;
    stats.strength += hire.rank * 3;
    stats.agility += hire.rank;
    const id = hire.id;
    const body = this.addPlayer({
      id, name: apprenticeName(hire, owner.name),
      appearance: DEFAULT_APPEARANCE, classId: apprenticeClassOf(hire.trainer), stats, power: hire.rank * 6,
      level: Math.max(PVP_RULES.minLevel, apprenticeLevel(hire.rank, hire.xp)), deepestFloor: 0,
      skills: new Set(), hp: vitals.hp, maxHp: vitals.hp, mana: 10, maxMana: 10,
    });
    body.x = owner.x + 1;
    body.z = owner.z + 1;
    body.shieldUntil = 0;
    this.apprentices.set(id, { owner: owner.id, uid, hire, nextHit: 0, retaliation: new Map(), focus: null });
    console.info(`[apprentice] spawned ${id} rank=${hire.rank} owner=${uid} hp=${vitals.hp} mobDmg=${vitals.damage} pvpShare=${APPRENTICE_RULES.pvpDamageShare}`);
    return body;
  }

  removeApprentice(ownerId: string) {
    for (const [id, meta] of [...this.apprentices])
      if (meta.owner === ownerId) { this.apprentices.delete(id); this.removePlayer(id); }
  }

  /** Once an aggressor actually hurts the owner, the guard may answer, at restricted PvP damage. */
  markAggressor(victimId: string, attackerId: string) {
    for (const meta of this.apprentices.values())
      if (meta.owner === victimId) {
        meta.retaliation.set(attackerId, this.time + 10);
        meta.focus = { id: attackerId, kind: "legend" };
      }
  }

  private stepApprentices(dt: number) {
    for (const [id, meta] of [...this.apprentices]) {
      const guard = this.players.get(id), owner = this.players.get(meta.owner);
      if (!guard || !owner || !owner.alive || owner.away || !apprenticeActive(meta.hire)) {
        this.apprentices.delete(id);
        this.removePlayer(id);
        continue;
      }
      const home = this.wildsHooks.apprenticeAnchor?.(owner) ?? { x: owner.x, z: owner.z };
      // A hit by the owner tags an explicit focus, and the guard chases it
      // until it dies or escapes the owner's leash. No client-controlled
      // damage/target messages and no independent reward instance.
      let focus: SimMonster | SimPlayer | null = null;
      let legend = false;
      if (meta.focus) {
        if (!isIndoors(owner.x, owner.z) && meta.focus.kind === "monster") {
          const marked = this.monsters.get(meta.focus.id);
          if (marked && marked.hp > 0 && marked.anim !== "dead" && marked.spawnLeft <= 0 &&
              Math.hypot(marked.x - home.x, marked.z - home.z) < 24) focus = marked;
        } else if (!isIndoors(owner.x, owner.z)) {
          const marked = this.players.get(meta.focus.id);
          if (marked && marked.hp > 0 && marked.alive && !marked.away && marked.id !== owner.id &&
              !isIndoors(marked.x, marked.z) &&
              Math.hypot(marked.x - home.x, marked.z - home.z) < 24) {
            focus = marked;
            legend = true;
          }
        }
        if (!focus) meta.focus = null;
      }
      if (!focus) {
        let nearest = 8;
        for (const m of this.monsters.values()) {
          if (m.hp <= 0 || m.anim === "dead" || m.spawnLeft > 0 ||
              Math.hypot(m.x - home.x, m.z - home.z) > 17) continue;
          const d = Math.hypot(guard.x - m.x, guard.z - m.z);
          if (d < nearest) { nearest = d; focus = m; }
        }
      }
      // Monsters nearby are answered automatically; explicit owner hits take
      // precedence. The apprentice never wanders across the entire zone.
      const anchor = focus ?? home;
      const gap = focus ? apprenticeReach(meta.hire.trainer) - .8 : APPRENTICE_RULES.followDistance;
      const dist = Math.hypot(anchor.x - guard.x, anchor.z - guard.z);
      if (dist > APPRENTICE_RULES.teleportDistance) {
        // Teleport only for a separated owner, not to chase a fleeing enemy.
        const to = Math.hypot(home.x - guard.x, home.z - guard.z) > APPRENTICE_RULES.teleportDistance ? home : null;
        if (to) for (let n = 0; n < 16; n++) {
          const angle = n * Math.PI / 8, radius = 1.8 + (n % 2) * .6;
          const nx = to.x + Math.sin(angle) * radius, nz = to.z + Math.cos(angle) * radius;
          if (this.free(nx, nz, 0.35)) { guard.x = nx; guard.z = nz; break; }
        }
        guard.gait = 0;
      } else if (dist > gap + 0.06) {
        const dx = (anchor.x - guard.x) / dist, dz = (anchor.z - guard.z) / dist;
        const step = Math.min(dist - gap, apprenticeVitals(meta.hire.rank).speed * dt);
        let moved = false;
        for (const turn of [0, .35, -.35, .8, -.8, 1.3, -1.3]) {
          const ox = dx * Math.cos(turn) - dz * Math.sin(turn);
          const oz = dx * Math.sin(turn) + dz * Math.cos(turn);
          const nx = guard.x + ox * step, nz = guard.z + oz * step;
          if (!this.free(nx, nz, 0.35)) continue;
          guard.x = nx; guard.z = nz;
          guard.rotY = Math.atan2(ox, oz);
          moved = true; break;
        }
        guard.gait = moved ? 1 : 0;
      } else guard.gait = 0;

      if (!focus || this.time < meta.nextHit ||
          Math.hypot(guard.x - focus.x, guard.z - focus.z) > apprenticeReach(meta.hire.trainer)) continue;
      meta.nextHit = this.time + APPRENTICE_RULES.hitEverySeconds;
      guard.rotY = angleTo(guard.x, guard.z, focus.x, focus.z);
      if (legend) {
        const target = focus as SimPlayer;
        // All open-world PvP safety checks still apply: new player protection,
        // duels/party immunity, spawn shields and much lower damage to Legends.
        if ((meta.retaliation.get(target.id) ?? 0) >= this.time) {
          const raw = apprenticeVitals(meta.hire.rank, meta.hire.xp).damage * APPRENTICE_RULES.pvpDamageShare;
          this.hurtFoe(target, raw, false, guard);
          console.info(`[apprentice:pvp] owner=${meta.uid} cappedRaw=${raw.toFixed(2)} target=${target.id}`);
        }
      } else {
        const power = apprenticeVitals(meta.hire.rank, meta.hire.xp).damage;
        this.strikingGuard = meta;
        const dealt = this.hurtMonster(focus as SimMonster, power, false, owner, 0);
        this.strikingGuard = null;
        if (dealt > 0) console.info(`[apprentice:monster] owner=${meta.uid} credited=${dealt} target=${focus.id}`);
      }
      this.emit({ t: "swing", id, attack: apprenticeAttackId(meta.hire.trainer) });
    }
  }

  /** Sanctuary in the Old Forest/Open Plains heals the caster's living,
   * nearby hired guard as well. Do not heal another owner's guard in PvP. */
  protected override healTargets(p: SimPlayer, target: "self" | "ally" | "area", radius: number): SimPlayer[] {
    const legends = super.healTargets(p, target, radius);
    if (target === "self") return legends;
    const escorts = [...this.apprentices].flatMap(([id, meta]) => {
      const guard = this.players.get(id);
      return meta.owner === p.id && guard && guard.alive && !guard.away && guard.hp < guard.maxHp &&
        Math.hypot(guard.x - p.x, guard.z - p.z) <= radius ? [guard] : [];
    });
    return target === "area" ? [...legends, ...escorts] :
      [...legends, ...escorts].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp).slice(0, 1);
  }

  override partySize() {
    return Math.max(1, super.partySize() - this.apprentices.size);
  }

  /* ---------- Monsters: noticing Legends, leashes, wandering ---------- */

  protected override targetFor(m: SimMonster): { p: SimPlayer; d: number } | null {
    const meta = this.meta.get(m.id);
    if (!meta) return this.nearestPlayer(m.x, m.z);
    if (m.id === this.dragonId) {
      const near = this.nearestPlayer(m.x, m.z);
      return near && near.d < BOSS_REACH ? near : null;
    }
    const fromHome = Math.hypot(m.x - meta.home.x, m.z - meta.home.z);
    if (fromHome > WILDS_TUNING.leash) {
      // Too far from home: give up, go back, and heal on the way.
      meta.angryWith = null;
      return null;
    }
    // Someone who hurt it: it goes after them for a while.
    if (meta.angryWith && this.time < meta.angryUntil) {
      const p = this.players.get(meta.angryWith);
      if (p && p.alive && !p.away && this.time >= p.cloakUntil && !isIndoors(p.x, p.z)) return { p, d: Math.hypot(p.x - m.x, p.z - m.z) };
    }
    const near = this.nearestPlayer(m.x, m.z);
    const aggro = meta.night ? WILDS_TUNING.aggroNight : WILDS_TUNING.aggro;
    if (!near || near.d > aggro) return null;
    if (this.time < near.p.shieldUntil) return null; // just arrived: left alone a moment
    return near;
  }

  protected override idleMonster(m: SimMonster, dt: number) {
    const meta = this.meta.get(m.id);
    if (!meta) {
      m.anim = "idle";
      return;
    }
    if (meta.raid) {
      this.raidHouse(m, meta, meta.raid, dt);
      return;
    }
    const home = meta.home;
    const away = Math.hypot(m.x - home.x, m.z - home.z);
    // Back home: heals as it goes (no wearing a monster down by pulling it to and fro).
    if (away > (meta.camp?.r ?? 6) + 2) {
      m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.2 * dt);
      this.moveMonster(m, angleTo(m.x, m.z, home.x, home.z), m.speed * 0.9, dt);
      m.rotY = angleTo(m.x, m.z, home.x, home.z);
      m.anim = "walk";
      return;
    }
    if (!meta.wander && this.time >= meta.wanderAt) {
      const a = this.rand() * Math.PI * 2;
      const r = this.rand() * (meta.camp?.r ?? 5);
      meta.wander = { x: home.x + Math.sin(a) * r, z: home.z + Math.cos(a) * r };
    }
    if (meta.wander) {
      const d = Math.hypot(meta.wander.x - m.x, meta.wander.z - m.z);
      if (d < 0.4) {
        meta.wander = null;
        meta.wanderAt = this.time + 2 + this.rand() * 5;
        m.anim = "idle";
        return;
      }
      const a = angleTo(m.x, m.z, meta.wander.x, meta.wander.z);
      m.rotY = a;
      this.moveMonster(m, a, m.speed * 0.35, dt);
      m.anim = "walk";
      return;
    }
    m.anim = "idle";
  }

  /** Monsters walk round trees and rocks (sliding along them). */
  override moveMonster(m: SimMonster, angle: number, speed: number, dt: number) {
    const bx = m.x;
    const bz = m.z;
    super.moveMonster(m, angle, speed, dt);
    if (m.id === this.dragonId || this.free(m.x, m.z, m.radius * 0.7)) return;
    const nx = m.x;
    const nz = m.z;
    m.x = bx;
    m.z = bz;
    if (this.free(nx, bz, m.radius * 0.7)) m.x = nx;
    else if (this.free(bx, nz, m.radius * 0.7)) m.z = nz;
    else {
      // Stuck: try going round to one side.
      const side = angle + (this.rand() < 0.5 ? 1.2 : -1.2);
      const sx = bx + Math.sin(side) * speed * dt;
      const sz = bz + Math.cos(side) * speed * dt;
      if (this.free(sx, sz, m.radius * 0.7)) {
        m.x = sx;
        m.z = sz;
      }
    }
  }

  protected override hurtMonster(
    m: SimMonster,
    raw: number,
    crit: boolean,
    by: SimPlayer,
    knockback: number,
    element?: ElementId,
    onHit?: Parameters<DungeonSim["applyHit"]>[1],
  ): number {
    const meta = this.meta.get(m.id);
    if (meta && m.anim !== "dead" && m.spawnLeft <= 0) {
      meta.taggers.add(by.id);
      meta.angryWith = by.id;
      meta.angryUntil = this.time + 8;
    }
    const dealt = super.hurtMonster(m, raw, crit, by, knockback, element, onHit);
    if (dealt > 0) for (const guard of this.apprentices.values()) {
      if (guard.owner === by.id) guard.focus = { id: m.id, kind: "monster" };
    }
    return dealt;
  }

  /* ---------- Raids on houses (housing) ---------- */

  /** A raider: `kind` of `level` near a house, walking up to it (Legends nearby are fought first). */
  spawnRaider(kind: string, level: number, target: RaidTarget): SimMonster | null {
    for (let i = 0; i < 16; i++) {
      const a = this.rand() * Math.PI * 2;
      const r = 11 + this.rand() * 5;
      const x = target.x + Math.sin(a) * r;
      const z = target.z + Math.cos(a) * r;
      if (!this.free(x, z, 0.7)) continue;
      const m = this.spawnWild(kind, x, z, level, null);
      const meta = this.meta.get(m.id)!;
      meta.home = { x: target.x, z: target.z };
      meta.raid = target;
      meta.hitAt = 0;
      return m;
    }
    return null;
  }

  /** Raiders still standing on this house (alive). */
  raidersOf(plotId: string): SimMonster[] {
    const out: SimMonster[] = [];
    for (const [id, meta] of this.meta) {
      if (meta.raid?.plotId !== plotId) continue;
      const m = this.monsters.get(id);
      if (m && m.anim !== "dead") out.push(m);
    }
    return out;
  }

  /** Raiders of this house give up and go (off into the wilds). */
  dismissRaiders(plotId: string) {
    for (const m of this.raidersOf(plotId)) {
      this.monsters.delete(m.id);
      this.meta.delete(m.id);
    }
  }

  private raidHouse(m: SimMonster, meta: WildMeta, t: RaidTarget, dt: number) {
    const d = Math.hypot(m.x - t.x, m.z - t.z);
    const a = angleTo(m.x, m.z, t.x, t.z);
    m.rotY = a;
    if (d > t.reach + m.radius + 0.3) {
      this.moveMonster(m, a, m.speed * 0.8, dt);
      m.anim = "walk";
      return;
    }
    m.anim = "attack";
    if (this.time < (meta.hitAt ?? 0)) return;
    meta.hitAt = this.time + HOUSE_RAIDS.hitEvery * (0.85 + this.rand() * 0.3);
    this.emit({ t: "mattack", id: m.id });
    this.wildsHooks.onHouseHit?.(t.plotId, m);
  }

  /* ---------- Rewards ---------- */

  protected override rewardKill(m: SimMonster, def: MonsterDef) {
    const meta = this.meta.get(m.id);
    if (m.summoned || !meta) return;
    if (m.id === this.dragonId) {
      this.dragonDefeated(m, def, meta);
      return;
    }
    // Those who fought it, and their party nearby.
    const fought = [...meta.taggers].map((id) => this.players.get(id)).filter((p): p is SimPlayer => !!p && p.alive && !p.away);
    const credited = new Set(fought);
    for (const p of this.alivePlayers()) {
      if (credited.has(p) || Math.hypot(p.x - m.x, p.z - m.z) > SHARE_REACH) continue;
      if (fought.some((f) => this.wildsHooks.sameParty?.(f, p))) credited.add(p);
    }
    const sc = wildsScale(meta.level, meta.night);
    const source: LootSource = def.ai === "heavy" || def.ai === "summoner" ? "heavy" : "kill";
    for (const p of credited) {
      const drop = Math.max(1, Math.round(def.nexium * sc.reward * p.fx.nexiumGain));
      p.uncollected += drop;
      this.emit({ t: "loot", amount: drop, x: m.x, z: m.z, id: p.id });
      this.giveLoot(p, source, m.x, m.z, sc.floor);
      const normalXp = wildsKillXp(meta.level, m.kind, p.level, meta.night);
      const killer = this.strikingGuard;
      const split = killer && m.lastHitBy === p.id ? apprenticeXpSplit(normalXp) : null;
      const xp = split ? split.owner : normalXp;
      if (xp) {
        this.emit({ t: "xp", id: p.id, amount: xp });
        this.wildsHooks.onXp?.(p, xp);
      }
      if (killer && split) {
        const escort = this.apprentices.get(killer.hire.id);
        const guard = escort && this.players.get(killer.hire.id);
        if (guard && escort) {
          escort.hire = { ...escort.hire, xp: (escort.hire.xp ?? 0) + split.apprentice };
          guard.level = Math.max(PVP_RULES.minLevel, apprenticeLevel(escort.hire.rank, escort.hire.xp));
          guard.maxHp = apprenticeVitals(escort.hire.rank, escort.hire.xp).hp;
          guard.hp = guard.maxHp;
          this.wildsHooks.onApprenticeXp?.(escort.uid, escort.hire.id, split.apprentice, m.id);
          console.info(`[apprentice:xp] owner=${escort.uid} ownerXP=${split.owner} guardXP=${split.apprentice} level=${guard.level}`);
        }
      }
    }
    this.hooks.onKill?.(m.kind, [...credited]);
    this.wildsHooks.onWildKill?.(m.kind, meta.level, [...credited]);
  }

  /* ---------- Other Legends ---------- */

  protected override foesOf(p: SimPlayer): SimPlayer[] {
    const out: SimPlayer[] = [];
    // No fighting inside a house.
    if (isIndoors(p.x, p.z)) return out;
    const guard = this.apprentices.get(p.id);
    for (const q of this.players.values()) {
      if (q === p || !q.alive || q.away || isIndoors(q.x, q.z)) continue;
      if (guard && (q.id === guard.owner || (guard.retaliation.get(q.id) ?? 0) < this.time)) continue;
      const qGuard = this.apprentices.get(q.id);
      if (qGuard && (qGuard.owner === p.id || guard?.owner === qGuard.owner)) continue;
      if (Math.abs(q.x - p.x) > FOE_REACH || Math.abs(q.z - p.z) > FOE_REACH) continue;
      // A duel or sparring (hooks.pvp) decides first; otherwise allies are left alone.
      const c = this.consent(p, q);
      if (c === "bubble" || (c !== "fight" && c !== "spar" && this.wildsHooks.allies?.(p, q))) continue;
      out.push(q);
    }
    return out;
  }

  protected override hurtFoe(q: SimPlayer, raw: number, crit: boolean, by: SimPlayer, element?: ElementId, opts: Omit<LegendBlow, "element" | "crit"> = {}) {
    if (!q.alive || q.away || !by.alive || isIndoors(q.x, q.z) || isIndoors(by.x, by.z)) return;
    // No bonus PvP from a hired rank. Suppress when the guard has not witnessed aggression.
    const byGuard = this.apprentices.get(by.id);
    if (byGuard && (byGuard.owner === q.id || (byGuard.retaliation.get(q.id) ?? 0) < this.time)) return;
    const c = this.consent(byGuard ? this.players.get(byGuard.owner) ?? by : by, q);
    if (c === "bubble") {
      this.emit({ t: "nullify", id: q.id, x: q.x, z: q.z });
      this.wildsHooks.onPvpBlocked?.(by, q, "duel");
      return;
    }
    if (c === "fight" || c === "spar") {
      // Consented (a duel, or the party sparring): no protections and no karma (canon); the last blow spares.
      this.legendBlow(q, raw, by, { ...opts, element, crit });
      return;
    }
    const guardOwner = byGuard ? this.players.get(byGuard.owner) : null;
    const ally = this.wildsHooks.allies?.(guardOwner ?? by, q);
    const why: PvpBlock | null =
      ally ?? pvpBlock({ uid: guardOwner?.id ?? by.id, level: guardOwner?.level ?? by.level, protectedUntil: 0 }, { uid: q.id, level: q.level, protectedUntil: q.shieldUntil }, this.time);
    if (why) {
      if (why !== "self") {
        this.emit({ t: "nullify", id: q.id, x: q.x, z: q.z });
        this.wildsHooks.onPvpBlocked?.(by, q, why);
      }
      return;
    }
    // The attacker's path passives and buffs count against Legends too (crits already rolled by the caller).
    const dealt = this.legendBlow(q, byGuard ? Math.min(raw, apprenticeVitals(byGuard.hire.rank).damage * APPRENTICE_RULES.pvpDamageShare) : raw, by, { ...opts, element, crit });
    if (dealt <= 0) return;
    if (!byGuard) for (const guard of this.apprentices.values()) {
      if (guard.owner === by.id) {
        guard.focus = { id: q.id, kind: "legend" };
        // An offensive owner hit counts as a valid PvP engagement. A bodyguard
        // may aid them at restricted damage while the fight stays active.
        guard.retaliation.set(q.id, this.time + 30);
      }
    }
    this.wildsHooks.onPvpHit?.(byGuard ? this.players.get(byGuard.owner) ?? by : by, q, dealt);
    if (!q.alive) this.wildsHooks.onPvpKill?.(byGuard ? this.players.get(byGuard.owner) ?? by : by, q);
  }

  protected override sourceName(by: string): string {
    if (by.startsWith("legend:")) return this.players.get(by.slice(7))?.name ?? "another Legend";
    if (by.startsWith("fire:")) return "the flames";
    return super.sourceName(by);
  }

  override bossFoes(m: SimMonster): SimPlayer[] {
    return this.alivePlayers().filter((p) => Math.hypot(p.x - m.x, p.z - m.z) < BOSS_REACH);
  }

  /** Spawn protection: untouchable (by Legends and monsters) for a moment, unless they attack first. */
  shield(p: SimPlayer, seconds = PVP_RULES.spawnProtection) {
    p.shieldUntil = this.time + seconds;
  }

  /* ---------- The dragon (world/events.ts) ---------- */

  spawnDragon(x: number, z: number): SimMonster {
    const level = DRAGON_LEVEL;
    const m = this.spawnWild("sky-tyrant", x, z, level, null, 2);
    // A world boss: tougher with every Legend nearby when it lands.
    const near = this.bossFoes(m).length;
    m.hp = m.maxHp = Math.round(m.maxHp * (1 + 0.6 * Math.max(0, near - 1)));
    m.director = new BossDirector(this, m);
    this.dragonId = m.id;
    this.emit({ t: "shake", amount: 20 });
    return m;
  }

  /** The dragon flies off (not slain in time). */
  dismissDragon() {
    const m = this.dragonId ? this.monsters.get(this.dragonId) : null;
    if (m) this.monsters.delete(m.id);
    this.dragonId = null;
  }

  /** Canon (Dungeon Rewards → Boss Rewards): loot to every Legend present; the killing blow gets a bonus roll. */
  private dragonDefeated(m: SimMonster, def: MonsterDef, meta: WildMeta) {
    const present = this.alivePlayers().filter((p) => Math.hypot(p.x - m.x, p.z - m.z) < PRESENT_REACH);
    const sc = wildsScale(meta.level, meta.night);
    // Each Legend's party luck: the highest Luck among their party present (strangers' Luck doesn't count).
    const luckOf = (p: SimPlayer) => this.partyBossLuck(present.filter((q) => q === p || this.wildsHooks.sameParty?.(p, q)));
    for (const p of present) {
      const drop = Math.max(1, Math.round(def.nexium * sc.reward * p.fx.nexiumGain));
      p.uncollected += drop;
      this.emit({ t: "loot", amount: drop, x: m.x, z: m.z, id: p.id });
      this.giveLoot(p, "boss", m.x, m.z, sc.floor, luckOf(p));
      const xp = wildsKillXp(meta.level, m.kind, p.level, meta.night) * 4;
      this.emit({ t: "xp", id: p.id, amount: xp });
      this.wildsHooks.onXp?.(p, xp);
    }
    const killer = m.lastHitBy ? (this.players.get(m.lastHitBy) ?? null) : null;
    if (killer && killer.alive) {
      const bonus = Math.max(1, Math.round(KILLING_BLOW_BONUS * sc.reward * 4 * (0.5 + this.rand()) * killer.fx.nexiumGain));
      killer.uncollected += bonus;
      this.emit({ t: "loot", amount: bonus, x: m.x, z: m.z, id: killer.id, bonus: true });
      this.giveLoot(killer, "boss", m.x, m.z, sc.floor, luckOf(killer));
    }
    this.emit({ t: "banner", title: `${def.name.split(",")[0]} falls`, sub: killer ? `${killer.name} landed the killing blow` : "The sky is quiet again" });
    this.emit({ t: "shake", amount: 24 });
    this.dragonId = null;
    this.hooks.onKill?.(m.kind, present);
    this.wildsHooks.onWildKill?.(m.kind, meta.level, present);
    this.wildsHooks.onDragonSlain?.(killer, present);
  }

  /* ---------- Falling in the wilds ---------- */

  /** What a fallen Legend drops (canon: a random selection of carried items, a portion of carried Nexium). */
  splitDrop(p: SimPlayer): { nexium: number; items: SimPlayer["loot"]; keptNexium: number; keptItems: SimPlayer["loot"] } {
    const held = p.fallen ?? { uncollected: p.uncollected, loot: p.loot };
    const nexium = Math.floor(held.uncollected * DEATH_DROP.nexiumShare);
    const items: SimPlayer["loot"] = [];
    const keptItems: SimPlayer["loot"] = [];
    // Bound finds (Power Shards, skill fragments, skill cores) never fall into another Legend's hands.
    const bound = (it: SimPlayer["loot"][number]) => it.kind === "shard" || it.kind === "fragment" || (it.kind === "book" && isBoundBook(it.skill));
    for (const it of held.loot) (!bound(it) && this.rand() < DEATH_DROP.itemChance ? items : keptItems).push(it);
    const loose = keptItems.filter((it) => !bound(it));
    if (!items.length && loose.length) {
      const pick = loose[Math.floor(this.rand() * loose.length)]!;
      keptItems.splice(keptItems.indexOf(pick), 1);
      items.push(pick);
    }
    return { nexium, items, keptNexium: held.uncollected - nexium, keptItems };
  }
}

/** Every wild kind's def is real (a typo in a camp would spawn the default monster). */
export function checkCamps(): string[] {
  const bad: string[] = [];
  for (const zone of ["forest", "plains"] as const)
    for (const c of wildsLayout(zone).camps) for (const [k] of c.kinds) if (!MONSTERS[k] || monsterDef(k).kind !== k) bad.push(`${zone}/${c.id}: ${k}`);
  return bad;
}
