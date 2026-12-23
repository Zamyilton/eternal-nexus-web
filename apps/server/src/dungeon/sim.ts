// The Terra dungeon fight, as a plain simulation: no networking, no database.
// TerraRoom feeds it player input and mirrors its state to clients; tests can
// run it directly (see dungeon.test.ts).
//
// Everything that decides an outcome happens here, on the server: hits,
// damage, deaths, drops, floor clears. Built for several Legends in one floor
// (Phase 4 parties): monsters chase the nearest Legend, drops go to every
// Legend still standing (on a shared floor, the killing blow's party), and a
// boss's killing blow earns a bonus.

import {
  BASIC_ATTACKS,
  CLEAR_HEAL,
  DODGE,
  ITEMS,
  MATERIALS,
  MONSTERS,
  MONSTER_FX,
  PLAYER_COMBAT,
  HEALING_BY_CLASS,
  SKILL_COMBAT,
  disintegrationManaCost,
  disintegrationManaPower,
  SKILLS,
  bandOf,
  bookName,
  bookRarity,
  rollSkillDrop,
  rollFragment,
  fragmentName,
  STATUS_BOSS_SHARE,
  masteryPerHit,
  skillForClass,
  type ElementId,
  type HitEffects,
  arenaFor,
  arenaWalkable,
  blocksShot,
  clampToArena,
  attackSpeedOf,
  bossXp,
  clearXp,
  contributionFactor,
  critChance,
  damageMultiplier,
  damageTakenMultiplier,
  discoveryXp,
  dodgeChanceOf,
  floorAward,
  floorPlan,
  nightPlan,
  NIGHT_BONUS,
  gearName,
  hiddenLootOf,
  isCheckpointFloor,
  killShare,
  killXp,
  manaCostOf,
  manaRegenOf,
  monsterDef,
  moveSpeedOf,
  nexiumGainOf,
  rarityLuckOf,
  rollLoot,
  trapReductionOf,
  type AppearanceRecipe,
  type Build,
  type DropView,
  type LootDrop,
  type LootSource,
  type Arena,
  type AttackDef,
  type SkillCombat,
  type ClassId,
  type CombatEvent,
  type DodgeKind,
  type FloorPlan,
  type MonsterDef,
  type MonsterKind,
  type PoolSpec,
  type StatBlock,
  pathMods,
  type PathChoice,
  type PathMods,
  AIM_ASSIST,
  ELEMENT_RESIST,
  HIT_FEEL,
  MANA_RULES,
  PVP_RULES,
  REACTIONS,
  assistAim,
  bossLuckOf,
  hitStopMs,
  knockbackOf,
  resists,
  staggers,
  weightOf,
  type AimTarget,
  type ReactionKind,
  POWERS,
  POWER_OF_BOSS,
  SHARD_DROP,
  skillLevel,
  skillLevelBonus,
  skillUseWeight,
  TIER_INDEX,
} from "@eternal-nexus/shared";
import { BossDirector, hasBossScript } from "./bosses";

const TAU = Math.PI * 2;

/**
 * How a party changes the fight (placeholders; docs/decisions.md). Each Legend
 * past the first adds this share of a monster's health, of a boss's health,
 * and of each wave's monsters.
 */
/**
 * Party might: every Legend past the first makes the floor harder (monster
 * HP, boss HP, how many come, how hard they hit) and pays every member more
 * (Nexium from kills and chests, and a better tilt towards rare finds).
 */
/** A first kill of a new monster type pays this many times its kill XP (canon: first-kill bonuses). */
export const FIRST_KILL_XP = 3;
/** Canon First Blood: "a permanent x1.2 XP bonus for that dungeon or boss type going forward". */
export const FIRST_BLOOD_XP = 1.2;

export const PARTY_SCALING = {
  monsterHp: 0.5,
  bossHp: 0.6,
  monsterCount: 0.35,
  maxWave: 14,
  damage: 0.1,
  nexium: 0.08,
  rarityTilt: 0.05,
} as const;

/** What a party of `size` does to a floor, for the floor banner and the sim. */
export function partyMight(size: number) {
  const extra = Math.max(0, Math.min(4, size - 1));
  return {
    extra,
    hp: PARTY_SCALING.monsterHp * extra,
    damage: PARTY_SCALING.damage * extra,
    count: PARTY_SCALING.monsterCount * extra,
    nexium: 1 + PARTY_SCALING.nexium * extra,
    rarityTilt: PARTY_SCALING.rarityTilt * extra,
  };
}
/** The Warden's leap: telegraph time (seconds) and the circle it lands in (metres). */
const SLAM_TIME = 1.3;
const SLAM_RADIUS = 2.8;

/** What a Legend's stats do in the fight (growth/statMath.ts), worked out once per change of stats. */
export interface StatEffects {
  attackSpeed: number;
  dodge: number;
  manaCost: number;
  manaRegen: number;
  moveSpeed: number;
  trapReduction: number;
  nexiumGain: number;
  hiddenLoot: number;
  rarityTilt: number;
}

export function statEffects(stats: StatBlock): StatEffects {
  return {
    attackSpeed: attackSpeedOf(stats),
    dodge: dodgeChanceOf(stats),
    manaCost: manaCostOf(stats),
    manaRegen: manaRegenOf(stats),
    moveSpeed: moveSpeedOf(stats),
    trapReduction: trapReductionOf(stats),
    nexiumGain: nexiumGainOf(stats),
    hiddenLoot: hiddenLootOf(stats),
    rarityTilt: rarityLuckOf(stats),
  };
}

/** Stat effects with the path's passives folded in (Nexium found, dodge). */
export function effectsWith(stats: StatBlock, mods: PathMods): StatEffects {
  const fx = statEffects(stats);
  fx.nexiumGain *= mods.nexium;
  fx.dodge = Math.min(0.5, fx.dodge + mods.dodge);
  return fx;
}

/** A buff's numbers (combat.ts SkillEffect "buff"), already scaled by the caster's path. */
export interface SimBuff {
  damage: number;
  taken: number;
  crit: number;
  speed: number;
  spell: number;
}

export interface SimPlayer {
  id: string;
  name: string;
  classId: ClassId;
  appearance: AppearanceRecipe;
  /** Stats with gear. */
  stats: StatBlock;
  /** The weapon's power (extra damage, percent). */
  power: number;
  level: number;
  /** Deepest floor this Legend has ever cleared (for the first-clear bonus). */
  deepestFloor: number;
  fx: StatEffects;
  /** Kill XP earned on this floor, awarded when it's cleared (lost if they fall first). */
  xpPending: number;
  /** Damage taken on this floor (counts towards a party member's share of the work). */
  floorTaken: number;
  /** Loot found this run, not yet banked. Lost on death. */
  loot: LootDrop[];
  /** Monster kinds this Legend has defeated before (the bestiary), when the room tracks it; and kinds first defeated now, to save. */
  bestiary?: Set<string>;
  /** Bosses whose first server-wide fall this Legend shared (canon First Blood: ×1.2 XP on their floors). */
  firstBlood?: Set<string>;
  /** Canon's Grace of the Boundless: other classes' skills may be used (once learned). */
  grace?: boolean;
  /** Skill levels (skillLevels.ts), when the room tracks them: saved uses, and uses since, to save. */
  skillUses?: Record<string, number>;
  usesPending?: Record<string, number>;
  newKinds?: string[];
  skills: Set<string>;
  x: number;
  z: number;
  y: number;
  rotY: number;
  gait: 0 | 1 | 2;
  air: boolean;
  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  alive: boolean;
  /** Disconnected, keeping their place for a while (party runs): monsters ignore them and they can't be hurt. */
  away: boolean;
  /** Nexium earned this run, not yet banked. Lost on death. */
  uncollected: number;
  /** What a fallen Legend had uncollected, held while a Revival Charm could still bring it back (null otherwise). */
  fallen: { at: number; uncollected: number; loot: LootDrop[]; xpPending: number } | null;
  /** Used this run's Revival Charm. */
  revived: boolean;
  /** Damage dealt to monsters this run, and on the current floor (with kills), for the party's panel and floor summary. */
  damage: number;
  floorDamage: number;
  floorKills: number;
  invulnerableUntil: number;
  /** Spawn protection (the wilds): untouchable until then, unless they attack first. */
  shieldUntil: number;
  guardUntil: number;
  guardReduction: number;
  wardUntil: number;
  wardLeft: number;
  /** Parry: the next blow before this time is turned aside and answered. */
  parryUntil: number;
  parryCounter: number;
  parryStun: number;
  /** Hidden from monsters until then (Smoke Bomb). */
  cloakUntil: number;
  /** The light orb is on (others see it). */
  light: boolean;
  /** Elemental mastery earned this run and not yet saved (the room saves it: magic.ts). */
  masteryPending: Partial<Record<ElementId, number>>;
  readyAt: Map<string, number>;
  /** The subclass and branch passives (paths.ts). */
  mods: PathMods;
  /** What their home does for them (housing/decor.ts homeMods): mana regen and Nexium found. */
  home: { regen: number; nexium: number };
  /** A buff (Berserker Rage, Blessing of Strength…) until then. */
  buffUntil: number;
  buff: SimBuff;
  /** How the buff shows (an aura). */
  buffLook: string;
  /** Elemental affinities (Mages): their own elements hurt them less (magic.ts RESISTS). */
  affinities: ElementId[];
  /** Conditions other Legends' spells left (duels, sparring, PvP) and when they last fought (mana). */
  status: LegendStatus;
}

/** A Legend's own conditions and fight timer (decisions.md "Elements", "Mana"). */
export interface LegendStatus {
  /** In a fight until then (sim time): mana comes back at MANA_RULES.combatShare. */
  combatUntil: number;
  soakedUntil: number;
  burnUntil: number;
  burnDps: number;
  burnBy: string | null;
  burnTickAt: number;
  /** Deals gloomFactor of their damage until then. */
  gloomUntil: number;
  gloomFactor: number;
  /** Takes radiantFactor damage until then. */
  radiantUntil: number;
  radiantFactor: number;
}

export const freshStatus = (): LegendStatus => ({
  combatUntil: 0,
  soakedUntil: 0,
  burnUntil: 0,
  burnDps: 0,
  burnBy: null,
  burnTickAt: 0,
  gloomUntil: 0,
  gloomFactor: 1,
  radiantUntil: 0,
  radiantFactor: 1,
});

export type MonsterAnim = "spawn" | "idle" | "walk" | "run" | "attack" | "dead";

interface BossBrain {
  phase: 1 | 2;
  act: "idle" | "ring" | "spiral" | "summon" | "slam";
  actT: number;
  sub: number;
  n: number;
  spin: number;
  ox: number;
  oz: number;
  tx: number;
  tz: number;
}

export interface SimMonster {
  id: string;
  kind: MonsterKind;
  x: number;
  z: number;
  y: number;
  rotY: number;
  hp: number;
  maxHp: number;
  damage: number;
  radius: number;
  speed: number;
  anim: MonsterAnim;
  /** Seconds left rising from the floor (can't act or be hurt). */
  spawnLeft: number;
  /** Seconds left in the death animation before removal. */
  deadLeft: number;
  rootedUntil: number;
  /** Conditions from Legends' skills (combat.ts HitEffects). */
  burnUntil: number;
  burnDps: number;
  burnBy: string | null;
  burnTickAt: number;
  slowUntil: number;
  slowFactor: number;
  frozenUntil: number;
  stunUntil: number;
  /** Knockback velocity. */
  kx: number;
  kz: number;
  t: number;
  cd: number;
  state: "move" | "wind" | "charge" | "slam" | "aim" | "rest";
  stateT: number;
  dir: number;
  contactReadyAt: number;
  chargeHit: Set<string>;
  markId: string | null;
  boss: BossBrain | null;
  /** Legend who last hit it (for the killing blow bonus). */
  lastHitBy: string | null;
  /** Can't be hurt (a boss behind its anchors' shield). */
  shielded: boolean;
  /** Cursed: deals `weakenFactor` of its damage until then. */
  weakenUntil: number;
  weakenFactor: number;
  /** Exposed: takes `exposeFactor` damage until then. */
  exposeUntil: number;
  exposeFactor: number;
  /** Taunted: goes after this Legend until then. */
  tauntBy: string | null;
  tauntUntil: number;
  /** Script of a Phase 3b boss (bosses.ts). */
  director: BossDirector | null;
  /** The boss this monster belongs to (anchors, a boss's split copies). */
  ownerId: string | null;
  /** Raised by a summoner or boss: drops nothing (no farming a summoner). */
  summoned: boolean;
  /** Elements' marks (magic.ts): soaked, radiant (with exposeFactor), in gloom (with weakenFactor). */
  soakUntil: number;
  radiantUntil: number;
  gloomUntil: number;
  /** Staggered until then (hitFeel.ts), and a boss's recent blows (time, share × poise) and when it can be staggered again. */
  staggerUntil: number;
  poiseLog: Array<[number, number]>;
  staggerImmuneUntil: number;
}

export interface SimShot {
  id: string;
  from: "player" | "monster";
  ownerId: string;
  /** Monster kind that fired it ("legend" for Legends' shots). */
  ownerKind: string;
  kind: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  damage: number;
  crit: boolean;
  rangeLeft: number;
  pierce: boolean;
  knockback: number;
  hit: Set<string>;
  /** Legends' spells: the element (mastery), what a hit does, and a burst where it lands. */
  element?: ElementId;
  onHit?: HitEffects;
  burst?: { radius: number; share: number };
  /** Heals the owner for this share of what it dealt (Dusk Bolt). */
  lifesteal?: number;
  /** How hard it staggers (hitFeel.ts; 1 if absent). */
  poise?: number;
}

/** A Legend's lasting area spell or gadget field (Inferno, Blizzard, Thunderstorm, Caltrops, Smoke Bomb). */
export interface SimField {
  id: string;
  ownerId: string;
  look: string;
  element?: ElementId;
  x: number;
  z: number;
  r: number;
  left: number;
  seconds: number;
  tick: number;
  nextTick: number;
  damage: number;
  mode: "all" | "strike";
  onHit?: HitEffects;
  /** Draws monsters inside towards the middle (metres a second). */
  pull?: number;
}

/** Terraform's stone wall: monsters can't pass it, their shots break on it. */
export interface SimWall {
  id: string;
  x: number;
  z: number;
  /** Direction the wall runs along (radians). */
  angle: number;
  len: number;
  thick: number;
  left: number;
  /** How it's drawn: stone (Terraform) or wood (a barricade). */
  look: string;
}

/** A Clockwork Turret. */
export interface SimTurret {
  id: string;
  ownerId: string;
  x: number;
  z: number;
  rotY: number;
  left: number;
  interval: number;
  next: number;
  damage: number;
  range: number;
  critBonus: number;
  onHit?: HitEffects;
  /** How it's drawn: turret, drone, arc, battery. */
  look: string;
}

/**
 * A telegraph (where an enemy attack is about to land) or, with `hazard`, a
 * zone that hurts while you stand in it (pools, spinning beams).
 *  circle: within r of (x, z)          line: from (x, z) along `angle`, `len` long, `width` wide
 *  cone:   within r, `arc` wide        ring: between `inner` and r
 *  safe:   a safe circle (everything outside every safe circle is hit)
 *  room:   the whole floor (drawn under safe circles)
 */
export type MarkShape = "circle" | "line" | "cone" | "ring" | "safe" | "room";

export interface SimMark {
  id: string;
  shape: MarkShape;
  x: number;
  z: number;
  r: number;
  len: number;
  width: number;
  angle: number;
  /** Cone width (radians). */
  arc: number;
  /** Ring inner radius. */
  inner: number;
  duration: number;
  left: number;
  /** Boss attacks are drawn bigger and redder. */
  heavy: boolean;
  /** A lasting zone that hurts, rather than a warning. */
  hazard: boolean;
}

/** A lasting zone that hurts while you stand in it (fire, bile, a spinning beam). */
interface SimHazard {
  markId: string;
  /** Damage per second. */
  dps: number;
  until: number;
  by: string;
  /** Spinning beams: turn speed (radians per second) and the monster they come from. */
  turn: number;
  anchorId: string | null;
}

/** An attack that lands when its telegraph runs out. */
interface Pending {
  at: number;
  markIds: string[];
  run: () => void;
}

export interface SimTrap {
  id: string;
  ownerId: string;
  x: number;
  z: number;
  r: number;
  damage: number;
  root: number;
  left: number;
  /** Sets off a blast that hurts and holds everything within this radius (Powder Keg). */
  blast?: number;
}

export interface SimChest {
  id: string;
  x: number;
  z: number;
  gold: boolean;
  nexium: number;
  opened: boolean;
}

/** "sealed": floor 100, the Architect's door (no monsters, no way on). */
export type Phase = "intro" | "fight" | "cleared" | "sealed";

export interface SimHooks {
  /** A Legend fell; their uncollected rewards are already zeroed. */
  onFell?(player: SimPlayer, lost: number): void;
  /** The party arrived on a checkpoint floor (bank and save). */
  onCheckpoint?(floor: number): void;
  /** Private message for one Legend (cooldowns). */
  onCooldown?(playerId: string, id: string, seconds: number): void;
  /** A monster died to the Legends (summoned ones don't count); `credited` are those standing (daily missions). */
  onKill?(kind: MonsterKind, credited: SimPlayer[]): void;
  /** The floor was cleared (its boss fell, on a boss floor); `standing` are the Legends still up. */
  onFloorCleared?(boss: boolean, standing: SimPlayer[]): void;
  /** Chests were opened; everyone standing shares them. */
  onChest?(count: number, credited: SimPlayer[]): void;
  /** A floor was cleared: each standing Legend's XP for it (the room saves it). */
  onFloorXp?(awards: FloorXpAward[]): void;
  /** Whether it's night in the game clock (asked as each floor begins: stronger monsters, richer rewards). */
  isNight?(): boolean;
  /** Something fiery (the dragon's breath) hit the ground here: the wilds set it alight. */
  onScorch?(x: number, z: number, r: number): void;
  /** A skill was used (rank trials count them). */
  onSkillUsed?(p: SimPlayer, skillId: string): void;
  /** A Legend stunned, froze, rooted or taunted a monster. */
  onControl?(p: SimPlayer, m: SimMonster): void;
  /** A Legend left any condition on a monster (burning, slowed, frozen, stunned, rooted, cursed, taunted). */
  onAfflict?(p: SimPlayer, m: SimMonster): void;
  /** A Legend landed a critical hit. */
  onCrit?(p: SimPlayer): void;
  /** A Legend's guard, shield, ward or parry turned a blow aside. */
  onBlock?(p: SimPlayer): void;
  /** The simulation moved a Legend (a dash): the room tells their client. */
  onMoved?(p: SimPlayer): void;
  /**
   * A blow from `attacker` would fell `p`: true spares them on 1 HP instead
   * (a duel's last blow, pvp/duels.ts).
   */
  spare?(p: SimPlayer, attacker: SimPlayer): boolean;
  /**
   * Consent between two Legends (pvp/duels.ts, party sparring): "fight" while
   * they duel, "spar" while their party spars (blows land, nothing at stake),
   * "bubble" when either is in a duel with someone else (nothing gets in).
   */
  pvp?(a: SimPlayer, b: SimPlayer): PvpConsent;
  /** A Legend was shoved by a blow (the room allows their client the extra distance). */
  onPushed?(p: SimPlayer, distance: number): void;
  /** Wind met fire here (the wilds spread the flames on the ground). */
  onWindFire?(x: number, z: number, r: number): void;
  /** The Terra floors (the Eternium Ingot drops only there, from floor 50). */
  terra?: boolean;
  /** Skill Books, Scrolls and skill cores can drop (skillBooks.ts); rooms turn it on, balance sims leave it off. */
  skillDrops?: boolean;
  /** A dungeon boss fell: who struck the killing blow and who stood there (Legendary Skills, First Blood). */
  onBossDown?(kind: MonsterKind, killer: SimPlayer | undefined, present: SimPlayer[]): void;
  /**
   * Shared floors: which group (a party, or a lone Legend) a Legend belongs to.
   * A monster's drops and kill XP go to the killing blow's group (canon:
   * rivalry and stolen kills); without it, everyone on the floor is one group.
   */
  groupOf?(p: SimPlayer): string;
}

export type PvpConsent = "fight" | "spar" | "bubble" | null;

/** What a blow on a Legend carries (the element, a crit, the attacker's spell's conditions, a push). */
export interface LegendBlow {
  element?: ElementId;
  crit?: boolean;
  onHit?: HitEffects;
  knockback?: number;
}

/** A monster's conditions as MONSTER_FX bits (the client tints and decorates it). */
export function monsterFx(time: number, m: SimMonster): number {
  return (
    (time < m.burnUntil ? MONSTER_FX.burning : 0) |
    (time < m.slowUntil ? MONSTER_FX.slowed : 0) |
    (time < m.frozenUntil ? MONSTER_FX.frozen : 0) |
    (time < m.stunUntil ? MONSTER_FX.stunned : 0) |
    (time < m.rootedUntil ? MONSTER_FX.rooted : 0) |
    (time < m.soakUntil ? MONSTER_FX.soaked : 0) |
    (time < m.radiantUntil ? MONSTER_FX.radiant : 0) |
    (time < m.gloomUntil ? MONSTER_FX.gloom : 0) |
    (time < m.staggerUntil ? MONSTER_FX.staggered : 0)
  );
}

/** A Legend's conditions from other Legends' spells, as MONSTER_FX bits. */
export function legendFx(time: number, p: SimPlayer): number {
  const st = p.status;
  return (
    (time < st.burnUntil ? MONSTER_FX.burning : 0) |
    (time < st.soakedUntil ? MONSTER_FX.soaked : 0) |
    (time < st.radiantUntil ? MONSTER_FX.radiant : 0) |
    (time < st.gloomUntil ? MONSTER_FX.gloom : 0)
  );
}

export interface FloorXpAward {
  player: SimPlayer;
  xp: number;
  floor: number;
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const angleTo = (fromX: number, fromZ: number, toX: number, toZ: number) => Math.atan2(toX - fromX, toZ - fromZ);
const dirX = (a: number) => Math.sin(a);
const dirZ = (a: number) => Math.cos(a);
const angleDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** The element of a monster's or the world's blow on a Legend, from its source ("fire:…", a dragon's breath). */
function elementOfSource(by: string): ElementId | undefined {
  if (by.startsWith("fire:") || by.endsWith(":breath")) return "fire";
  return undefined;
}

/** How far a skill reaches, for aim assist (0: it isn't aimed at anyone). */
function skillReach(e: SkillCombat["effect"]): number {
  switch (e.kind) {
    case "attack":
      return e.attack.shape.range;
    case "chain":
      return e.range;
    case "line":
      return e.len;
    case "zone":
    case "wall":
      return e.castRange;
    case "dash":
      return e.distance + (e.land?.radius ?? 0);
    default:
      return 0;
  }
}

export class DungeonSim {
  floor = 0;
  plan!: FloorPlan;
  /** This floor began at night (world/sky.ts NIGHT_BONUS). */
  night = false;
  arena!: Arena;
  phase: Phase = "intro";
  phaseT = 0;
  wave = 0;
  exitOpen = false;
  bossId: string | null = null;
  time = 0;
  readonly players = new Map<string, SimPlayer>();
  readonly monsters = new Map<string, SimMonster>();
  readonly shots = new Map<string, SimShot>();
  readonly marks = new Map<string, SimMark>();
  readonly traps = new Map<string, SimTrap>();
  readonly chests = new Map<string, SimChest>();
  readonly hazards = new Map<string, SimHazard>();
  readonly fields = new Map<string, SimField>();
  readonly walls = new Map<string, SimWall>();
  readonly turrets = new Map<string, SimTurret>();
  private pending: Pending[] = [];
  /** When each Legend last took a hazard tick. */
  private hazardTickAt = new Map<string, number>();
  private trapsAt = 0;
  events: CombatEvent[] = [];
  private seq = 0;
  private waveDelay = 0;
  readonly rand: () => number;
  /** Floors, waves and spike traps run (Terra); the wilds turn them off and spawn their own monsters. */
  protected floors = true;

  constructor(
    protected hooks: SimHooks = {},
    seed = Date.now(),
  ) {
    this.rand = rng(seed);
  }

  id(prefix: string) {
    return `${prefix}${++this.seq}`;
  }

  /* ---------- Floors ---------- */

  startFloor(floor: number) {
    this.floor = floor;
    // Night in the wilds: decided as the floor begins, so a fight never changes strength halfway.
    this.night = !!this.hooks.isNight?.();
    this.plan = this.night ? nightPlan(floorPlan(floor)) : floorPlan(floor);
    this.arena = arenaFor(floor);
    this.phase = this.plan.sealed ? "sealed" : "intro";
    this.phaseT = this.plan.boss ? 2.4 : 1.6;
    this.wave = 0;
    this.exitOpen = false;
    this.bossId = null;
    this.waveDelay = 0;
    this.monsters.clear();
    this.shots.clear();
    this.marks.clear();
    this.traps.clear();
    this.chests.clear();
    this.hazards.clear();
    this.fields.clear();
    this.walls.clear();
    this.turrets.clear();
    this.pending = [];
    this.trapsAt = this.plan.traps.every > 0 ? 4 : Infinity;
    let i = 0;
    for (const p of this.players.values()) {
      this.placeAtStart(p, i++);
      p.floorDamage = 0;
      p.floorKills = 0;
    }
    this.emit({
      t: "banner",
      title: this.plan.sealed ? `Floor ${floor}` : this.plan.boss ? monsterDef(this.plan.boss).name : `Floor ${floor}`,
      sub: this.plan.sealed
        ? "The sealed door · Checkpoint"
        : this.plan.boss
          ? `Floor ${floor} · ${this.plan.tier} · Checkpoint`
          : `${this.plan.tier} · ${this.plan.band.name} · ${this.plan.intro}`,
      ...(this.floorNote() ? { note: this.floorNote()! } : {}),
    });
    if (isCheckpointFloor(floor)) this.hooks.onCheckpoint?.(floor);
  }

  /** The floor banner's note: night, and what the party's size does to the floor. */
  /** Party might for this floor: Terra only (a wilds zone holds strangers, not a party). */
  protected might() {
    return partyMight(this.floors ? this.partySize() : 1);
  }

  private floorNote(): string | null {
    if (this.plan.sealed) return null;
    const notes: string[] = [];
    if (this.night) notes.push("Night: the monsters are stronger, the rewards richer");
    const might = this.might();
    if (might.extra > 0)
      notes.push(
        `Party of ${might.extra + 1}: monsters +${Math.round(might.hp * 100)}% HP, hit +${Math.round(might.damage * 100)}% harder · ` +
          `everyone's Nexium +${Math.round((might.nexium - 1) * 100)}%, rarer finds`,
      );
    return notes.length ? notes.join(" · ") : null;
  }

  private placeAtStart(p: SimPlayer, index: number) {
    const s = this.arena.start;
    p.x = s.x + ((index % 3) - 1) * 1.2;
    p.z = s.z - Math.floor(index / 3) * 1.2;
    p.y = 0;
    p.rotY = s.rotY;
    p.air = false;
    p.gait = 0;
  }

  canDescend() {
    return this.phase === "cleared";
  }

  /** Leaving (and banking) is allowed only when the floor has no living monsters. */
  canLeave() {
    return this.phase === "cleared" || this.phase === "sealed";
  }

  /* ---------- Players ---------- */

  addPlayer(
    input: Omit<
      SimPlayer,
      | "x"
      | "z"
      | "y"
      | "rotY"
      | "gait"
      | "air"
      | "alive"
      | "uncollected"
      | "fallen"
      | "revived"
      | "invulnerableUntil"
      | "shieldUntil"
      | "guardUntil"
      | "guardReduction"
      | "wardUntil"
      | "wardLeft"
      | "parryUntil"
      | "parryCounter"
      | "parryStun"
      | "cloakUntil"
      | "light"
      | "masteryPending"
      | "readyAt"
      | "away"
      | "damage"
      | "floorDamage"
      | "floorKills"
      | "fx"
      | "xpPending"
      | "floorTaken"
      | "loot"
      | "level"
      | "deepestFloor"
      | "power"
      | "mods"
      | "home"
      | "buffUntil"
      | "buff"
      | "buffLook"
      | "affinities"
      | "status"
    > &
      Partial<Pick<SimPlayer, "level" | "deepestFloor" | "power" | "affinities">> & { path?: PathChoice },
  ) {
    const { path, ...rest } = input;
    const mods = pathMods(path ?? {});
    const p: SimPlayer = {
      level: 1,
      deepestFloor: 0,
      power: 0,
      affinities: [],
      ...rest,
      status: freshStatus(),
      fx: effectsWith(input.stats, mods),
      mods,
      home: { regen: 1, nexium: 1 },
      buffUntil: 0,
      buff: { damage: 0, taken: 0, crit: 0, speed: 0, spell: 0 },
      buffLook: "",
      xpPending: 0,
      floorTaken: 0,
      loot: [],
      x: 0,
      z: 0,
      y: 0,
      rotY: Math.PI,
      gait: 0,
      air: false,
      alive: true,
      away: false,
      uncollected: 0,
      fallen: null,
      revived: false,
      damage: 0,
      floorDamage: 0,
      floorKills: 0,
      invulnerableUntil: 0,
      shieldUntil: 0,
      guardUntil: 0,
      guardReduction: 0,
      wardUntil: 0,
      wardLeft: 0,
      parryUntil: 0,
      parryCounter: 0,
      parryStun: 0,
      cloakUntil: 0,
      light: false,
      masteryPending: {},
      readyAt: new Map(),
    };
    this.players.set(p.id, p);
    if (this.arena) this.placeAtStart(p, this.players.size - 1);
    return p;
  }

  removePlayer(id: string) {
    this.players.delete(id);
  }

  /** New stats (points placed, a level gained): max HP and mana follow, keeping the same share filled. */
  setBuild(playerId: string, build: Build, vitals: { hp: number; mana: number }, level?: number) {
    const p = this.players.get(playerId);
    if (!p) return;
    const hpShare = p.maxHp > 0 ? p.hp / p.maxHp : 1;
    const manaShare = p.maxMana > 0 ? p.mana / p.maxMana : 1;
    p.stats = build.stats;
    p.power = build.power;
    p.fx = this.effectsOf(build.stats, p);
    p.maxHp = vitals.hp;
    p.maxMana = vitals.mana;
    if (p.alive) {
      p.hp = Math.max(1, Math.round(vitals.hp * hpShare));
      p.mana = vitals.mana * manaShare;
    }
    if (level !== undefined) p.level = level;
  }

  /** A path chosen (or changed by the owner): its passives apply from now on. */
  setPath(playerId: string, path: PathChoice) {
    const p = this.players.get(playerId);
    if (!p) return;
    p.mods = pathMods(path);
    p.fx = this.effectsOf(p.stats, p);
  }

  /** What their home does for them (well fed, a trophy room) from now on. */
  setHome(playerId: string, home: { regen: number; nexium: number }) {
    const p = this.players.get(playerId);
    if (!p) return;
    p.home = home;
    p.fx = this.effectsOf(p.stats, p);
  }

  private effectsOf(stats: StatBlock, p: Pick<SimPlayer, "mods" | "home">): StatEffects {
    const fx = effectsWith(stats, p.mods);
    fx.manaRegen *= p.home.regen;
    fx.nexiumGain *= p.home.nexium;
    return fx;
  }

  /** The level-up moment: HP and mana refilled, and everyone sees it. */
  levelUp(playerId: string, level: number) {
    const p = this.players.get(playerId);
    if (!p) return;
    p.level = level;
    if (p.alive) {
      p.hp = p.maxHp;
      p.mana = p.maxMana;
    }
    this.emit({ t: "levelup", id: p.id, level });
  }

  walkable(x: number, z: number, radius = PLAYER_COMBAT.radius - 0.15) {
    return arenaWalkable(this.arena, x, z, radius);
  }

  /** Legends standing and connected (an away Legend is out of the fight until they rejoin). */
  alivePlayers() {
    return [...this.players.values()].filter((p) => p.alive && !p.away);
  }

  /** The Legend's group on a shared floor ("" when the floor holds one party). */
  groupOf(p: SimPlayer): string {
    return this.hooks.groupOf?.(p) ?? "";
  }

  /** Standing Legends in the same group as this one (themselves included). */
  teamOf(p: SimPlayer): SimPlayer[] {
    const g = this.groupOf(p);
    return this.alivePlayers().filter((q) => this.groupOf(q) === g);
  }

  /** Who a kill pays: the killing blow's group if they're standing, else everyone standing. */
  creditFor(m: SimMonster): SimPlayer[] {
    const killer = m.lastHitBy ? this.players.get(m.lastHitBy) : undefined;
    return killer?.alive && !killer.away ? this.teamOf(killer) : this.alivePlayers();
  }

  /** Legends in the fight (standing, fallen, but not away): monster health and numbers scale with it. */
  partySize() {
    return Math.max(1, [...this.players.values()].filter((p) => !p.away).length);
  }

  nearestPlayer(x: number, z: number) {
    let best: SimPlayer | null = null;
    let bestD = Infinity;
    for (const p of this.players.values()) {
      if (!p.alive || p.away || this.time < p.cloakUntil) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best ? { p: best, d: bestD } : null;
  }

  private ready(p: SimPlayer, key: string) {
    return (p.readyAt.get(key) ?? 0) <= this.time;
  }

  /** A speed buff (Gold Rush) makes attacks and skills ready sooner. */
  private haste(p: SimPlayer) {
    return p.fx.attackSpeed * (this.time < p.buffUntil ? 1 + p.buff.speed : 1);
  }

  /** Critical chance: stats, the attack's bonus, the path and any buff. */
  protected critOf(p: SimPlayer, bonus: number): number {
    return critChance(p.stats, bonus + p.mods.crit + (this.time < p.buffUntil ? p.buff.crit : 0));
  }

  /** How hard a Legend's blows land now: the path, a buff, the element, and the target (the Undead, exposed weak points). */
  protected outgoing(p: SimPlayer, element?: ElementId, m?: SimMonster): number {
    let k = p.mods.damage;
    // In gloom (a Dark spell): weaker blows for a while.
    if (this.time < p.status.gloomUntil) k *= p.status.gloomFactor;
    if (this.time < p.buffUntil) k *= 1 + p.buff.damage + (element ? p.buff.spell : 0);
    if (element) k *= p.mods.element[element] ?? 1;
    if (m) {
      if (monsterDef(m.kind).canonType === "Undead") k *= p.mods.undead;
      if (this.time < m.exposeUntil) k *= m.exposeFactor;
    }
    return k;
  }

  /** A monster's damage now (a curse weakens it). */
  dmgOf(m: SimMonster) {
    return m.damage * (this.time < m.weakenUntil ? m.weakenFactor : 1);
  }

  /** The Legend is fighting (mana comes back slowly for a while: MANA_RULES). */
  protected inCombat(p: SimPlayer) {
    p.status.combatUntil = this.time + MANA_RULES.combatSeconds;
  }

  /**
   * A Mage's assisted aim (aim.ts): a full lock on the best monster ahead, a
   * soft nudge towards a Legend they may fight. Others aim as they aimed.
   */
  protected assistedAim(p: SimPlayer, aim: number, range: number): { aim: number; dist?: number } {
    if (p.classId !== "mage") return { aim };
    const r = range > 0 ? range : AIM_ASSIST.defaultRange;
    const targets: AimTarget[] = [];
    for (const m of this.monsters.values()) {
      if (m.anim === "dead" || m.spawnLeft > 0 || m.y > 1.5 || m.shielded) continue;
      targets.push({ x: m.x, z: m.z, r: m.radius, legend: false });
    }
    for (const q of this.foesOf(p)) targets.push({ x: q.x, z: q.z, r: PLAYER_COMBAT.radius, legend: true });
    const next = assistAim(p.x, p.z, aim, r, targets);
    if (next === aim) return { aim };
    // Spells cast at a spot land on the locked monster.
    let best: AimTarget | null = null;
    let bd = Infinity;
    for (const t of targets) {
      if (t.legend) continue;
      const gap = angleDiff(angleTo(p.x, p.z, t.x, t.z), next);
      if (gap < 0.02 && Math.hypot(t.x - p.x, t.z - p.z) < bd) {
        bd = Math.hypot(t.x - p.x, t.z - p.z);
        best = t;
      }
    }
    return best ? { aim: next, dist: bd } : { aim: next };
  }

  private startCooldown(p: SimPlayer, key: string, seconds: number) {
    p.readyAt.set(key, this.time + seconds);
    this.hooks.onCooldown?.(p.id, key, seconds);
  }

  /** Basic attack. `assist`: a Mage asked for aim assist (aim.ts). Returns an error message, or null if it happened. */
  attack(playerId: string, aim: number, assist = false): string | null {
    const p = this.players.get(playerId);
    if (!p || !p.alive || !Number.isFinite(aim)) return "Can't attack now.";
    const atk = BASIC_ATTACKS[p.classId];
    if (!this.ready(p, atk.id)) return null; // still recovering: ignore quietly
    if (assist) aim = this.assistedAim(p, aim, atk.shape.kind === "shot" ? atk.shape.range : atk.shape.range).aim;
    // Attacking ends spawn protection.
    p.shieldUntil = 0;
    this.inCombat(p);
    // Agility: faster attacks.
    this.startCooldown(p, atk.id, atk.cooldown / this.haste(p));
    p.rotY = aim;
    this.performAttack(p, atk, aim);
    return null;
  }

  /**
   * A skill from the bar. `dist`: how far ahead the Legend aimed (area spells
   * and walls land there, clamped to their reach). Returns an error message,
   * or null if it happened.
   */
  skill(playerId: string, skillId: string, aim: number, dist?: number, assist = false, chargeMultiplier = 1, disintegrationTier = 1): string | null {
    const p = this.players.get(playerId);
    const def = SKILL_COMBAT[skillId];
    const info = SKILLS[skillId];
    if (!p || !p.alive || !def || !info || !Number.isFinite(aim)) return "Can't use that now.";
    if (!skillForClass(info, p.classId) && !p.grace) return "That skill belongs to another class.";
    if (!p.skills.has(skillId)) return "You haven't learned that skill.";
    if (!this.ready(p, skillId)) return "Still recovering.";
    const e = def.effect;
    // The server computes charge; malformed multipliers cannot raise damage.
    const charge = p.classId === "mage" && skillId !== "disintegration"
      ? Math.max(1, Math.min(1.45, Number.isFinite(chargeMultiplier) ? chargeMultiplier : 1)) : 1;
    // Canon: a skill's own level grows with use (skillLevels.ts).
    const lv = p.skillUses ? skillLevelBonus(skillLevel((p.skillUses[skillId] ?? 0) + (p.usesPending?.[skillId] ?? 0))) : null;
    const powerCharge = charge * (lv?.potency ?? 1);
    // The Church's healing: other classes heal less, less often, for more mana (combat.ts HEALING_BY_CLASS).
    const heal = e.kind === "heal" ? HEALING_BY_CLASS[p.classId] : null;
    // Stamina: skills cost less mana. Turning the light off is free.
    const free = e.kind === "light" && p.light;
    // Disintegration consumes nearly the entire *maximum* Mana pool, so high
    // Stamina, enormous reserves, and potion tricks cannot turn it into spam.
    const cost = skillId === "disintegration"
      ? disintegrationManaCost(info.manaCost, p.maxMana)
      : free ? 0 : Math.max(1, Math.round(info.manaCost * p.fx.manaCost * (heal?.mana ?? 1) * (lv?.mana ?? 1)));
    const charging = charge > 1 && (e.kind === "attack" || e.kind === "line" || e.kind === "zone" || e.kind === "chain");
    const totalCost = charging ? Math.ceil(cost * (1 + (charge - 1) * 1.4)) : cost;
    if (p.mana < totalCost) return "Not enough mana.";
    // Healing an ally needs someone (or yourself) to heal; check before spending anything.
    if (e.kind === "heal" && !this.healTargets(p, e.target, e.radius).length) return "No one here needs healing.";
    p.mana -= totalCost;
    if (totalCost > 0) this.inCombat(p);
    // A Mage's aim assist: towards the target the move can reach (and, for spells cast at a spot, that far).
    if (assist) {
      const reachOf = skillReach(e);
      if (reachOf > 0) {
        const a = this.assistedAim(p, aim, reachOf);
        aim = a.aim;
        if (a.dist !== undefined && (e.kind === "zone" || e.kind === "wall")) dist = a.dist;
      }
    }
    if (e.kind !== "light" && e.kind !== "heal" && e.kind !== "guard" && e.kind !== "ward" && e.kind !== "buff") p.shieldUntil = 0;
    this.startCooldown(p, skillId, skillId === "disintegration" ? 180 : (def.cooldown * (heal?.cooldown ?? 1) * (lv?.cooldown ?? 1)) / this.haste(p));
    if (p.skillUses) {
      const w = skillUseWeight({ boss: Boolean(this.bossId), tier: this.floors ? TIER_INDEX[this.plan.tier] : 0 });
      (p.usesPending ??= {})[skillId] = (p.usesPending[skillId] ?? 0) + w;
    }
    const reach = (max: number) => Math.max(0, Math.min(max, Number.isFinite(dist) ? (dist as number) : max * 0.6));
    switch (e.kind) {
      case "attack":
        p.rotY = aim;
        this.performAttack(p, { ...e.attack, damage: e.attack.damage * powerCharge }, aim);
        break;
      case "guard":
        p.guardUntil = this.time + e.duration;
        p.guardReduction = Math.min(0.85, e.reduction * p.mods.ward);
        this.emit({ t: "swing", id: p.id, attack: skillId });
        break;
      case "ward":
        // A Runic Ward reaches every ally close by.
        for (const q of e.radius ? this.alivePlayers().filter((q) => Math.hypot(q.x - p.x, q.z - p.z) <= e.radius!) : [p]) {
          q.wardUntil = this.time + e.duration;
          q.wardLeft = Math.max(this.time < q.wardUntil ? q.wardLeft : 0, e.absorb * p.mods.ward);
        }
        this.emit({ t: "swing", id: p.id, attack: skillId });
        break;
      case "trap": {
        const id = this.id("t");
        this.traps.set(id, {
          id,
          ownerId: p.id,
          x: p.x,
          z: p.z,
          r: e.radius,
          damage: e.damage * p.mods.gadget,
          root: e.rootSeconds,
          left: e.lifetime,
          ...(e.blast ? { blast: e.blast } : {}),
        });
        this.emit({ t: "swing", id: p.id, attack: skillId });
        break;
      }
      case "zone": {
        p.rotY = aim;
        const d = reach(e.castRange);
        const id = this.id("f");
        const at = this.clampToFloor(p.x + dirX(aim) * d, p.z + dirZ(aim) * d);
        this.fields.set(id, {
          id,
          ownerId: p.id,
          look: e.look,
          ...(e.element ? { element: e.element } : {}),
          x: at.x,
          z: at.z,
          r: skillId === "disintegration" ? e.radius + (Math.min(4,Math.max(1,disintegrationTier)) - 1) * 0.6 : e.radius,
          left: e.seconds,
          seconds: e.seconds,
          tick: e.tick,
          nextTick: 0.15,
          damage: e.damage * (skillId === "disintegration" ? disintegrationManaPower(p.maxMana) * (1 + (Math.min(4,Math.max(1,disintegrationTier)) - 1) * 0.2) : powerCharge),
          mode: e.mode,
          ...(e.onHit ? { onHit: e.onHit } : {}),
          ...(e.pull ? { pull: e.pull } : {}),
        });
        if (e.cloak) p.cloakUntil = this.time + e.cloak * p.mods.cloak;
        this.emit({ t: "swing", id: p.id, attack: skillId });
        break;
      }
      case "chain":
        p.rotY = aim;
        this.emit({ t: "swing", id: p.id, attack: skillId });
        this.chainLightning(p, aim, { ...e, damage: e.damage * powerCharge });
        break;
      case "line": {
        p.rotY = aim;
        const x = p.x;
        const z = p.z;
        this.emit({ t: "swing", id: p.id, attack: skillId });
        this.emit({ t: "spikes", id: p.id, x, z, angle: aim, len: e.len, width: e.width, ...(e.look ? { look: e.look } : {}) });
        this.pending.push({
          at: this.time + e.delay,
          markIds: [],
          run: () => {
            const mult = damageMultiplier(p.classId, p.stats, p.power) * powerCharge;
            for (const m of this.monsters.values()) {
              if (m.anim === "dead" || m.spawnLeft > 0) continue;
              const along = (m.x - x) * dirX(aim) + (m.z - z) * dirZ(aim);
              const across = Math.abs((m.x - x) * dirZ(aim) - (m.z - z) * dirX(aim));
              if (along < -m.radius || along > e.len + m.radius || across > e.width / 2 + m.radius) continue;
              const crit = this.rand() < this.critOf(p, 0.05);
              this.hurtMonster(m, e.damage * mult * (crit ? PLAYER_COMBAT.critMultiplier : 1), crit, p, e.knockback ?? 0.3, e.element, e.onHit, e.poise ?? 1);
            }
            for (const q of this.foesOf(p)) {
              const along = (q.x - x) * dirX(aim) + (q.z - z) * dirZ(aim);
              const across = Math.abs((q.x - x) * dirZ(aim) - (q.z - z) * dirX(aim));
              if (along < -PLAYER_COMBAT.radius || along > e.len + PLAYER_COMBAT.radius || across > e.width / 2 + PLAYER_COMBAT.radius) continue;
              const crit = this.rand() < this.critOf(p, 0.05);
              this.hurtFoe(q, e.damage * mult * (crit ? PLAYER_COMBAT.critMultiplier : 1), crit, p, e.element, { onHit: e.onHit, knockback: e.knockback ?? 0.3 });
            }
          },
        });
        break;
      }
      case "wall": {
        p.rotY = aim;
        const d = Math.max(1.5, reach(e.castRange));
        const at = this.clampToFloor(p.x + dirX(aim) * d, p.z + dirZ(aim) * d);
        const id = this.id("w");
        const wall: SimWall = { id, x: at.x, z: at.z, angle: aim + Math.PI / 2, len: e.len, thick: e.thick, left: e.seconds * p.mods.ward, look: e.look ?? "stone" };
        this.walls.set(id, wall);
        // Whatever stood where it rose is shoved out and held for a moment.
        for (const m of this.monsters.values()) {
          if (m.anim === "dead" || this.immovable(m) || !this.inWall(wall, m.x, m.z, m.radius)) continue;
          const side = Math.sign((m.x - wall.x) * dirX(aim) + (m.z - wall.z) * dirZ(aim)) || 1;
          m.x += dirX(aim) * side * (wall.thick / 2 + m.radius + 0.1);
          m.z += dirZ(aim) * side * (wall.thick / 2 + m.radius + 0.1);
          this.applyHit(m, { root: 0.8 });
        }
        this.emit({ t: "swing", id: p.id, attack: skillId });
        this.emit({ t: "shake", amount: 3 });
        break;
      }
      case "heal": {
        const mult = damageMultiplier("mage", p.stats, 0) * (heal?.power ?? 1);
        this.emit({ t: "swing", id: p.id, attack: skillId });
        for (const target of this.healTargets(p, e.target, e.radius)) this.healPlayer(target, Math.round(e.amount * mult * p.mods.heal), p);
        break;
      }
      case "light":
        p.light = !p.light;
        this.emit({ t: "swing", id: p.id, attack: skillId });
        break;
      case "parry":
        p.parryUntil = this.time + e.window * p.mods.parry;
        p.parryCounter = e.counter * p.mods.parry;
        p.parryStun = e.stun;
        this.emit({ t: "swing", id: p.id, attack: skillId });
        break;
      case "turret": {
        p.rotY = aim;
        const at = this.clampToFloor(p.x + dirX(aim) * 1.2, p.z + dirZ(aim) * 1.2);
        const id = this.id("u");
        this.turrets.set(id, {
          id,
          ownerId: p.id,
          x: at.x,
          z: at.z,
          rotY: aim,
          left: e.seconds,
          interval: e.interval,
          next: 0.3,
          damage: e.damage * p.mods.gadget,
          range: e.range,
          critBonus: e.critBonus,
          look: e.look ?? "turret",
          ...(e.onHit ? { onHit: e.onHit } : {}),
        });
        this.emit({ t: "swing", id: p.id, attack: skillId });
        break;
      }
      case "buff": {
        const k = p.mods.buff;
        const buff: SimBuff = {
          damage: (e.damage ?? 0) * k,
          // A buff that adds damage taken (Berserker Rage) isn't made worse by a stronger caster.
          taken: (e.taken ?? 0) < 0 ? Math.max(-0.6, (e.taken ?? 0) * k) : (e.taken ?? 0),
          crit: (e.crit ?? 0) * k,
          speed: (e.speed ?? 0) * k,
          spell: (e.spell ?? 0) * k,
        };
        const targets = e.target === "party" ? this.alivePlayers().filter((q) => Math.hypot(q.x - p.x, q.z - p.z) <= e.radius) : [p];
        this.emit({ t: "swing", id: p.id, attack: skillId });
        for (const q of targets) {
          q.buffUntil = this.time + e.seconds;
          q.buff = { ...buff };
          q.buffLook = e.look;
          this.emit({ t: "buff", id: q.id, look: e.look, seconds: e.seconds });
        }
        break;
      }
      case "dash":
        p.rotY = aim;
        this.dash(p, aim, e, skillId);
        break;
    }
    this.hooks.onSkillUsed?.(p, skillId);
    return null;
  }

  /**
   * Lunge, Shadowstep, Teleport: the Legend darts ahead (stopping short of
   * anything solid), striking every foe near the path; the room moves their
   * client there.
   */
  private dash(p: SimPlayer, aim: number, e: Extract<SkillCombat["effect"], { kind: "dash" }>, skillId: string) {
    const x0 = p.x;
    const z0 = p.z;
    let x = x0;
    let z = z0;
    for (let d = 0.25; d <= e.distance; d += 0.25) {
      const nx = x0 + dirX(aim) * d;
      const nz = z0 + dirZ(aim) * d;
      if (!this.walkable(nx, nz) || this.blockedByWall(nx, nz, PLAYER_COMBAT.radius)) break;
      x = nx;
      z = nz;
    }
    this.emit({ t: "swing", id: p.id, attack: skillId });
    this.emit({ t: "dash", id: p.id, x0, z0, x1: x, z1: z, look: e.look });
    if (e.damage > 0) {
      const len = Math.hypot(x - x0, z - z0);
      const mult = damageMultiplier(p.classId, p.stats, p.power);
      for (const m of this.monsters.values()) {
        if (m.anim === "dead" || m.spawnLeft > 0) continue;
        const along = (m.x - x0) * dirX(aim) + (m.z - z0) * dirZ(aim);
        const across = Math.abs((m.x - x0) * dirZ(aim) - (m.z - z0) * dirX(aim));
        if (along < -m.radius || along > len + 1 + m.radius || across > e.width / 2 + m.radius) continue;
        const crit = this.rand() < this.critOf(p, e.critBonus ?? 0.05);
        this.hurtMonster(m, e.damage * mult * (crit ? PLAYER_COMBAT.critMultiplier : 1), crit, p, 0.6, undefined, e.onHit);
      }
      for (const q of this.foesOf(p)) {
        const along = (q.x - x0) * dirX(aim) + (q.z - z0) * dirZ(aim);
        const across = Math.abs((q.x - x0) * dirZ(aim) - (q.z - z0) * dirX(aim));
        if (along < -PLAYER_COMBAT.radius || along > len + 1 || across > e.width / 2 + PLAYER_COMBAT.radius) continue;
        const crit = this.rand() < this.critOf(p, e.critBonus ?? 0.05);
        this.hurtFoe(q, e.damage * mult * (crit ? PLAYER_COMBAT.critMultiplier : 1), crit, p, undefined, { onHit: e.onHit, knockback: 0.6 });
      }
    }
    p.x = x;
    p.z = z;
    p.invulnerableUntil = Math.max(p.invulnerableUntil, this.time + 0.25);
    // Leap Strike: the blade comes down where the Legend lands.
    if (e.land) {
      const l = e.land;
      const mult = damageMultiplier(p.classId, p.stats, p.power);
      this.emit({ t: "burst", x, z, r: l.radius });
      this.emit({ t: "shake", amount: 5 });
      for (const m of this.monsters.values()) {
        if (m.anim === "dead" || m.spawnLeft > 0) continue;
        if (Math.hypot(m.x - x, m.z - z) > l.radius + m.radius) continue;
        const crit = this.rand() < this.critOf(p, e.critBonus ?? 0.05);
        this.hurtMonster(m, l.damage * mult * (crit ? PLAYER_COMBAT.critMultiplier : 1), crit, p, l.knockback, undefined, l.onHit, l.poise ?? 1, { x, z });
      }
      for (const q of this.foesOf(p)) {
        if (Math.hypot(q.x - x, q.z - z) > l.radius + PLAYER_COMBAT.radius) continue;
        const crit = this.rand() < this.critOf(p, e.critBonus ?? 0.05);
        this.hurtFoe(q, l.damage * mult * (crit ? PLAYER_COMBAT.critMultiplier : 1), crit, p, undefined, { onHit: l.onHit, knockback: l.knockback });
      }
    }
    if (e.cloak) p.cloakUntil = this.time + e.cloak * p.mods.cloak;
    this.hooks.onMoved?.(p);
  }

  /** Who a heal reaches: the Legend; the most wounded ally in reach (or the Legend, if no ally is hurt); or everyone in reach. Only the wounded. */
  protected healTargets(p: SimPlayer, target: "self" | "ally" | "area", radius: number): SimPlayer[] {
    const hurt = (q: SimPlayer) => q.alive && !q.away && q.hp < q.maxHp;
    if (target === "self") return hurt(p) ? [p] : [];
    const near = this.alivePlayers().filter((q) => hurt(q) && Math.hypot(q.x - p.x, q.z - p.z) <= radius);
    if (target === "area") return near;
    const allies = near.filter((q) => q.id !== p.id).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
    if (allies.length) return [allies[0]!];
    return hurt(p) ? [p] : [];
  }

  private healPlayer(q: SimPlayer, amount: number, by: SimPlayer) {
    const before = q.hp;
    q.hp = Math.min(q.maxHp, q.hp + amount);
    if (q.hp > before) this.emit({ t: "heal", id: q.id, amount: Math.round(q.hp - before), ...(by.id !== q.id ? { by: by.id } : {}) });
  }

  /** Chain Lightning: the nearest foe in front, then leaps to the next nearest, weaker each time (other Legends too, where they may be fought). */
  private chainLightning(p: SimPlayer, aim: number, e: Extract<SkillCombat["effect"], { kind: "chain" }>) {
    type Link = { id: string; x: number; z: number; r: number; hit: (amount: number, crit: boolean) => void };
    const live: Link[] = [
      ...[...this.monsters.values()]
        .filter((m) => m.anim !== "dead" && m.spawnLeft <= 0)
        .map((m) => ({ id: m.id, x: m.x, z: m.z, r: m.radius, hit: (a: number, c: boolean) => this.hurtMonster(m, a, c, p, 0.2, e.element, e.onHit) })),
      ...this.foesOf(p).map((q) => ({ id: q.id, x: q.x, z: q.z, r: PLAYER_COMBAT.radius, hit: (a: number, c: boolean) => this.hurtFoe(q, a, c, p, e.element, { onHit: e.onHit, knockback: 0.2 }) })),
    ];
    let first: Link | null = null;
    let bestD = Infinity;
    // Earth stops lightning (magic.ts "ground"): no leap through a wall.
    const grounded = (x0: number, z0: number, x1: number, z1: number) => e.element === "lightning" && this.wallBetween(x0, z0, x1, z1);
    for (const m of live) {
      const d = Math.hypot(m.x - p.x, m.z - p.z);
      if (d > e.range + m.r || d >= bestD) continue;
      if (d > m.r && angleDiff(angleTo(p.x, p.z, m.x, m.z), aim) > e.arc / 2) continue;
      if (grounded(p.x, p.z, m.x, m.z)) continue;
      first = m;
      bestD = d;
    }
    const points: Array<[number, number]> = [[p.x, p.z]];
    if (!first) {
      points.push([p.x + dirX(aim) * e.range * 0.6, p.z + dirZ(aim) * e.range * 0.6]);
      this.emit({ t: "chain", id: p.id, points });
      return;
    }
    const mult = damageMultiplier(p.classId, p.stats, p.power);
    const hit = new Set<string>();
    let cur: Link | null = first;
    for (let i = 0; cur && i <= e.jumps; i++) {
      hit.add(cur.id);
      points.push([cur.x, cur.z]);
      const crit = this.rand() < this.critOf(p, 0.05);
      cur.hit(e.damage * Math.pow(e.falloff, i) * mult * (crit ? PLAYER_COMBAT.critMultiplier : 1), crit);
      const from: Link = cur;
      cur = null;
      let near = Infinity;
      for (const m of live) {
        if (hit.has(m.id) || (this.monsters.get(m.id)?.anim ?? "") === "dead") continue;
        const d = Math.hypot(m.x - from.x, m.z - from.z);
        if (d <= e.jumpRange && d < near && !grounded(from.x, from.z, m.x, m.z)) {
          near = d;
          cur = m;
        }
      }
    }
    this.emit({ t: "chain", id: p.id, points });
  }

  /** A point kept inside the floor (area spells, walls, turrets). */
  private clampToFloor(x: number, z: number) {
    const pt = { x, z };
    clampToArena(this.arena, pt, 0.5);
    return pt;
  }

  /** Is (x, z), with this radius, inside a wall? */
  inWall(w: SimWall, x: number, z: number, radius: number) {
    const along = (x - w.x) * dirX(w.angle) + (z - w.z) * dirZ(w.angle);
    const across = (x - w.x) * dirZ(w.angle) - (z - w.z) * dirX(w.angle);
    return Math.abs(along) <= w.len / 2 + radius && Math.abs(across) <= w.thick / 2 + radius;
  }

  private blockedByWall(x: number, z: number, radius: number) {
    for (const w of this.walls.values()) if (this.inWall(w, x, z, radius)) return true;
    return false;
  }

  /** Does a wall stand between two points (stone walls ground lightning)? */
  protected wallBetween(x0: number, z0: number, x1: number, z1: number): boolean {
    if (!this.walls.size) return false;
    const steps = Math.max(2, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.3));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.blockedByWall(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, 0)) return true;
    }
    return false;
  }

  /** Conditions a hit leaves (bosses shrug them off faster). */
  applyHit(m: SimMonster, fx: HitEffects | undefined, by?: SimPlayer) {
    if (!fx || m.anim === "dead") return;
    // Bosses shrug conditions off faster; an Enchanter's or Debuffer's last longer (paths.ts).
    const share = (this.immovable(m) ? STATUS_BOSS_SHARE : 1) * (by?.mods.status ?? 1);
    if (fx.burn) {
      m.burnUntil = this.time + fx.burn.seconds;
      m.burnDps = Math.max(fx.burn.dps * (by ? damageMultiplier(by.classId, by.stats, by.power) : 1), this.time < m.burnUntil ? m.burnDps : 0);
      m.burnBy = by?.id ?? m.burnBy;
      if (m.burnTickAt <= this.time) m.burnTickAt = this.time + 1;
    }
    if (fx.slow) {
      m.slowUntil = Math.max(m.slowUntil, this.time + fx.slow.seconds * share);
      m.slowFactor = Math.min(this.time < m.slowUntil ? m.slowFactor : 1, fx.slow.factor);
    }
    if (fx.freeze) m.frozenUntil = Math.max(m.frozenUntil, this.time + fx.freeze * share);
    if (fx.stun) m.stunUntil = Math.max(m.stunUntil, this.time + fx.stun * share);
    if (fx.root) m.rootedUntil = Math.max(m.rootedUntil, this.time + fx.root * share);
    if (fx.weaken) {
      m.weakenFactor = Math.min(this.time < m.weakenUntil ? m.weakenFactor : 1, fx.weaken.factor);
      m.weakenUntil = Math.max(m.weakenUntil, this.time + fx.weaken.seconds * (by?.mods.status ?? 1));
    }
    if (fx.expose) {
      m.exposeFactor = Math.max(this.time < m.exposeUntil ? m.exposeFactor : 1, fx.expose.factor);
      m.exposeUntil = Math.max(m.exposeUntil, this.time + fx.expose.seconds * (by?.mods.status ?? 1));
    }
    if (fx.taunt && by) {
      m.tauntBy = by.id;
      m.tauntUntil = this.time + fx.taunt * share;
    }
    // The newer elements' marks (magic.ts): soaked, radiant (takes more), in gloom (deals less).
    if (fx.soak) m.soakUntil = Math.max(m.soakUntil, this.time + fx.soak.seconds);
    if (fx.radiance) {
      m.exposeFactor = Math.max(this.time < m.exposeUntil ? m.exposeFactor : 1, fx.radiance.factor);
      m.exposeUntil = Math.max(m.exposeUntil, this.time + fx.radiance.seconds);
      m.radiantUntil = Math.max(m.radiantUntil, this.time + fx.radiance.seconds);
    }
    if (fx.gloom) {
      m.weakenFactor = Math.min(this.time < m.weakenUntil ? m.weakenFactor : 1, fx.gloom.factor);
      m.weakenUntil = Math.max(m.weakenUntil, this.time + fx.gloom.seconds * (by?.mods.status ?? 1));
      m.gloomUntil = Math.max(m.gloomUntil, this.time + fx.gloom.seconds * (by?.mods.status ?? 1));
    }
    if (by && (fx.stun || fx.freeze || fx.root || fx.taunt)) this.hooks.onControl?.(by, m);
    if (by && (fx.burn || fx.slow || fx.freeze || fx.stun || fx.root || fx.weaken || fx.expose || fx.taunt || fx.soak || fx.radiance || fx.gloom)) this.hooks.onAfflict?.(by, m);
  }

  /** Frozen, stunned or staggered: can't act. */
  disabled(m: SimMonster) {
    return this.time < m.frozenUntil || this.time < m.stunUntil || this.time < m.staggerUntil;
  }

  private performAttack(p: SimPlayer, atk: AttackDef, aim: number) {
    this.emit({ t: "swing", id: p.id, attack: atk.id });
    const mult = damageMultiplier(p.classId, p.stats, p.power);
    const poise = atk.poise ?? 1;
    if (atk.shape.kind === "melee") {
      const { range, arc } = atk.shape;
      for (const m of this.monsters.values()) {
        if (m.anim === "dead" || m.spawnLeft > 0) continue;
        const d = Math.hypot(m.x - p.x, m.z - p.z);
        if (d > range + m.radius) continue;
        if (d > m.radius && angleDiff(angleTo(p.x, p.z, m.x, m.z), aim) > arc / 2) continue;
        const crit = this.rand() < this.critOf(p, atk.critBonus);
        const dealt = this.hurtMonster(m, atk.damage * mult * (crit ? PLAYER_COMBAT.critMultiplier : 1), crit, p, atk.knockback, atk.element, atk.onHit, poise);
        if (atk.lifesteal && dealt > 0) this.healPlayer(p, Math.round(dealt * atk.lifesteal * p.mods.heal), p);
      }
      for (const q of this.foesOf(p)) {
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d > range + PLAYER_COMBAT.radius) continue;
        if (d > PLAYER_COMBAT.radius && angleDiff(angleTo(p.x, p.z, q.x, q.z), aim) > arc / 2) continue;
        const crit = this.rand() < this.critOf(p, atk.critBonus);
        this.hurtFoe(q, atk.damage * mult * (crit ? PLAYER_COMBAT.critMultiplier : 1), crit, p, atk.element, { onHit: atk.onHit, knockback: atk.knockback });
      }
    } else {
      const s = atk.shape;
      // A fan (Fan of Bolts): `count` shots spread across `arc`, each its own crit.
      const count = atk.spread ? Math.max(1, atk.spread.count) : 1;
      for (let i = 0; i < count; i++) {
        const a = count === 1 ? aim : aim - atk.spread!.arc / 2 + (atk.spread!.arc * i) / (count - 1);
        const id = this.id("s");
        const crit = this.rand() < this.critOf(p, atk.critBonus);
        this.shots.set(id, {
          id,
          from: "player",
          ownerId: p.id,
          ownerKind: "legend",
          kind: atk.id,
          x: p.x + dirX(a) * 0.5,
          z: p.z + dirZ(a) * 0.5,
          vx: dirX(a) * s.speed,
          vz: dirZ(a) * s.speed,
          radius: s.radius,
          damage: atk.damage * mult * (crit ? PLAYER_COMBAT.critMultiplier : 1),
          crit,
          rangeLeft: s.range,
          pierce: s.pierce,
          knockback: atk.knockback,
          hit: new Set(),
          ...(atk.element ? { element: atk.element } : {}),
          ...(atk.onHit ? { onHit: atk.onHit } : {}),
          ...(atk.burst ? { burst: atk.burst } : {}),
          ...(atk.lifesteal ? { lifesteal: atk.lifesteal } : {}),
          ...(poise !== 1 ? { poise } : {}),
        });
      }
    }
  }

  /**
   * The dodge roll: untouchable for a moment, then a short cooldown. Returns
   * false if it's too soon (or the Legend can't move); the room then refuses
   * the extra distance too.
   */
  dodge(playerId: string, kind: DodgeKind): boolean {
    const p = this.players.get(playerId);
    if (!p || !p.alive || p.away) return false;
    // A little slack: the client times its own cooldown and the network jitters.
    if ((p.readyAt.get("dodge") ?? 0) - 0.15 > this.time) return false;
    this.startCooldown(p, "dodge", DODGE.cooldown);
    // Untouchable through the roll, and a moment after it (hitFeel.ts).
    p.invulnerableUntil = Math.max(p.invulnerableUntil, this.time + DODGE.invulnerable + HIT_FEEL.dodgeGrace);
    this.emit({ t: "roll", id: p.id, kind });
    return true;
  }

  /** Potion effects (the room checks and spends the potion first). */
  heal(playerId: string, hp: number, mana: number) {
    const p = this.players.get(playerId);
    if (!p || !p.alive) return;
    const before = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + hp);
    p.mana = Math.min(p.maxMana, p.mana + mana);
    if (p.hp > before) this.emit({ t: "heal", id: p.id, amount: Math.round(p.hp - before) });
  }

  /** Bank the run for one Legend (the room saves it first): their uncollected count goes back to zero. */
  takeUncollected(playerId: string): number {
    const p = this.players.get(playerId);
    if (!p) return 0;
    const n = p.uncollected;
    p.uncollected = 0;
    return n;
  }

  /* ---------- Damage ---------- */

  /**
   * Hurts a monster; returns the damage it actually lost. `poise`: how hard
   * the move staggers (hitFeel.ts); `from`: where the blow came from, for
   * the knockback (the Legend, unless a shot or a landing says otherwise).
   */
  protected hurtMonster(
    m: SimMonster,
    raw: number,
    crit: boolean,
    by: SimPlayer,
    knockback: number,
    element?: ElementId,
    onHit?: HitEffects,
    poise = 1,
    from?: { x: number; z: number },
  ): number {
    if (m.anim === "dead" || m.spawnLeft > 0) return 0;
    if (m.shielded) {
      this.emit({ t: "block", id: m.id, x: m.x, z: m.z });
      return 0;
    }
    this.inCombat(by);
    // The path's passives and buffs, the element, the Undead, exposed weak points (paths.ts).
    raw *= this.outgoing(by, element, m) * this.takenBy(m);
    // Elements meet (magic.ts REACTIONS): conduct, melt, purge, spread, quench.
    const meet = this.meetMonster(m, element, by);
    raw *= meet.mult;
    if (crit) {
      raw *= by.mods.critDamage;
      this.hooks.onCrit?.(by);
    }
    const amount = Math.max(1, Math.round(raw));
    // Only what the monster actually lost counts as damage dealt (no credit for overkill).
    const dealt = Math.min(amount, Math.max(0, Math.ceil(m.hp)));
    by.damage += dealt;
    by.floorDamage += dealt;
    m.hp -= amount;
    // Something that can't fall yet (a trial's warded echo) stops at its floor.
    const keep = this.hpFloor(m);
    if (keep > 0 && m.hp < keep) m.hp = keep;
    m.lastHitBy = by.id;
    const share = m.maxHp > 0 ? Math.min(1, amount / m.maxHp) : 0;
    const staggered = m.hp > 0 && this.tryStagger(m, share, poise);
    this.emit({
      t: "dmg",
      id: m.id,
      amount,
      crit,
      x: m.x,
      z: m.z,
      player: false,
      ...(element ? { el: element } : {}),
      hs: hitStopMs(share, crit, staggered),
      by: by.id,
    });
    // Elemental mastery: only a spell that really hurt a real monster counts (no summons, nothing shielded).
    if (element && dealt > 0 && !m.summoned) by.masteryPending[element] = (by.masteryPending[element] ?? 0) + masteryPerHit(this.floorOf(m));
    if (m.hp > 0) this.applyHit(m, meet.noBurn && onHit?.burn ? { ...onHit, burn: undefined } : onHit, by);
    // Knockback: heavier foes fly less; bigger bites throw them further (hitFeel.ts).
    const def = monsterDef(m.kind);
    const dist = knockbackOf(knockback, share, weightOf(def.ai, m.radius));
    if (dist > 0 && !this.immovable(m)) {
      const o = from ?? by;
      const a = angleTo(o.x, o.z, m.x, m.z);
      m.kx += dirX(a) * dist * HIT_FEEL.knockback.speed;
      m.kz += dirZ(a) * dist * HIT_FEEL.knockback.speed;
    }
    if (m.hp <= 0) this.killMonster(m);
    // Lightning carried through the water: the leaps land after this blow.
    if (meet.leaps.length) this.conduct(m, meet.leaps, amount, by);
    return dealt;
  }

  /** A blow broke what a monster was doing (hitFeel.ts): ordinary foes on a big enough bite, bosses on enough damage quickly. */
  private tryStagger(m: SimMonster, share: number, poise: number): boolean {
    const ai = monsterDef(m.kind).ai;
    if (ai === "anchor" || this.time < m.staggerImmuneUntil) return false;
    const st = HIT_FEEL.stagger;
    let seconds = 0;
    if (ai === "boss" || m.director || m.boss) {
      m.poiseLog = m.poiseLog.filter(([t]) => this.time - t < st.bossWindow);
      m.poiseLog.push([this.time, share * poise]);
      if (m.poiseLog.reduce((n, [, v]) => n + v, 0) < st.bossShare) return false;
      m.poiseLog = [];
      seconds = st.bossSeconds;
      m.staggerImmuneUntil = this.time + st.bossImmune;
    } else {
      if (!staggers(share, poise, ai === "heavy")) return false;
      seconds = st.seconds;
    }
    m.staggerUntil = Math.max(m.staggerUntil, this.time + seconds);
    // A wind-up or a charge is broken off (its warning goes with it).
    if (!m.boss && !m.director && m.state !== "move") {
      m.state = "move";
      m.stateT = 0;
      if (m.markId) this.marks.delete(m.markId);
      m.markId = null;
    }
    this.emit({ t: "stagger", id: m.id, x: m.x, z: m.z, seconds });
    return true;
  }

  /** Elements met: shows it (a label and a burst where it happened). */
  protected react(kind: ReactionKind, x: number, z: number, el: ElementId, points?: Array<[number, number]>) {
    this.emit({ t: "react", kind, x, z, el, ...(points ? { points } : {}) });
  }

  /**
   * What a spell of `element` does to a monster's marks before it lands
   * (magic.ts REACTIONS): a damage multiplier, whether its burn is put out
   * before it starts, and soaked foes lightning will leap to.
   */
  private meetMonster(m: SimMonster, element: ElementId | undefined, by: SimPlayer): { mult: number; noBurn: boolean; leaps: SimMonster[] } {
    const out = { mult: 1, noBurn: false, leaps: [] as SimMonster[] };
    if (!element) return out;
    const soaked = this.time < m.soakUntil;
    if (element === "lightning" && soaked) {
      out.mult *= REACTIONS.conduct.damage;
      if (!this.conducting) {
        for (const o of this.monsters.values()) {
          if (o === m || o.anim === "dead" || o.spawnLeft > 0 || this.time >= o.soakUntil) continue;
          if (Math.hypot(o.x - m.x, o.z - m.z) <= REACTIONS.conduct.leap) out.leaps.push(o);
        }
      }
      if (!out.leaps.length) this.react("conduct", m.x, m.z, element);
    }
    if (element === "fire") {
      if (this.time < m.frozenUntil || this.time < m.slowUntil) {
        // Fire melts ice: thawed at once, for a burst of extra damage (only a frozen foe takes the extra).
        if (this.time < m.frozenUntil) out.mult *= REACTIONS.melt.damage;
        const frozen = this.time < m.frozenUntil;
        m.frozenUntil = 0;
        m.slowUntil = 0;
        m.slowFactor = 1;
        if (frozen) this.react("melt", m.x, m.z, element);
      }
      if (soaked) {
        // Steam: the water's gone, and nothing catches.
        m.soakUntil = 0;
        out.noBurn = true;
        this.react("quench", m.x, m.z, element);
      }
    }
    if (element === "water" && this.time < m.burnUntil) {
      m.burnUntil = 0;
      this.react("quench", m.x, m.z, element);
    }
    if (element === "wind" && this.time >= m.burnUntil) this.hooks.onWindFire?.(m.x, m.z, 1.5);
    if (element === "wind" && this.time < m.burnUntil) {
      // Wind spreads fire: the flames leap to everything close (and the grass, in the wilds).
      const points: Array<[number, number]> = [[m.x, m.z]];
      for (const o of this.monsters.values()) {
        if (o === m || o.anim === "dead" || o.spawnLeft > 0 || this.time < o.soakUntil) continue;
        if (Math.hypot(o.x - m.x, o.z - m.z) > REACTIONS.spread.radius) continue;
        o.burnUntil = Math.max(o.burnUntil, this.time + 3);
        o.burnDps = Math.max(o.burnDps, m.burnDps * REACTIONS.spread.share);
        o.burnBy = by.id;
        if (o.burnTickAt <= this.time) o.burnTickAt = this.time + 1;
        points.push([o.x, o.z]);
      }
      this.react("spread", m.x, m.z, element, points);
      this.hooks.onWindFire?.(m.x, m.z, REACTIONS.spread.radius);
    }
    if (element === "light" && this.time < m.gloomUntil) {
      out.mult *= REACTIONS.purge.damage;
      m.gloomUntil = 0;
      m.weakenUntil = 0;
      m.weakenFactor = 1;
      this.react("purge", m.x, m.z, element);
    }
    if (element === "dark" && this.time < m.radiantUntil) {
      out.mult *= REACTIONS.purge.damage;
      m.radiantUntil = 0;
      m.exposeUntil = 0;
      m.exposeFactor = 1;
      this.react("purge", m.x, m.z, element);
    }
    return out;
  }

  /** Lightning leaping through soaked foes (each takes a share). */
  private conducting = false;
  private conduct(from: SimMonster, to: SimMonster[], amount: number, by: SimPlayer) {
    this.conducting = true;
    try {
      const points: Array<[number, number]> = [[from.x, from.z], ...to.map((o): [number, number] => [o.x, o.z])];
      this.react("conduct", from.x, from.z, "lightning", points);
      for (const o of to) this.hurtMonster(o, amount * REACTIONS.conduct.leapShare, false, by, 0.2, "lightning", { stun: 0.4 });
    } finally {
      this.conducting = false;
    }
  }

  killMonster(m: SimMonster, silent = false) {
    if (m.anim === "dead") return;
    m.hp = 0;
    m.anim = "dead";
    m.deadLeft = 1.4;
    if (m.markId) this.marks.delete(m.markId);
    m.markId = null;
    this.emit({ t: "death", id: m.id, x: m.x, z: m.z });
    if (silent) return;
    const def = monsterDef(m.kind);
    const killer = m.lastHitBy ? this.players.get(m.lastHitBy) : undefined;
    if (killer) killer.floorKills++;
    this.rewardKill(m, def);
    if (m.id === this.bossId) this.bossDefeated(m);
    else this.emit({ t: "shake", amount: def.ai === "heavy" ? 6 : 2 });
    // A boss's anchors: when the last falls, its shield drops.
    if (m.ownerId) this.monsters.get(m.ownerId)?.director?.onMinionDown(m);
  }

  /** What a kill gives, and to whom (Terra: every Legend of the killing blow's group standing on the floor). */
  protected rewardKill(m: SimMonster, def: MonsterDef) {
    // On a shared floor the killing blow's party (or the lone Legend) takes the kill; otherwise the whole floor does.
    const credited = this.creditFor(m);
    if (!m.summoned) this.hooks.onKill?.(m.kind, credited);
    // Drops go to every Legend of that group still standing (party-friendly), more deeper down; Charisma finds more Nexium.
    // Summoned monsters drop nothing and give no XP (no farming a summoner).
    if (!m.summoned) {
      const base = def.nexium * this.plan.rewardScale;
      // Kill XP, shared by the group on the floor (growth/xp.ts), awarded when the floor is cleared.
      const xp = def.ai === "boss" ? 0 : killXp(this.floor, m.kind) * killShare(this.hooks.groupOf ? Math.max(1, credited.length) : this.partySize());
      const source: LootSource = def.ai === "heavy" || def.ai === "summoner" ? "heavy" : "kill";
      for (const p of credited) {
        const drop = Math.max(1, Math.round(base * p.fx.nexiumGain * this.might().nexium));
        p.uncollected += drop;
        p.xpPending += xp;
        // Canon: "First-kill bonuses apply for new monster types."
        if (p.bestiary && !p.bestiary.has(m.kind)) {
          p.bestiary.add(m.kind);
          (p.newKinds ??= []).push(m.kind);
          p.xpPending += Math.round(killXp(Math.max(1, this.floor), m.kind) * FIRST_KILL_XP);
          this.emit({ t: "bestiary", id: p.id, kind: m.kind, name: def.name });
        }
        this.emit({ t: "loot", amount: drop, x: m.x, z: m.z, id: p.id });
        if (def.ai !== "boss" && def.ai !== "anchor") this.giveLoot(p, source, m.x, m.z);
      }
      // A power's guardian that isn't a dungeon boss (the World Tree's Warden).
      if (def.ai !== "boss") this.powerShards(m);
    }
  }

  /**
   * Hurts a Legend. `attacker`: another Legend (the wilds' PvP), whose blow
   * a parry answers. Returns the damage dealt (0 if it didn't land).
   */
  hurtPlayer(p: SimPlayer, raw: number, by: string, attacker?: SimPlayer, blow: LegendBlow = {}): number {
    if (!p.alive || p.away || this.time < p.invulnerableUntil || this.time < p.shieldUntil || this.phase === "cleared") return 0;
    this.inCombat(p);
    if (attacker) this.inCombat(attacker);
    const trap = by.startsWith("trap:");
    // Agility: a chance to dodge a monster's blow (not traps or lingering hazards).
    if (!trap && !/:(pool|beam)$/.test(by) && this.rand() < p.fx.dodge) {
      p.invulnerableUntil = this.time + PLAYER_COMBAT.invulnerableAfterHit * 0.5;
      this.emit({ t: "dodge", id: p.id, x: p.x, z: p.z });
      return 0;
    }
    // Parry: the blow is turned aside, and whatever is closest takes the answer.
    if (this.time < p.parryUntil && !trap && !/:(pool|beam)$/.test(by)) {
      p.parryUntil = 0;
      p.invulnerableUntil = this.time + PLAYER_COMBAT.invulnerableAfterHit;
      this.emit({ t: "parry", id: p.id, x: p.x, z: p.z });
      this.hooks.onBlock?.(p);
      if (attacker) {
        this.hurtFoe(attacker, p.parryCounter * damageMultiplier(p.classId, p.stats, p.power), false, p);
        return 0;
      }
      let near: SimMonster | null = null;
      let best = 3;
      for (const m of this.monsters.values()) {
        if (m.anim === "dead" || m.spawnLeft > 0) continue;
        const d = Math.hypot(m.x - p.x, m.z - p.z) - m.radius;
        if (d < best) {
          best = d;
          near = m;
        }
      }
      if (near) this.hurtMonster(near, p.parryCounter * damageMultiplier(p.classId, p.stats, p.power), false, p, 0.8, undefined, { stun: p.parryStun });
      return 0;
    }
    let amount = raw * damageTakenMultiplier(p.stats);
    // The path (a Knight's armour, a Berserker's abandon) and buffs.
    amount *= p.mods.taken * (this.time < p.buffUntil ? 1 + p.buff.taken : 1);
    // Elements (magic.ts): a Mage resists their own; earth grounds lightning; radiant Legends take more.
    const element = blow.element ?? elementOfSource(by);
    const resisted = resists(p.affinities, element);
    if (resisted) amount *= ELEMENT_RESIST.damage;
    if (element === "lightning" && p.affinities.includes("earth")) {
      amount *= REACTIONS.ground.legendShare;
      this.react("ground", p.x, p.z, "lightning");
    }
    if (this.time < p.status.radiantUntil) amount *= p.status.radiantFactor;
    // Perception: traps spotted in time hurt less.
    if (trap) amount *= 1 - p.fx.trapReduction;
    let blocked = false;
    if (this.time < p.guardUntil) {
      amount *= 1 - p.guardReduction;
      blocked = true;
    }
    if (this.time < p.wardUntil && p.wardLeft > 0) {
      const soak = Math.min(p.wardLeft, amount);
      p.wardLeft -= soak;
      amount -= soak;
      blocked = true;
    }
    if (blocked) {
      this.emit({ t: "block", id: p.id, x: p.x, z: p.z });
      this.hooks.onBlock?.(p);
    }
    p.invulnerableUntil = this.time + PLAYER_COMBAT.invulnerableAfterHit;
    amount = Math.round(amount);
    if (amount <= 0) return 0;
    p.hp -= amount;
    p.floorTaken += Math.min(amount, p.hp + amount);
    const share = p.maxHp > 0 ? Math.min(1, amount / p.maxHp) : 0;
    this.emit({
      t: "dmg",
      id: p.id,
      amount,
      crit: blow.crit ?? false,
      x: p.x,
      z: p.z,
      player: true,
      ...(element ? { el: element } : {}),
      ...(resisted ? { resist: true } : {}),
      ...(attacker ? { hs: hitStopMs(share, blow.crit ?? false, false), by: attacker.id } : {}),
    });
    // A duel's last blow, or a sparring partner's: spared on 1 HP.
    if (p.hp <= 0 && attacker && (this.hooks.spare?.(p, attacker) || this.consent(attacker, p) === "spar")) {
      p.hp = 1;
      return amount;
    }
    if (p.hp <= 0) {
      p.hp = 0;
      p.alive = false;
      const lost = p.uncollected;
      const items = p.loot.length;
      // Held aside: a Revival Charm can still bring it back until the Legend is sent home (forfeitFallen).
      p.fallen = { at: this.time, uncollected: p.uncollected, loot: p.loot, xpPending: p.xpPending };
      p.uncollected = 0;
      p.loot = [];
      p.xpPending = 0;
      this.emit({ t: "fell", id: p.id, lost, items, by: this.sourceName(by) });
      this.hooks.onFell?.(p, lost);
    }
    return amount;
  }

  /** Who or what a damage source ("kind:move") is, for "fell to …". */
  protected sourceName(by: string): string {
    const source = by.split(":")[0]!;
    return source === "trap" ? "a spike trap" : (MONSTERS[source]?.name ?? "the dungeon");
  }

  /* ---------- Other Legends: duels, sparring (everywhere), the wilds' open PvP (WildsSim) ---------- */

  /** Consent between two Legends (hooks.pvp): a duel, sparring, or a duel's bubble keeping others out. */
  protected consent(a: SimPlayer, b: SimPlayer): PvpConsent {
    return a === b ? null : (this.hooks.pvp?.(a, b) ?? null);
  }

  /** Legends `p` might hurt with an attack: only a duel's opponent or a sparring partner here (WildsSim adds open PvP). */
  protected foesOf(p: SimPlayer): SimPlayer[] {
    if (!this.hooks.pvp) return [];
    const out: SimPlayer[] = [];
    for (const q of this.players.values()) {
      if (q === p || !q.alive || q.away) continue;
      if (Math.abs(q.x - p.x) > 30 || Math.abs(q.z - p.z) > 30) continue;
      const c = this.consent(p, q);
      if (c === "fight" || c === "spar") out.push(q);
    }
    return out;
  }

  /** `by` struck another Legend: lands in a duel or while sparring, nullified by a duel's bubble (WildsSim adds open PvP). */
  protected hurtFoe(q: SimPlayer, raw: number, crit: boolean, by: SimPlayer, element?: ElementId, opts: Omit<LegendBlow, "element" | "crit"> = {}): void {
    if (!q.alive || q.away || !by.alive) return;
    const c = this.consent(by, q);
    if (c === "bubble") {
      this.emit({ t: "nullify", id: q.id, x: q.x, z: q.z });
      return;
    }
    if (c === "fight" || c === "spar") this.legendBlow(q, raw, by, { ...opts, element, crit });
  }

  /**
   * A blow from one Legend on another that lands (duels, sparring, open
   * PvP): the attacker's passives, buffs and gloom; elements meeting; the
   * PvP damage share; the conditions the spell leaves; and a shove.
   * Returns what it dealt.
   */
  protected legendBlow(q: SimPlayer, raw: number, by: SimPlayer, blow: LegendBlow): number {
    const element = blow.element;
    let k = this.outgoing(by, element) * (blow.crit ? by.mods.critDamage : 1) * PVP_RULES.damageShare;
    k *= this.meetLegend(q, element);
    const dealt = this.hurtPlayer(q, raw * k, `legend:${by.id}`, by, blow);
    if (dealt <= 0) return 0;
    if (blow.crit) this.emit({ t: "shake", amount: 2 });
    if (q.alive) {
      this.afflictLegend(q, blow.onHit, by, element);
      // Shoved by the blow: their own client slides them (and the room allows the extra distance).
      const push = Math.min(HIT_FEEL.legendPush.max, (blow.knockback ?? 0) * HIT_FEEL.legendPush.share);
      if (push > 0.05) {
        const a = angleTo(by.x, by.z, q.x, q.z);
        this.emit({ t: "push", id: q.id, dx: dirX(a) * push, dz: dirZ(a) * push });
        this.hooks.onPushed?.(q, push);
      }
    }
    return dealt;
  }

  /** Elements meeting on a Legend (no freezing Legends: conduct, purge and quench only). */
  private meetLegend(q: SimPlayer, element: ElementId | undefined): number {
    const st = q.status;
    let mult = 1;
    if (!element) return mult;
    if (element === "lightning" && this.time < st.soakedUntil) {
      mult *= REACTIONS.conduct.damage;
      this.react("conduct", q.x, q.z, element);
    }
    if (element === "fire" && this.time < st.soakedUntil) {
      st.soakedUntil = 0;
      this.react("quench", q.x, q.z, element);
    }
    if (element === "water" && this.time < st.burnUntil) {
      st.burnUntil = 0;
      this.react("quench", q.x, q.z, element);
    }
    if (element === "light" && this.time < st.gloomUntil) {
      mult *= REACTIONS.purge.damage;
      st.gloomUntil = 0;
      this.react("purge", q.x, q.z, element);
    }
    if (element === "dark" && this.time < st.radiantUntil) {
      mult *= REACTIONS.purge.damage;
      st.radiantUntil = 0;
      this.react("purge", q.x, q.z, element);
    }
    return mult;
  }

  /** Conditions another Legend's spell leaves (burning, soaked, gloom, radiance; shorter on a Mage who resists that element). */
  private afflictLegend(q: SimPlayer, fx: HitEffects | undefined, by: SimPlayer, element: ElementId | undefined) {
    if (!fx) return;
    const st = q.status;
    const k = resists(q.affinities, element) ? ELEMENT_RESIST.condition : 1;
    if (fx.burn && this.time >= st.soakedUntil) {
      st.burnUntil = Math.max(st.burnUntil, this.time + fx.burn.seconds * k);
      st.burnDps = Math.max(fx.burn.dps * damageMultiplier(by.classId, by.stats, by.power) * PVP_RULES.damageShare, this.time < st.burnUntil ? st.burnDps : 0);
      st.burnBy = by.id;
      if (st.burnTickAt <= this.time) st.burnTickAt = this.time + 1;
    }
    if (fx.soak) st.soakedUntil = Math.max(st.soakedUntil, this.time + fx.soak.seconds * k);
    if (fx.gloom) {
      st.gloomFactor = Math.min(this.time < st.gloomUntil ? st.gloomFactor : 1, fx.gloom.factor);
      st.gloomUntil = Math.max(st.gloomUntil, this.time + fx.gloom.seconds * k);
    }
    if (fx.radiance) {
      st.radiantFactor = Math.max(this.time < st.radiantUntil ? st.radiantFactor : 1, fx.radiance.factor);
      st.radiantUntil = Math.max(st.radiantUntil, this.time + fx.radiance.seconds * k);
    }
  }

  /** Legends a boss's moves go after (Terra: everyone on the floor; the wilds: those near it). */
  bossFoes(_m: SimMonster): SimPlayer[] {
    return this.alivePlayers();
  }

  /** Fire landed here (the dragon): the wilds set the ground alight. */
  scorch(x: number, z: number, r: number) {
    this.hooks.onScorch?.(x, z, r);
  }

  /** The Terra floor a monster's numbers (mastery, loot) come from. */
  protected floorOf(_m: SimMonster): number {
    return this.floor;
  }

  /**
   * A Revival Charm: a fallen Legend gets up where they fell with part of
   * their HP and mana, untouchable for a moment, and their uncollected rewards
   * back. Once per run. The room charges for it first.
   */
  revive(playerId: string, restore: number, invulnerableSeconds: number): boolean {
    const p = this.players.get(playerId);
    if (!p || p.alive || p.away || p.revived || !p.fallen || this.phase === "sealed") return false;
    p.alive = true;
    p.revived = true;
    p.hp = Math.max(1, Math.ceil(p.maxHp * restore));
    p.mana = Math.max(p.mana, Math.ceil(p.maxMana * restore));
    p.uncollected += p.fallen.uncollected;
    p.loot = [...p.fallen.loot, ...p.loot];
    p.xpPending += p.fallen.xpPending;
    p.fallen = null;
    p.invulnerableUntil = this.time + invulnerableSeconds;
    this.emit({ t: "revive", id: p.id, x: p.x, z: p.z });
    return true;
  }

  /** The fallen Legend's held rewards are gone for good (sent home, left, or the offer ran out). */
  forfeitFallen(playerId: string) {
    const p = this.players.get(playerId);
    if (p) p.fallen = null;
  }

  /* ---------- Monsters ---------- */

  spawn(kind: MonsterKind, x: number, z: number, spawnLeft = 0.9, scale?: { hp: number; damage: number }): SimMonster {
    const def = monsterDef(kind);
    // Bosses and their anchors have their own HP; other monsters toughen with depth. Both grow with the party.
    const custom = scale;
    const own = def.ai === "boss" || def.ai === "anchor";
    const extra = this.partySize() - 1;
    const scaleHp = custom ? 0 : own
      ? this.plan.bossHpScale * (1 + PARTY_SCALING.bossHp * extra)
      : this.plan.hpScale * (1 + PARTY_SCALING.monsterHp * extra);
    const hp = Math.round(def.hp * (custom ? custom.hp : scaleHp));
    const m: SimMonster = {
      id: this.id("m"),
      kind,
      x,
      z,
      y: 0,
      rotY: 0,
      hp,
      maxHp: hp,
      damage: def.damage * (custom ? custom.damage : this.plan.damageScale * (1 + this.might().damage)),
      radius: def.radius,
      speed: def.speed,
      anim: "spawn",
      spawnLeft,
      deadLeft: 0,
      rootedUntil: 0,
      burnUntil: 0,
      burnDps: 0,
      burnBy: null,
      burnTickAt: 0,
      slowUntil: 0,
      slowFactor: 1,
      frozenUntil: 0,
      stunUntil: 0,
      kx: 0,
      kz: 0,
      t: this.rand() * 10,
      cd: 1 + this.rand() * 1.5,
      state: "move",
      stateT: 0,
      dir: 0,
      contactReadyAt: 0,
      chargeHit: new Set(),
      markId: null,
      boss: null,
      lastHitBy: null,
      shielded: false,
      weakenUntil: 0,
      weakenFactor: 1,
      exposeUntil: 0,
      exposeFactor: 1,
      tauntBy: null,
      tauntUntil: 0,
      director: null,
      ownerId: null,
      summoned: false,
      soakUntil: 0,
      radiantUntil: 0,
      gloomUntil: 0,
      staggerUntil: 0,
      poiseLog: [],
      staggerImmuneUntil: 0,
    };
    const near = this.nearestPlayer(x, z);
    if (near) m.rotY = angleTo(x, z, near.p.x, near.p.z);
    this.monsters.set(m.id, m);
    return m;
  }

  private spawnWave(index: number) {
    const mix = this.plan.waves[index] ?? {};
    const kinds: MonsterKind[] = [];
    // A bigger party meets more monsters (rounded, never more than PARTY_SCALING.maxWave at once).
    const more = 1 + PARTY_SCALING.monsterCount * (this.partySize() - 1);
    let base = 0;
    for (const [kind, n] of Object.entries(mix) as Array<[MonsterKind, number]>) {
      base += n;
      for (let i = 0; i < Math.round(n * more); i++) kinds.push(kind);
    }
    kinds.splice(Math.max(base, PARTY_SCALING.maxWave));
    // Spawn points away from the Legends, shuffled.
    const pts = this.arena.spawns
      .filter((s) => this.alivePlayers().every((p) => Math.hypot(p.x - s.x, p.z - s.z) > 6))
      .sort(() => this.rand() - 0.5);
    kinds.forEach((kind, i) => {
      const pt = pts[i % Math.max(1, pts.length)] ?? this.arena.spawns[i % this.arena.spawns.length]!;
      this.spawn(kind, pt.x, pt.z, 0.8 + i * 0.12);
    });
    if (index > 0) this.emit({ t: "banner", title: `Wave ${index + 1} of ${this.plan.waves.length}`, sub: "More are coming" });
  }

  private spawnBoss() {
    const kind = this.plan.boss!;
    const m = this.spawn(kind, 0, -this.arena.halfD * 0.4, 1.6);
    if (kind === "warden") m.boss = { phase: 1, act: "idle", actT: 2.2, sub: 0, n: 0, spin: 0, ox: 0, oz: 0, tx: 0, tz: 0 };
    else if (hasBossScript(kind)) m.director = new BossDirector(this, m);
    this.bossId = m.id;
    this.emit({ t: "shake", amount: 10 });
  }

  addMark(mark: Omit<SimMark, "id" | "left" | "arc" | "inner" | "hazard"> & Partial<Pick<SimMark, "arc" | "inner" | "hazard">>): string {
    const id = this.id("k");
    this.marks.set(id, { arc: 0, inner: 0, hazard: false, ...mark, id, left: mark.duration });
    return id;
  }

  /** Telegraphs `marks`, then after `delay` seconds removes them and runs `land` (the hit). */
  telegraph(marks: Array<Parameters<DungeonSim["addMark"]>[0]>, delay: number, land: () => void) {
    const markIds = marks.map((mk) => this.addMark({ ...mk, duration: delay }));
    this.pending.push({ at: this.time + delay, markIds, run: land });
  }

  /** Legends standing in a shape (with their body radius); a jump doesn't save you from these. */
  playersIn(mk: Pick<SimMark, "shape" | "x" | "z" | "r" | "len" | "width" | "angle" | "arc" | "inner">): SimPlayer[] {
    const pr = PLAYER_COMBAT.radius;
    return this.alivePlayers().filter((p) => {
      const dx = p.x - mk.x;
      const dz = p.z - mk.z;
      const d = Math.hypot(dx, dz);
      switch (mk.shape) {
        case "circle":
          return d < mk.r + pr;
        case "ring":
          return d > mk.inner - pr && d < mk.r + pr;
        case "cone":
          return d < mk.r + pr && (d < 1 || angleDiff(Math.atan2(dx, dz), mk.angle) < mk.arc / 2);
        case "line": {
          const ux = dirX(mk.angle);
          const uz = dirZ(mk.angle);
          const along = dx * ux + dz * uz;
          const across = Math.abs(dx * uz - dz * ux);
          return along > -pr && along < mk.len + pr && across < mk.width / 2 + pr;
        }
        default:
          return false;
      }
    });
  }

  /** A lasting zone that hurts (dps at floor 1, scaled by depth). */
  addHazard(x: number, z: number, pool: PoolSpec, by: string) {
    const markId = this.addMark({
      shape: "circle",
      x,
      z,
      r: pool.radius,
      len: 0,
      width: 0,
      angle: 0,
      duration: pool.seconds,
      heavy: false,
      hazard: true,
    });
    this.hazards.set(markId, {
      markId,
      dps: pool.dps * this.plan.damageScale,
      until: this.time + pool.seconds,
      by,
      turn: 0,
      anchorId: null,
    });
  }

  /** A spinning beam from a monster: a line hazard that turns. */
  addBeam(from: SimMonster, angle: number, len: number, width: number, dps: number, seconds: number, turn: number) {
    const markId = this.addMark({
      shape: "line",
      x: from.x,
      z: from.z,
      r: 0,
      len,
      width,
      angle,
      duration: seconds,
      heavy: true,
      hazard: true,
    });
    this.hazards.set(markId, {
      markId,
      dps: dps * this.plan.damageScale,
      until: this.time + seconds,
      by: `${from.kind}:beam`,
      turn,
      anchorId: from.id,
    });
  }

  fireOrb(from: SimMonster, angle: number, speed: number, damage: number, radius = 0.3, kind = "orb") {
    const id = this.id("s");
    this.shots.set(id, {
      id,
      from: "monster",
      ownerId: from.id,
      ownerKind: from.kind,
      kind,
      x: from.x + dirX(angle) * (from.radius * 0.8),
      z: from.z + dirZ(angle) * (from.radius * 0.8),
      vx: dirX(angle) * speed,
      vz: dirZ(angle) * speed,
      radius,
      damage,
      crit: false,
      rangeLeft: 40,
      pierce: false,
      knockback: 0,
      hit: new Set(),
    });
  }

  moveMonster(m: SimMonster, angle: number, speed: number, dt: number) {
    if (this.time < m.rootedUntil || this.disabled(m)) return;
    const v = speed * (this.time < m.slowUntil ? m.slowFactor : 1) * dt;
    const nx = m.x + dirX(angle) * v;
    const nz = m.z + dirZ(angle) * v;
    // Terraform's walls: slide along them, never through.
    if (this.walls.size && !this.immovable(m) && this.blockedByWall(nx, nz, m.radius)) {
      if (!this.blockedByWall(nx, m.z, m.radius)) m.x = nx;
      else if (!this.blockedByWall(m.x, nz, m.radius)) m.z = nz;
      return;
    }
    m.x = nx;
    m.z = nz;
  }

  private updateMonster(m: SimMonster, dt: number) {
    m.t += dt;
    if (m.anim === "dead") {
      m.deadLeft -= dt;
      if (m.deadLeft <= 0) this.monsters.delete(m.id);
      return;
    }
    if (m.spawnLeft > 0) {
      m.spawnLeft -= dt;
      if (m.spawnLeft <= 0) m.anim = "idle";
      return;
    }
    // Knockback slides, then fades.
    m.x += m.kx * dt;
    m.z += m.kz * dt;
    const fade = Math.max(0, 1 - 9 * dt);
    m.kx *= fade;
    m.kz *= fade;

    const target = this.tauntTarget(m) ?? this.targetFor(m);
    const def = monsterDef(m.kind);
    // Frozen or stunned: it stands there, does nothing, and can't hurt anyone by touch.
    if (this.disabled(m)) {
      m.anim = "idle";
      if (def.ai !== "anchor") this.clampMonster(m);
      return;
    }
    if (m.boss) this.updateBoss(m, target, dt);
    else if (m.director) m.director.update(target, dt);
    else if (target) {
      const a = angleTo(m.x, m.z, target.p.x, target.p.z);
      switch (def.ai) {
        case "chaser":
          this.updateShade(m, target.p, target.d, a, dt);
          break;
        case "ranged":
          this.updateSentinel(m, target.p, target.d, a, dt);
          break;
        case "heavy":
          this.updateBrute(m, target.p, target.d, a, dt);
          break;
        case "archer":
          this.updateArcher(m, target.p, target.d, a, dt);
          break;
        case "caster":
          this.updateCaster(m, target.p, target.d, a, dt);
          break;
        case "exploder":
          this.updateExploder(m, target.p, target.d, a, dt);
          break;
        case "summoner":
          this.updateSummoner(m, target.p, target.d, a, dt);
          break;
        case "anchor":
          this.updateAnchor(m, dt);
          break;
        default:
          m.anim = "idle";
      }
    } else {
      this.idleMonster(m, dt);
    }
    if (def.ai !== "anchor") this.clampMonster(m);

    // Touching a Legend hurts (not while a boss is in the air).
    if (m.y < 0.6) {
      for (const p of this.alivePlayers()) {
        const d = Math.hypot(p.x - m.x, p.z - m.z);
        if (d < m.radius + PLAYER_COMBAT.radius - 0.05) {
          if (m.state === "charge" && !m.chargeHit.has(p.id)) {
            m.chargeHit.add(p.id);
            this.hurtPlayer(p, this.dmgOf(m) * 1.2, `${m.kind}:charge`);
            this.emit({ t: "shake", amount: 8 });
          } else if (this.time >= m.contactReadyAt && (def.ai === "chaser" || def.ai === "boss")) {
            m.contactReadyAt = this.time + 0.9;
            this.emit({ t: "mattack", id: m.id });
            // Scripted bosses hurt through their moves; bumping into one is a lesser hit.
            this.hurtPlayer(p, this.dmgOf(m) * (m.director ? 0.6 : 1), `${m.kind}:touch`);
          }
        }
      }
    }
  }

  /** How much of a blow a monster takes (a trial's warded echo takes less). */
  protected takenBy(_m: SimMonster): number {
    return 1;
  }

  /** HP a monster can't be brought below (0: it can fall). */
  protected hpFloor(_m: SimMonster): number {
    return 0;
  }

  /** Keeps a monster on the floor (a trial's ring is round). */
  protected clampMonster(m: SimMonster) {
    clampToArena(this.arena, m, m.radius);
  }

  /** A taunted monster goes after the Legend who taunted it, while they stand. */
  private tauntTarget(m: SimMonster): { p: SimPlayer; d: number } | null {
    if (!m.tauntBy || this.time >= m.tauntUntil) return null;
    const p = this.players.get(m.tauntBy);
    if (!p || !p.alive || p.away) return null;
    return { p, d: Math.hypot(p.x - m.x, p.z - m.z) };
  }

  /** Who a monster goes after (Terra: the nearest Legend; the wilds: only those who come close, within its leash). */
  protected targetFor(m: SimMonster): { p: SimPlayer; d: number } | null {
    return this.nearestPlayer(m.x, m.z);
  }

  /** A monster with no one to chase (Terra: stands; the wilds: wanders home). */
  protected idleMonster(m: SimMonster, _dt: number) {
    m.anim = "idle";
  }

  private updateShade(m: SimMonster, _p: SimPlayer, d: number, a: number, dt: number) {
    // Weaves as it closes in, so it's harder to line up.
    const wobble = a + Math.sin(m.t * 3) * 0.45;
    if (d > m.radius + PLAYER_COMBAT.radius - 0.1) this.moveMonster(m, wobble, m.speed, dt);
    m.rotY = a;
    m.anim = d > 1 ? "run" : "attack";
  }

  private updateSentinel(m: SimMonster, p: SimPlayer, d: number, a: number, dt: number) {
    m.rotY = a;
    if (m.state === "aim") {
      m.stateT -= dt;
      m.anim = "attack";
      if (m.stateT <= 0) {
        // Fires along the line it telegraphed: step out of it to dodge.
        this.fireOrb(m, m.dir, 7.5, this.dmgOf(m));
        this.emit({ t: "mattack", id: m.id });
        if (m.markId) this.marks.delete(m.markId);
        m.markId = null;
        m.state = "move";
        m.cd = 2.1 + this.rand() * 0.8;
      }
      return;
    }
    // Keep a comfortable distance, strafing.
    let toward = 0;
    if (d > 8.5) toward = 1;
    else if (d < 5) toward = -1;
    const strafe = a + Math.PI / 2;
    const s = Math.sin(m.t * 0.9) * 0.6;
    const vx = dirX(a) * toward + dirX(strafe) * s;
    const vz = dirZ(a) * toward + dirZ(strafe) * s;
    const len = Math.hypot(vx, vz);
    if (len > 0.05) this.moveMonster(m, Math.atan2(vx, vz), m.speed, dt);
    m.anim = len > 0.05 ? "walk" : "idle";
    m.cd -= dt;
    if (m.cd <= 0 && d < 13) {
      m.state = "aim";
      m.stateT = 0.55;
      m.dir = angleTo(m.x, m.z, p.x, p.z);
      m.markId = this.addMark({
        shape: "line",
        x: m.x,
        z: m.z,
        r: 0,
        len: Math.min(14, d + 3),
        width: 0.45,
        angle: m.dir,
        duration: 0.55,
        heavy: false,
      });
    }
  }

  private updateBrute(m: SimMonster, p: SimPlayer, d: number, a: number, dt: number) {
    switch (m.state) {
      case "move":
        m.rotY = a;
        this.moveMonster(m, a, m.speed, dt);
        m.anim = "walk";
        m.cd -= dt;
        if (m.cd <= 0 && d < 7) {
          m.dir = a;
          if (d < 2.6 || this.rand() < 0.4) {
            m.state = "slam";
            m.stateT = 0.9;
            m.markId = this.addMark({ shape: "circle", x: m.x, z: m.z, r: 2.6, len: 0, width: 0, angle: 0, duration: 0.9, heavy: true });
          } else {
            m.state = "wind";
            m.stateT = 0.8;
            m.markId = this.addMark({
              shape: "line",
              x: m.x,
              z: m.z,
              r: 0,
              len: 8.5,
              width: m.radius * 2.2,
              angle: a,
              duration: 0.8,
              heavy: true,
            });
          }
          m.anim = "attack";
        }
        break;
      case "wind":
        m.stateT -= dt;
        if (m.stateT <= 0) {
          m.state = "charge";
          m.stateT = 0.75;
          m.chargeHit.clear();
          if (m.markId) this.marks.delete(m.markId);
          m.markId = null;
        }
        break;
      case "charge": {
        m.anim = "run";
        const before = { x: m.x, z: m.z };
        m.x += dirX(m.dir) * 11 * dt;
        m.z += dirZ(m.dir) * 11 * dt;
        this.clampMonster(m);
        m.stateT -= dt;
        const stuck = Math.hypot(m.x - before.x, m.z - before.z) < 11 * dt * 0.3;
        if (m.stateT <= 0 || stuck) {
          m.state = "rest";
          m.stateT = 0.9;
          if (stuck) this.emit({ t: "shake", amount: 5 });
        }
        break;
      }
      case "slam":
        m.stateT -= dt;
        if (m.stateT <= 0) {
          if (m.markId) this.marks.delete(m.markId);
          m.markId = null;
          this.emit({ t: "mattack", id: m.id });
          this.emit({ t: "shake", amount: 9 });
          for (const pl of this.alivePlayers())
            if (Math.hypot(pl.x - m.x, pl.z - m.z) < 2.6 + PLAYER_COMBAT.radius) this.hurtPlayer(pl, this.dmgOf(m), `${m.kind}:slam`);
          const pool = monsterDef(m.kind).pool;
          if (pool) this.addHazard(m.x, m.z, pool, `${m.kind}:pool`);
          m.state = "rest";
          m.stateT = 0.8;
        }
        break;
      case "rest":
        m.anim = "idle";
        m.stateT -= dt;
        if (m.stateT <= 0) {
          m.state = "move";
          m.cd = 2.2 + this.rand() * 1.2;
        }
        break;
      default:
        m.state = "move";
    }
    void p;
  }

  /** Ranged monsters keep their distance, strafing. */
  private keepDistance(m: SimMonster, d: number, a: number, near: number, far: number, dt: number) {
    let toward = 0;
    if (d > far) toward = 1;
    else if (d < near) toward = -1;
    const strafe = a + Math.PI / 2;
    const s = Math.sin(m.t * 0.9) * 0.6;
    const vx = dirX(a) * toward + dirX(strafe) * s;
    const vz = dirZ(a) * toward + dirZ(strafe) * s;
    const len = Math.hypot(vx, vz);
    if (len > 0.05) this.moveMonster(m, Math.atan2(vx, vz), m.speed, dt);
    m.anim = len > 0.05 ? "walk" : "idle";
  }

  /** A fan of shots along telegraphed lines. */
  private updateArcher(m: SimMonster, p: SimPlayer, d: number, a: number, dt: number) {
    const def = monsterDef(m.kind);
    m.rotY = a;
    if (m.state === "aim") {
      m.stateT -= dt;
      m.anim = "attack";
      if (m.stateT <= 0) {
        const n = def.shots ?? 3;
        const spread = def.spread ?? 0.3;
        for (let i = 0; i < n; i++)
          this.fireOrb(m, m.dir + (n === 1 ? 0 : -spread / 2 + (spread * i) / (n - 1)), 8, this.dmgOf(m), 0.26, "bolt");
        this.emit({ t: "mattack", id: m.id });
        m.state = "move";
        m.cd = (def.cooldown ?? 2.5) + this.rand() * 0.8;
      }
      return;
    }
    this.keepDistance(m, d, a, 5.5, 9.5, dt);
    m.cd -= dt;
    if (m.cd <= 0 && d < 13) {
      const n = def.shots ?? 3;
      const spread = def.spread ?? 0.3;
      m.state = "aim";
      m.stateT = 0.7;
      m.dir = angleTo(m.x, m.z, p.x, p.z);
      for (let i = 0; i < n; i++)
        this.addMark({
          shape: "line",
          x: m.x,
          z: m.z,
          r: 0,
          len: Math.min(14, d + 3),
          width: 0.4,
          angle: m.dir + (n === 1 ? 0 : -spread / 2 + (spread * i) / (n - 1)),
          duration: 0.7,
          heavy: false,
        });
    }
  }

  /** Drops a telegraphed blast where a Legend stands (and a pool, for some). */
  private updateCaster(m: SimMonster, p: SimPlayer, d: number, a: number, dt: number) {
    const def = monsterDef(m.kind);
    m.rotY = a;
    if (m.state === "aim") {
      m.stateT -= dt;
      m.anim = "attack";
      if (m.stateT <= 0) m.state = "move";
      return;
    }
    this.keepDistance(m, d, a, 6, 10, dt);
    m.cd -= dt;
    if (m.cd <= 0 && d < 14) {
      m.state = "aim";
      m.stateT = 0.6;
      m.cd = (def.cooldown ?? 3) + this.rand() * 0.8;
      const r = def.blast ?? 1.6;
      const at = { x: p.x, z: p.z };
      this.emit({ t: "mattack", id: m.id });
      this.telegraph([{ shape: "circle", x: at.x, z: at.z, r, len: 0, width: 0, angle: 0, duration: 1, heavy: r > 2 }], 1.05, () => {
        for (const pl of this.playersIn({ shape: "circle", x: at.x, z: at.z, r, len: 0, width: 0, angle: 0, arc: 0, inner: 0 }))
          this.hurtPlayer(pl, this.dmgOf(m), `${m.kind}:blast`);
        if (def.pool) this.addHazard(at.x, at.z, def.pool, `${m.kind}:pool`);
        this.emit({ t: "shake", amount: r > 2 ? 6 : 3 });
      });
    }
  }

  /** Runs in, stops, flares (telegraphed) and bursts. Killing it first stops the blast. */
  private updateExploder(m: SimMonster, _p: SimPlayer, d: number, a: number, dt: number) {
    const def = monsterDef(m.kind);
    const r = def.blast ?? 2;
    if (m.state === "wind") {
      m.stateT -= dt;
      m.anim = "attack";
      if (m.stateT <= 0) {
        for (const pl of this.playersIn({ shape: "circle", x: m.x, z: m.z, r, len: 0, width: 0, angle: 0, arc: 0, inner: 0 }))
          this.hurtPlayer(pl, this.dmgOf(m), `${m.kind}:burst`);
        if (def.pool) this.addHazard(m.x, m.z, def.pool, `${m.kind}:pool`);
        this.emit({ t: "shake", amount: 7 });
        this.killMonster(m, true);
      }
      return;
    }
    m.rotY = a;
    this.moveMonster(m, a + Math.sin(m.t * 4) * 0.3, m.speed, dt);
    m.anim = "run";
    if (d < r * 0.6) {
      m.state = "wind";
      m.stateT = 0.85;
      m.markId = this.addMark({ shape: "circle", x: m.x, z: m.z, r, len: 0, width: 0, angle: 0, duration: 0.85, heavy: true });
    }
  }

  /** Keeps well back and raises others (they drop nothing). */
  private updateSummoner(m: SimMonster, _p: SimPlayer, d: number, a: number, dt: number) {
    const def = monsterDef(m.kind);
    m.rotY = a;
    if (m.state === "aim") {
      m.stateT -= dt;
      m.anim = "attack";
      if (m.stateT <= 0) m.state = "move";
      return;
    }
    this.keepDistance(m, d, a, 7, 11, dt);
    m.cd -= dt;
    if (m.cd > 0) return;
    m.cd = (def.cooldown ?? 7) + this.rand() * 1.5;
    // At most 12 on the floor, and at most 3 of its own raised at a time, so it can't bury a Legend in summons.
    const living = [...this.monsters.values()].filter((o) => o.anim !== "dead");
    const mine = living.filter((o) => o.ownerId === m.id).length;
    const n = Math.min(def.summonCount ?? 2, Math.max(0, 12 - living.length), Math.max(0, 3 - mine));
    if (n <= 0) return;
    m.state = "aim";
    m.stateT = 0.9;
    const pts: Array<{ x: number; z: number }> = [];
    for (let i = 0; i < n; i++) {
      const ang = (i * TAU) / n + this.rand();
      const pt = { x: m.x + dirX(ang) * 1.8, z: m.z + dirZ(ang) * 1.8 };
      clampToArena(this.arena, pt, 0.5);
      pts.push(pt);
    }
    this.emit({ t: "mattack", id: m.id });
    this.telegraph(
      pts.map((pt) => ({ shape: "circle" as const, x: pt.x, z: pt.z, r: 0.6, len: 0, width: 0, angle: 0, duration: 0.9, heavy: false })),
      0.9,
      () => {
        if (m.anim === "dead") return;
        for (const pt of pts) {
          const s = this.spawn(def.summons ?? "shade", pt.x, pt.z, 0.5);
          s.hp = s.maxHp = Math.round(s.maxHp * 0.7);
          s.damage *= 0.75;
          s.summoned = true;
          s.ownerId = m.id;
        }
      },
    );
  }

  /** Stands still and pulses slow orbs outward (a boss's phylactery). */
  private updateAnchor(m: SimMonster, dt: number) {
    const def = monsterDef(m.kind);
    m.anim = "idle";
    m.rotY += dt * 0.8;
    m.cd -= dt;
    if (m.cd > 0) return;
    m.cd = def.cooldown ?? 4;
    for (let i = 0; i < 6; i++) this.fireOrb(m, m.rotY + (i * TAU) / 6, 3.6, this.dmgOf(m), 0.3, "pulse");
    this.emit({ t: "mattack", id: m.id });
  }

  /* ---------- The Warden of the First Gate ---------- */

  private updateBoss(m: SimMonster, target: { p: SimPlayer; d: number } | null, dt: number) {
    const b = m.boss!;
    b.spin += dt * (b.phase === 2 ? 1.5 : 0.8);
    if (b.phase === 1 && m.hp < m.maxHp * 0.5) {
      b.phase = 2;
      this.emit({ t: "banner", title: "The Warden fractures", sub: "Its pattern quickens" });
      this.emit({ t: "shake", amount: 16 });
      this.summonAround(m, 3);
      b.act = "idle";
      b.actT = 1;
    }
    const fast = b.phase === 2 ? 1.35 : 1;
    b.actT -= dt * fast;
    if (!target) {
      m.anim = "idle";
      return;
    }
    const a = angleTo(m.x, m.z, target.p.x, target.p.z);
    if (b.act !== "slam") m.rotY = a;
    switch (b.act) {
      case "idle": {
        const toward = target.d > 7 ? 1 : target.d < 4 ? -0.6 : 0;
        if (toward) this.moveMonster(m, a, m.speed * toward, dt);
        m.anim = toward ? "walk" : "idle";
        if (b.actT <= 0) {
          const opts: BossBrain["act"][] = ["ring", "summon", "slam", "ring"];
          if (b.phase === 2) opts.push("spiral", "spiral", "slam");
          b.act = opts[Math.floor(this.rand() * opts.length)]!;
          b.n = 0;
          b.sub = 0;
          if (b.act === "slam") {
            const pad = 2.5;
            b.tx = Math.max(-this.arena.halfW + pad, Math.min(this.arena.halfW - pad, target.p.x));
            b.tz = Math.max(-this.arena.halfD + pad, Math.min(this.arena.halfD - pad, target.p.z));
            b.ox = m.x;
            b.oz = m.z;
            b.actT = SLAM_TIME;
            m.markId = this.addMark({
              shape: "circle",
              x: b.tx,
              z: b.tz,
              r: SLAM_RADIUS,
              len: 0,
              width: 0,
              angle: 0,
              duration: SLAM_TIME / fast,
              heavy: true,
            });
          } else if (b.act === "ring") {
            b.actT = 1.6;
            b.sub = 0.5; // a short warning before the first volley
            this.addMark({ shape: "circle", x: m.x, z: m.z, r: 2.2, len: 0, width: 0, angle: 0, duration: 0.5 / fast, heavy: false });
          } else if (b.act === "spiral") b.actT = 2.4;
          else b.actT = 0.9;
          m.anim = "attack";
          this.emit({ t: "mattack", id: m.id });
        }
        break;
      }
      case "ring": {
        b.sub -= dt * fast;
        // Rings with gaps a Legend can slip through (wider in phase 1); each volley turns half a gap.
        if (b.sub <= 0 && b.n < (b.phase === 2 ? 3 : 2)) {
          const count = b.phase === 2 ? 16 : 12;
          const offset = (b.n * Math.PI) / count;
          for (let i = 0; i < count; i++) this.fireOrb(m, offset + (i * TAU) / count, 5.2, 8 * this.plan.damageScale, 0.28, "ring");
          b.n++;
          b.sub = 0.42;
          this.emit({ t: "shake", amount: 2 });
        }
        if (b.actT <= 0) this.bossIdle(b);
        break;
      }
      case "spiral": {
        b.sub -= dt;
        if (b.sub <= 0) {
          for (let k = 0; k < 3; k++) this.fireOrb(m, b.spin * 2.2 + (k * TAU) / 3, 4.8, 8 * this.plan.damageScale, 0.3, "spiral");
          b.sub = 0.11;
        }
        if (b.actT <= 0) this.bossIdle(b);
        break;
      }
      case "summon": {
        if (b.n === 0) {
          b.n = 1;
          this.summonAround(m, b.phase === 2 ? 3 : 2);
          if (b.phase === 2) {
            const pt = this.arena.spawns[Math.floor(this.rand() * this.arena.spawns.length)]!;
            this.spawn("sentinel", pt.x, pt.z, 0.8);
          }
        }
        if (b.actT <= 0) this.bossIdle(b);
        break;
      }
      case "slam": {
        const k = 1 - Math.max(0, Math.min(1, b.actT / SLAM_TIME));
        m.x = b.ox + (b.tx - b.ox) * k;
        m.z = b.oz + (b.tz - b.oz) * k;
        m.y = Math.sin(k * Math.PI) * 3.2;
        m.anim = "run";
        if (b.actT <= 0) {
          m.y = 0;
          m.x = b.tx;
          m.z = b.tz;
          if (m.markId) this.marks.delete(m.markId);
          m.markId = null;
          this.emit({ t: "shake", amount: 18 });
          for (const p of this.alivePlayers())
            if (Math.hypot(p.x - m.x, p.z - m.z) < SLAM_RADIUS + PLAYER_COMBAT.radius)
              this.hurtPlayer(p, 24 * this.plan.damageScale, "warden:slam");
          for (let i = 0; i < 12; i++) this.fireOrb(m, (i * TAU) / 12, 6, 9 * this.plan.damageScale, 0.3, "ring");
          this.bossIdle(b);
        }
        break;
      }
    }
  }

  private bossIdle(b: BossBrain) {
    b.act = "idle";
    b.actT = 1.3 + this.rand() * 0.8;
  }

  private summonAround(m: SimMonster, count: number) {
    const minions = [...this.monsters.values()].filter((o) => o.kind !== "warden" && o.anim !== "dead").length;
    const room = Math.max(0, 8 - minions);
    for (let i = 0; i < Math.min(count, room); i++) {
      const a = (i * TAU) / count;
      const p = { x: m.x + dirX(a) * 3, z: m.z + dirZ(a) * 3 };
      clampToArena(this.arena, p, 0.5);
      // Summoned shades are echoes: weaker than the floor's own.
      const shade = this.spawn("shade", p.x, p.z, 0.7);
      shade.hp = shade.maxHp = Math.round(shade.maxHp * 0.6);
      shade.summoned = true;
    }
  }

  private bossDefeated(m: SimMonster) {
    for (const o of this.monsters.values()) if (o !== m && o.anim !== "dead") this.killMonster(o, true);
    this.shots.clear();
    this.marks.clear();
    this.hazards.clear();
    this.pending = [];
    // Canon: boss loot goes to every Legend present; the killing blow gets a bonus drop roll.
    // The party's highest Luck helps everyone present in that party (growth/loot.ts BOSS_LUCK).
    for (const p of this.alivePlayers()) this.giveLoot(p, "boss", m.x, m.z, this.floor, this.partyBossLuck(this.teamOf(p)));
    this.powerShards(m);
    const killer = m.lastHitBy ? this.players.get(m.lastHitBy) : undefined;
    this.hooks.onBossDown?.(m.kind, killer?.alive && !killer.away ? killer : undefined, this.alivePlayers());
    if (killer?.alive && !killer.away) {
      const bonus = Math.max(1, Math.round(this.plan.killingBlowBonus * (0.5 + this.rand()) * killer.fx.nexiumGain));
      killer.uncollected += bonus;
      this.emit({ t: "loot", amount: bonus, x: m.x, z: m.z, id: killer.id, bonus: true });
      const extra = this.giveLoot(killer, "bonus", m.x, m.z, this.floor, this.partyBossLuck(this.teamOf(killer)));
      const prize = extra.find((d) => d.kind === "gear");
      this.emit({
        t: "banner",
        title: "Killing blow",
        sub: `${killer.name} wins the bonus roll: ${prize ? `${prize.name} and ` : ""}${bonus} Nexium`,
      });
    }
    for (const p of this.alivePlayers()) this.heal(p.id, p.maxHp * CLEAR_HEAL, 0);
    this.emit({ t: "shake", amount: 26 });
    const name = monsterDef(m.kind).name;
    this.emit({
      t: "banner",
      title: this.floor === 10 ? "The Warden falls" : `${name} falls`,
      sub: this.floor === 10 ? "The first gate stands open" : `Floor ${this.floor} · Checkpoint reached · The way down is open`,
    });
    this.phase = "cleared";
    this.exitOpen = true;
    this.addChest(true);
    this.floorDone(true);
  }

  /** The floor's summary (damage and kills, most damage first), its XP, and the floor-cleared hook. */
  private floorDone(boss: boolean) {
    const rows = [...this.players.values()]
      .map((p) => ({ id: p.id, name: p.name, damage: p.floorDamage, kills: p.floorKills, alive: p.alive }))
      .sort((a, b) => b.damage - a.damage);
    this.emit({ t: "summary", floor: this.floor, rows });
    this.hooks.onFloorXp?.(this.floorXp(boss));
    this.hooks.onFloorCleared?.(boss, this.alivePlayers());
  }

  /**
   * Each standing Legend's XP for the floor (canon: XP on floor completion):
   * kill XP gathered here, the clear or the boss, a first-clear bonus, then
   * their share of the work in a party, their level and the per-floor cap
   * (growth/xp.ts). Fallen Legends get none.
   */
  floorXp(boss: boolean): FloorXpAward[] {
    const inFight = [...this.players.values()].filter((p) => !p.away);
    const work = (p: SimPlayer) => p.floorDamage + 0.5 * p.floorTaken;
    const awards: FloorXpAward[] = [];
    for (const p of this.alivePlayers()) {
      // Each Legend's share of the work is measured within their own party (strangers on a shared floor don't dilute it).
      const team = inFight.filter((q) => this.groupOf(q) === this.groupOf(p));
      const total = team.reduce((n, q) => n + work(q), 0);
      const first = this.floor > p.deepestFloor;
      const base = p.xpPending + (boss ? bossXp(this.floor) : clearXp(this.floor)) + (first ? discoveryXp(this.floor) : 0);
      const night = this.night ? Math.round(base * NIGHT_BONUS.xp) : base;
      // Canon First Blood: a Legend who shared a boss's first server-wide fall gains ×1.2 on its floors for good.
      const raw = p.firstBlood?.has(bandOf(this.floor).boss ?? "") ? Math.round(night * FIRST_BLOOD_XP) : night;
      const xp = floorAward(raw, p.level, this.floor, contributionFactor(work(p), total, team.length), boss);
      p.xpPending = 0;
      if (first) p.deepestFloor = this.floor;
      awards.push({ player: p, xp, floor: this.floor });
      if (xp > 0) this.emit({ t: "xp", id: p.id, amount: xp });
    }
    return awards;
  }

  /**
   * Canon's Special Powers: a power's boss can yield its bound Power Shard to
   * each Legend who stood against it (the killing blow rolls again; a Legend's
   * first win over a dungeon boss always yields one). Into the run bag, so
   * falling still loses it (canon).
   */
  private shardRand = (() => {
    let x = (Date.now() ^ 0x9e3779b9) >>> 0 || 1;
    return () => {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      return x / 4294967296;
    };
  })();

  protected powerShards(m: SimMonster) {
    const power = POWER_OF_BOSS[m.kind];
    if (!power) return;
    const present = this.alivePlayers().filter((p) => this.floors || Math.hypot(p.x - m.x, p.z - m.z) < 25);
    // Its own random draws, so a power's boss never shifts the fight's own luck.
    const roll = this.shardRand;
    for (const p of present) {
      const first = this.floors && this.floor > p.deepestFloor;
      let count = first || roll() < SHARD_DROP.chance ? 1 : 0;
      if (m.lastHitBy === p.id && roll() < SHARD_DROP.killingBlow) count++;
      if (!count) continue;
      p.loot.push({ kind: "shard", power, count });
      this.emit({ t: "drop", id: p.id, x: m.x, z: m.z, items: [{ kind: "shard", name: `${POWERS[power].name.split(" ")[0]} Shard`, count, rarity: "legendary" }] });
    }
  }

  /** Rolls one Legend's loot (growth/loot.ts) into their run bag and shows the find. */
  protected giveLoot(p: SimPlayer, source: LootSource, x: number, z: number, floor = this.floor, bossLuck = 0): DropView[] {
    const tilt = Math.min(1, p.fx.rarityTilt + this.might().rarityTilt);
    const drops = rollLoot(source, floor, p.classId, tilt, this.rand, {
      hiddenFind: source === "chest" ? p.fx.hiddenLoot : 0,
      bossLuck,
      terra: this.hooks.terra ?? false,
    });
    if (this.hooks.skillDrops) {
      // Its own random draws, so books never shift the fight's other luck.
      const book = rollSkillDrop(source, floor, p.classId, tilt, this.shardRand);
      if (book) drops.push({ kind: "book", skill: book, count: 1 });
      // Canon "skill fragments": a shard of a core this Legend doesn't know yet.
      const fragment = rollFragment(source, floor, p.classId, p.skills, tilt, this.shardRand);
      if (fragment) drops.push({ kind: "fragment", skill: fragment, count: 1 });
    }
    if (!drops.length) return [];
    p.loot.push(...drops);
    const items: DropView[] = drops.map((d) =>
      d.kind === "gear"
        ? { kind: "gear", name: gearName(d.item), count: 1, rarity: d.item.rarity }
        : d.kind === "shard"
          ? { kind: "shard", name: `${POWERS[d.power].name.split(" ")[0]} Shard`, count: d.count, rarity: "legendary" as const }
          : d.kind === "book"
            ? { kind: "book", name: bookName(d.skill), count: d.count, rarity: SKILLS[d.skill] ? bookRarity(SKILLS[d.skill]!) : ("rare" as const) }
            : d.kind === "fragment"
              ? { kind: "fragment", name: fragmentName(d.skill), count: d.count, rarity: "elite" as const }
              : { kind: d.kind, name: d.kind === "material" ? (MATERIALS[d.id]?.name ?? d.id) : (ITEMS[d.id]?.name ?? d.id), count: d.count },
    );
    this.emit({ t: "drop", id: p.id, x, z, items });
    return items;
  }

  /** Boss luck for the Legends present: from the highest Luck among them (diminishing, capped). */
  protected partyBossLuck(present: SimPlayer[]): number {
    return bossLuckOf(present.reduce((n, p) => Math.max(n, p.stats.luck), 0));
  }

  /** Bank the run's loot for one Legend (the room saves it first). */
  takeLoot(playerId: string): LootDrop[] {
    const p = this.players.get(playerId);
    if (!p) return [];
    const out = p.loot;
    p.loot = [];
    return out;
  }

  private addChest(gold: boolean) {
    const id = this.id("c");
    this.chests.set(id, { id, x: this.arena.chest.x, z: this.arena.chest.z, gold, nexium: this.plan.chestNexium, opened: false });
  }

  /* ---------- Tick ---------- */

  step(dt: number) {
    this.time += dt;

    // Players: mana comes back (slowly, and far more slowly in a fight: MANA_RULES); buffs run out; another Legend's fire burns.
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const rate = p.fx.manaRegen * (this.time < p.status.combatUntil ? MANA_RULES.combatShare[p.classId] : 1);
      p.mana = Math.min(p.maxMana, p.mana + rate * dt);
      if (this.time >= p.wardUntil) p.wardLeft = 0;
      const st = p.status;
      if (this.time < st.burnUntil && this.time >= st.burnTickAt) {
        st.burnTickAt = this.time + 1;
        // Burning never fells a Legend on its own.
        const tick = Math.min(Math.round(st.burnDps * damageTakenMultiplier(p.stats)), Math.max(0, Math.ceil(p.hp) - 1));
        if (tick > 0) {
          p.hp -= tick;
          this.emit({ t: "dmg", id: p.id, amount: tick, crit: false, x: p.x, z: p.z, player: true, el: "fire" });
        }
      }
    }

    // Phases.
    if (!this.floors) {
      // The wilds: always in the fight; their own spawning.
    } else if (this.phase === "intro") {
      this.phaseT -= dt;
      if (this.phaseT <= 0) {
        this.phase = "fight";
        if (this.plan.boss) this.spawnBoss();
        else this.spawnWave(0);
      }
    } else if (this.phase === "fight" && !this.plan.boss) {
      const living = [...this.monsters.values()].some((m) => m.anim !== "dead");
      if (!living) {
        if (this.wave + 1 < this.plan.waves.length) {
          this.waveDelay += dt;
          if (this.waveDelay > 1.1) {
            this.waveDelay = 0;
            this.wave++;
            this.spawnWave(this.wave);
          }
        } else {
          this.clearFloor();
        }
      }
    }

    if (this.floors && this.phase === "fight") this.springSpikes();

    for (const m of [...this.monsters.values()]) this.updateMonster(m, dt);
    this.separateMonsters();
    this.updateShots(dt);
    this.updateTraps(dt);
    this.updateBurns();
    this.updateFields(dt);
    this.updateWalls(dt);
    this.updateTurrets(dt);
    this.runPending();
    this.updateHazards(dt);
    for (const k of [...this.marks.values()]) {
      k.left -= dt;
      if (k.left <= -0.05) this.marks.delete(k.id);
    }
    this.openChests();
  }

  /** Telegraphed attacks whose time has come. */
  private runPending() {
    if (!this.pending.length) return;
    const due = this.pending.filter((x) => x.at <= this.time);
    if (!due.length) return;
    this.pending = this.pending.filter((x) => x.at > this.time);
    for (const x of due) {
      for (const id of x.markIds) this.marks.delete(id);
      x.run();
    }
  }

  private updateHazards(dt: number) {
    for (const h of [...this.hazards.values()]) {
      const mk = this.marks.get(h.markId);
      const anchor = h.anchorId ? this.monsters.get(h.anchorId) : null;
      if (!mk || this.time >= h.until || (h.anchorId && (!anchor || anchor.anim === "dead"))) {
        this.hazards.delete(h.markId);
        this.marks.delete(h.markId);
        continue;
      }
      if (anchor) {
        mk.x = anchor.x;
        mk.z = anchor.z;
      }
      mk.angle += h.turn * dt;
      for (const p of this.playersIn(mk)) {
        // A tick every half second, however many zones a Legend stands in.
        if ((this.hazardTickAt.get(p.id) ?? -1) + 0.5 > this.time) continue;
        this.hazardTickAt.set(p.id, this.time);
        this.hurtPlayer(p, h.dps * 0.5, h.by);
      }
    }
  }

  /** Spike tiles (Rare floors and deeper) spring on a timer, telegraphed. */
  private springSpikes() {
    if (this.time < this.trapsAt || !this.arena.spikes.length) return;
    this.trapsAt = this.time + this.plan.traps.every;
    const marks = this.arena.spikes.map((c) => ({
      shape: "circle" as const,
      x: c.x,
      z: c.z,
      r: c.r,
      len: 0,
      width: 0,
      angle: 0,
      duration: 0.9,
      heavy: false,
    }));
    this.telegraph(marks, 0.9, () => {
      const hit = new Set<SimPlayer>();
      for (const mk of marks) for (const p of this.playersIn({ ...mk, arc: 0, inner: 0 })) hit.add(p);
      for (const p of hit) this.hurtPlayer(p, 10 * this.plan.damageScale, "trap:spikes");
    });
  }

  private clearFloor() {
    this.phase = "cleared";
    this.exitOpen = true;
    for (const p of this.alivePlayers()) {
      if (this.plan.clearNexium > 0) {
        const amount = Math.round(this.plan.clearNexium * p.fx.nexiumGain);
        p.uncollected += amount;
        this.emit({ t: "loot", amount, x: p.x, z: p.z, id: p.id });
      }
      this.heal(p.id, p.maxHp * CLEAR_HEAL, 0);
    }
    this.addChest(false);
    this.emit({ t: "banner", title: `Floor ${this.floor} cleared`, sub: "Open the chest, then go down, or return to bank your Nexium" });
    this.floorDone(false);
  }

  private separateMonsters() {
    const list = [...this.monsters.values()].filter((m) => m.anim !== "dead" && m.y < 0.5);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!;
        const b = list[j]!;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        const min = a.radius + b.radius;
        if (d < min && d > 1e-4) {
          const push = (min - d) / 2;
          const wa = this.immovable(a) ? 0 : 1;
          const wb = this.immovable(b) ? 0 : 1;
          a.x -= (dx / d) * push * wa;
          a.z -= (dz / d) * push * wa;
          b.x += (dx / d) * push * wb;
          b.z += (dz / d) * push * wb;
        }
      }
    }
  }

  private immovable(m: SimMonster) {
    const ai = monsterDef(m.kind).ai;
    return ai === "boss" || ai === "anchor";
  }

  private updateShots(dt: number) {
    for (const s of [...this.shots.values()]) {
      const step = Math.hypot(s.vx, s.vz) * dt;
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      s.rangeLeft -= step;
      if (s.rangeLeft <= 0 || blocksShot(this.arena, s.x, s.z, s.radius)) {
        this.shots.delete(s.id);
        continue;
      }
      if (s.from === "player") {
        // Earth stops lightning: a lightning bolt grounds on a stone wall.
        if (s.element === "lightning" && this.walls.size && this.blockedByWall(s.x, s.z, s.radius)) {
          this.react("ground", s.x, s.z, "lightning");
          this.shots.delete(s.id);
          continue;
        }
        const owner = this.players.get(s.ownerId);
        if (owner && this.shotHitsFoe(s, owner)) continue;
        for (const m of this.monsters.values()) {
          if (m.anim === "dead" || m.spawnLeft > 0 || s.hit.has(m.id) || m.y > 1.5) continue;
          if (Math.hypot(m.x - s.x, m.z - s.z) < m.radius + s.radius) {
            s.hit.add(m.id);
            if (owner) {
              const dealt = this.hurtMonster(m, s.damage, s.crit, owner, s.knockback, s.element, s.onHit, s.poise ?? 1, { x: s.x - s.vx * 0.05, z: s.z - s.vz * 0.05 });
              if (s.lifesteal && dealt > 0) this.healPlayer(owner, Math.round(dealt * s.lifesteal * owner.mods.heal), owner);
              if (s.burst) this.burstAt(s, owner, m.id);
            }
            if (!s.pierce) {
              this.shots.delete(s.id);
              break;
            }
          }
        }
      } else {
        if (this.walls.size && this.blockedByWall(s.x, s.z, s.radius)) {
          this.emit({ t: "block", id: s.id, x: s.x, z: s.z });
          this.shots.delete(s.id);
          continue;
        }
        for (const p of this.alivePlayers()) {
          if (p.y > 0.9) continue; // a well-timed jump clears a low orb
          if (Math.hypot(p.x - s.x, p.z - s.z) < PLAYER_COMBAT.radius + s.radius) {
            this.hurtPlayer(p, s.damage, `${s.ownerKind}:${s.kind}`);
            this.shots.delete(s.id);
            break;
          }
        }
      }
    }
  }

  /** A Legend's shot reaching another Legend it may hurt: true if the shot is spent. */
  private shotHitsFoe(s: SimShot, owner: SimPlayer): boolean {
    for (const q of this.foesOf(owner)) {
      if (s.hit.has(q.id) || q.y > 1.5) continue;
      if (Math.hypot(q.x - s.x, q.z - s.z) >= PLAYER_COMBAT.radius + s.radius) continue;
      s.hit.add(q.id);
      this.hurtFoe(q, s.damage, s.crit, owner, s.element, { onHit: s.onHit, knockback: s.knockback });
      if (s.burst) this.burstAt(s, owner, q.id);
      if (!s.pierce) {
        this.shots.delete(s.id);
        return true;
      }
    }
    return false;
  }

  /** A spell burst where a shot hit (Fireball): the rest of the blast catches everything near. */
  private burstAt(s: SimShot, owner: SimPlayer, hitId: string) {
    const b = s.burst!;
    this.emit({ t: "burst", x: s.x, z: s.z, r: b.radius, ...(s.element ? { el: s.element } : {}) });
    for (const m of this.monsters.values()) {
      if (m.id === hitId || m.anim === "dead" || m.spawnLeft > 0) continue;
      if (Math.hypot(m.x - s.x, m.z - s.z) < b.radius + m.radius) this.hurtMonster(m, s.damage * b.share, false, owner, 0.3, s.element, s.onHit);
    }
    for (const q of this.foesOf(owner)) {
      if (q.id === hitId) continue;
      if (Math.hypot(q.x - s.x, q.z - s.z) < b.radius + PLAYER_COMBAT.radius) this.hurtFoe(q, s.damage * b.share, false, owner, s.element, { onHit: s.onHit });
    }
  }

  /** Burning monsters take their burn once a second. */
  private updateBurns() {
    for (const m of this.monsters.values()) {
      if (m.anim === "dead" || this.time >= m.burnUntil || this.time < m.burnTickAt) continue;
      m.burnTickAt = this.time + 1;
      const by = m.burnBy ? this.players.get(m.burnBy) : undefined;
      // Burning ticks don't add mastery: only the spell's own hits do.
      if (by) this.hurtMonster(m, m.burnDps, false, by, 0);
    }
  }

  private updateFields(dt: number) {
    for (const f of [...this.fields.values()]) {
      f.left -= dt;
      if (f.left <= 0) {
        this.fields.delete(f.id);
        continue;
      }
      // A whirlpool or a cyclone draws foes to its middle.
      if (f.pull) {
        for (const m of this.monsters.values()) {
          if (m.anim === "dead" || m.spawnLeft > 0 || this.immovable(m) || m.y > 1.5) continue;
          const d = Math.hypot(m.x - f.x, m.z - f.z);
          if (d > f.r + m.radius || d < 0.35) continue;
          const k = Math.min(d - 0.3, (f.pull * dt) / (monsterDef(m.kind).ai === "heavy" ? 3 : 1));
          m.x -= ((m.x - f.x) / d) * k;
          m.z -= ((m.z - f.z) / d) * k;
        }
      }
      f.nextTick -= dt;
      if (f.nextTick > 0) continue;
      f.nextTick += f.tick;
      const owner = this.players.get(f.ownerId);
      if (!owner) continue;
      // A cyclone in the wilds carries any fire it passes over.
      if (f.element === "wind") this.hooks.onWindFire?.(f.x, f.z, f.r);
      if (f.damage > 0 && f.mode === "all") {
        const mult = damageMultiplier(owner.classId, owner.stats, owner.power);
        for (const q of this.foesOf(owner)) if (Math.hypot(q.x - f.x, q.z - f.z) < f.r + PLAYER_COMBAT.radius)
          this.hurtFoe(q, f.look === "disintegration" ? Math.min(f.damage * mult, q.maxHp * 0.5) : f.damage * mult, false, owner, f.element, { onHit: f.onHit });
      }
      const inside = [...this.monsters.values()].filter(
        (m) => m.anim !== "dead" && m.spawnLeft <= 0 && m.y < 1.5 && Math.hypot(m.x - f.x, m.z - f.z) < f.r + m.radius,
      );
      if (!inside.length) continue;
      const mult = damageMultiplier(owner.classId, owner.stats, owner.power);
      const targets = f.mode === "strike" ? [inside[Math.floor(this.rand() * inside.length)]!] : inside;
      for (const m of targets) {
        if (f.damage > 0) {
          const crit = f.mode === "strike" && this.rand() < this.critOf(owner, 0.05);
          const raw = f.damage * mult * (crit ? PLAYER_COMBAT.critMultiplier : 1);
          // Boss/anchor immunity to absolute erasure; ordinary foes can be
          // destroyed, but high-HP bosses lose at most 15% per cast.
          const dmg = f.look === "disintegration" && this.immovable(m)
            // Immovable bosses resist deletion, but a higher Mana sacrifice
            // raises even the per-cast cap (15% at 1500 Mana, max 30%).
            ? Math.min(raw, m.maxHp * Math.min(0.30, 0.15 * disintegrationManaPower(owner.maxMana))) : raw;
          this.hurtMonster(m, dmg, crit, owner, 0, f.element, f.onHit);
          if (f.mode === "strike") this.emit({ t: "burst", x: m.x, z: m.z, r: 0.9, ...(f.element ? { el: f.element } : {}) });
        } else this.applyHit(m, f.onHit, owner);
      }
    }
  }

  private updateWalls(dt: number) {
    for (const w of [...this.walls.values()]) {
      w.left -= dt;
      if (w.left <= 0) this.walls.delete(w.id);
    }
  }

  /** Clockwork Turrets fire at the nearest monster in range. */
  private updateTurrets(dt: number) {
    for (const u of [...this.turrets.values()]) {
      u.left -= dt;
      const owner = this.players.get(u.ownerId);
      if (u.left <= 0 || !owner) {
        this.turrets.delete(u.id);
        continue;
      }
      u.next -= dt;
      if (u.next > 0) continue;
      let target: SimMonster | null = null;
      let best = u.range;
      for (const m of this.monsters.values()) {
        if (m.anim === "dead" || m.spawnLeft > 0 || m.y > 1.5) continue;
        const d = Math.hypot(m.x - u.x, m.z - u.z);
        if (d < best) {
          best = d;
          target = m;
        }
      }
      if (!target) {
        u.next = 0.2;
        continue;
      }
      u.next = u.interval;
      const aim = angleTo(u.x, u.z, target.x, target.z);
      u.rotY = aim;
      const crit = this.rand() < this.critOf(owner, u.critBonus);
      const id = this.id("s");
      this.shots.set(id, {
        id,
        from: "player",
        ownerId: owner.id,
        ownerKind: "legend",
        kind: "turret-bolt",
        x: u.x + dirX(aim) * 0.4,
        z: u.z + dirZ(aim) * 0.4,
        vx: dirX(aim) * 18,
        vz: dirZ(aim) * 18,
        radius: 0.2,
        damage: u.damage * damageMultiplier(owner.classId, owner.stats, owner.power) * (crit ? PLAYER_COMBAT.critMultiplier : 1),
        crit,
        rangeLeft: u.range + 1,
        pierce: false,
        knockback: 0.15,
        hit: new Set(),
        ...(u.onHit ? { onHit: u.onHit } : {}),
      });
    }
  }

  private updateTraps(dt: number) {
    for (const t of [...this.traps.values()]) {
      t.left -= dt;
      if (t.left <= 0) {
        this.traps.delete(t.id);
        continue;
      }
      for (const m of this.monsters.values()) {
        if (m.anim === "dead" || m.spawnLeft > 0 || m.y > 0.5) continue;
        if (Math.hypot(m.x - t.x, m.z - t.z) < t.r + m.radius) {
          const owner = this.players.get(t.ownerId);
          // A keg blasts everything around; a snare catches the one that stepped in.
          const caught = t.blast
            ? [...this.monsters.values()].filter((q) => q.anim !== "dead" && q.spawnLeft <= 0 && Math.hypot(q.x - t.x, q.z - t.z) < t.blast! + q.radius)
            : [m];
          if (t.blast) {
            this.emit({ t: "burst", x: t.x, z: t.z, r: t.blast });
            this.emit({ t: "shake", amount: 4 });
          }
          for (const q of caught) {
            if (owner) {
              this.hurtMonster(q, t.damage * damageMultiplier(owner.classId, owner.stats, owner.power), false, owner, t.blast ? 1.2 : 0, undefined, { root: t.root });
            } else q.rootedUntil = this.time + (monsterDef(q.kind).ai === "boss" ? t.root * 0.4 : t.root);
          }
          this.traps.delete(t.id);
          break;
        }
      }
    }
  }

  private openChests() {
    for (const c of this.chests.values()) {
      if (c.opened) continue;
      const opener = this.alivePlayers().find((p) => Math.hypot(p.x - c.x, p.z - c.z) < 1.7);
      if (!opener) continue;
      c.opened = true;
      for (const p of this.alivePlayers()) {
        const amount = Math.round(c.nexium * p.fx.nexiumGain * this.might().nexium);
        p.uncollected += amount;
        this.emit({ t: "loot", amount, x: c.x, z: c.z, id: p.id });
        // Each Legend rolls their own chest loot; Perception may spot a hidden extra find.
        this.giveLoot(p, "chest", c.x, c.z);
      }
      this.hooks.onChest?.(1, this.alivePlayers());
    }
  }

  emit(e: CombatEvent) {
    this.events.push(e);
  }

  drainEvents(): CombatEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }
}
