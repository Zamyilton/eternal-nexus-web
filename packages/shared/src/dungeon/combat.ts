// Class combat for the Terra dungeon: one basic attack per class, plus the
// starter skills taught in Aetheria (economy.ts SKILLS). Skills stay
// class-locked (canon); a Legend can only use skills they have learned.
//
// Canon fixes the identities (Swordsman frontline, Mage arcane, Merchant
// gadgets/traps/luck crits per CLAUDE.md) and that skills cost mana; every
// number here is a placeholder to tune (docs/decisions.md).

import { POWER_COMBAT } from "../powers";
import { RARE_SKILL_COMBAT } from "../rareSkills";
import type { ClassId } from "../classes";
import type { ElementId } from "../magic";
import type { StatBlock } from "../stats";
import { critChanceOf, damageMultiplierOf, damageTakenOf } from "../growth/statMath";

export type AttackShape =
  | { kind: "melee"; range: number; arc: number }
  | { kind: "shot"; speed: number; range: number; radius: number; pierce: boolean };

export interface AttackDef {
  id: string;
  name: string;
  damage: number;
  /** Seconds between uses. */
  cooldown: number;
  manaCost: number;
  shape: AttackShape;
  /** Extra critical-hit chance on top of the Legend's base (0–1). */
  critBonus: number;
  /** Push-back on hit, metres. */
  knockback: number;
  /** An elemental spell: counts towards mastery of this element when it hits (magic.ts). */
  element?: ElementId;
  /** What else a hit does (burning, slowing, freezing, stunning, rooting). */
  onHit?: HitEffects;
  /** A shot that bursts where it hits, hurting everything within `radius` for `share` of its damage. */
  burst?: { radius: number; share: number };
  /** Heals the attacker for this share of the damage dealt (Smite). */
  lifesteal?: number;
  /** Shots: fire `count` of them fanned across `arc` radians (Fan of Bolts). */
  spread?: { count: number; arc: number };
  /** How hard it staggers (hitFeel.ts): 1 for most blows, more for heavy ones. */
  poise?: number;
}

/**
 * Conditions a hit can leave on a monster. Bosses shrug them off faster
 * (STATUS_BOSS_SHARE of the time). Burning stacks by refreshing, not adding.
 */
export interface HitEffects {
  /** Damage per second for a while (fire). */
  burn?: { dps: number; seconds: number };
  /** Moves at `factor` of its speed (ice). */
  slow?: { factor: number; seconds: number };
  /** Can't move or act (ice). */
  freeze?: number;
  /** Can't act, staggered (lightning, earth, a shield bash). */
  stun?: number;
  /** Can't move, still attacks (earth, traps). */
  root?: number;
  /** Deals `factor` of its damage for a while (curses). */
  weaken?: { factor: number; seconds: number };
  /** Takes `factor` damage for a while (exposed weak points, curses). */
  expose?: { factor: number; seconds: number };
  /** Turns on the Legend who hit it, for this long (a Guardian's taunt). */
  taunt?: number;
  /** Soaked (water): lightning leaps between soaked foes and hits them harder; burning is put out. */
  soak?: { seconds: number };
  /** Radiant (light): takes `factor` damage for a while; dark burns the mark away. */
  radiance?: { factor: number; seconds: number };
  /** In gloom (dark): deals `factor` of its damage for a while; light burns the mark away. */
  gloom?: { factor: number; seconds: number };
}

/** Bosses keep this share of any freeze, stun, root or slow. */
export const STATUS_BOSS_SHARE = 0.35;

/** How the Church's healing works for each class: Mages heal fullest; other classes heal less and less often (canon: Mages have the deepest mana). */
export const HEALING_BY_CLASS: Record<ClassId, { power: number; cooldown: number; mana: number }> = {
  mage: { power: 1, cooldown: 1, mana: 1 },
  swordsman: { power: 0.75, cooldown: 1.5, mana: 1.3 },
  merchant: { power: 0.75, cooldown: 1.5, mana: 1.3 },
};

/** Combat numbers for every Legend in the dungeon. */
export const PLAYER_COMBAT = {
  radius: 0.45,
  /** Mana regained per second at base Stamina, out of a fight (growth/statMath.ts manaRegenOf; MANA_RULES for in a fight). */
  manaRegen: 1.5,
  /** Seconds a Legend can't be hit again after taking damage. */
  invulnerableAfterHit: 0.4,
  baseCrit: 0.08,
  critMultiplier: 1.8,
  /** Seconds between potions. */
  potionCooldown: 1.5,
} as const;

export const BASIC_ATTACKS: Record<ClassId, AttackDef> = {
  swordsman: {
    id: "sword-strike",
    name: "Sword strike",
    damage: 15,
    cooldown: 0.45,
    manaCost: 0,
    shape: { kind: "melee", range: 2.3, arc: (130 * Math.PI) / 180 },
    critBonus: 0,
    knockback: 0.6,
  },
  mage: {
    id: "staff-bolt",
    name: "Staff bolt",
    damage: 11,
    cooldown: 0.55,
    manaCost: 0,
    shape: { kind: "shot", speed: 15, range: 12, radius: 0.28, pierce: false },
    critBonus: 0,
    knockback: 0.25,
  },
  merchant: {
    id: "crossbow-bolt",
    name: "Crossbow bolt",
    damage: 9,
    cooldown: 0.5,
    manaCost: 0,
    shape: { kind: "shot", speed: 18, range: 11, radius: 0.22, pierce: false },
    // Luck-driven crits (CLAUDE.md): Merchants crit far more often.
    critBonus: 0.17,
    knockback: 0.2,
  },
};

export type SkillEffect =
  | { kind: "attack"; attack: AttackDef }
  /** Takes less damage for a while. */
  | { kind: "guard"; reduction: number; duration: number }
  /** Absorbs damage for a while (with `radius`: every ally that close too). */
  | { kind: "ward"; absorb: number; duration: number; radius?: number }
  /** A trap at the Legend's feet: the first monster to step in is rooted and hurt (with `blast`: everything that close). */
  | { kind: "trap"; damage: number; rootSeconds: number; radius: number; lifetime: number; blast?: number }
  /**
   * A lasting area where aimed (up to `castRange` away), or at the Legend's feet
   * (castRange 0). "all": every monster inside is hit each tick; "strike": one
   * random monster inside is struck each tick. `cloak`: the Legend is hidden
   * from monsters for that long (smoke).
   */
  | {
      kind: "zone";
      element?: ElementId;
      radius: number;
      seconds: number;
      tick: number;
      damage: number;
      mode: "all" | "strike";
      castRange: number;
      onHit?: HitEffects;
      cloak?: number;
      look: string;
      /** Draws foes inside towards the middle, metres per second (Cyclone, Maelstrom). */
      pull?: number;
    }
  /** Lightning that leaps: the first foe in front within `range`, then up to `jumps` more, each within `jumpRange` of the last. */
  | { kind: "chain"; element: ElementId; range: number; arc: number; jumps: number; jumpRange: number; damage: number; falloff: number; onHit: HitEffects }
  /** Spikes (or a cut of force, a beam, a thrust) along a line from the Legend, landing after `delay`. */
  | {
      kind: "line";
      element?: ElementId;
      len: number;
      width: number;
      delay: number;
      damage: number;
      onHit: HitEffects;
      look?: "spikes" | "slash" | "beam" | "thrust";
      /** Push-back on hit, metres (0.3 if not given). */
      knockback?: number;
      poise?: number;
    }
  /** A wall across the aim, `castRange` ahead at most: monsters can't pass it and their shots break on it. */
  | { kind: "wall"; element?: ElementId; len: number; thick: number; seconds: number; castRange: number; look?: "stone" | "wood" }
  /** Healing (the Church): the Legend, the most wounded ally in reach, or everyone close by. */
  | { kind: "heal"; target: "self" | "ally" | "area"; amount: number; radius: number }
  /** The light orb: on or off. */
  | { kind: "light" }
  /** For `window` seconds the next blow is turned aside and answered (counter damage and a stun). */
  | { kind: "parry"; window: number; counter: number; stun: number }
  /** A gadget that fires at the nearest monster every `interval` seconds for a while. */
  | { kind: "turret"; seconds: number; interval: number; damage: number; range: number; critBonus: number; onHit?: HitEffects; look?: "turret" | "drone" | "arc" | "battery" }
  /**
   * For `seconds`, the Legend (or, "party", everyone within `radius`) deals
   * `damage` more (0.25 = +25%), takes `taken` more (negative: less), gains
   * `crit` chance and `speed` (moves and attacks faster), and their spells hit
   * `spell` harder.
   */
  | { kind: "buff"; target: "self" | "party"; radius: number; seconds: number; damage?: number; taken?: number; crit?: number; speed?: number; spell?: number; look: string }
  /**
   * Dart `distance` ahead (stopping short of anything solid), striking every
   * foe within `width` of the path; `cloak`: unseen for that long after;
   * `land`: a blow where it ends, hitting everything within `radius` (Leap Strike).
   */
  | {
      kind: "dash";
      distance: number;
      width: number;
      damage: number;
      critBonus?: number;
      onHit?: HitEffects;
      cloak?: number;
      look: "lunge" | "shadow" | "blink" | "leap";
      land?: { radius: number; damage: number; knockback: number; onHit?: HitEffects; poise?: number };
    };

export interface SkillCombat {
  skillId: string;
  cooldown: number;
  effect: SkillEffect;
}

const shot = (speed: number, range: number, radius: number, pierce = false): AttackShape => ({ kind: "shot", speed, range, radius, pierce });
const melee = (range: number, arcDegrees: number): AttackShape => ({ kind: "melee", range, arc: (arcDegrees * Math.PI) / 180 });
const attack = (skillId: string, cooldown: number, a: Omit<AttackDef, "id" | "cooldown" | "manaCost" | "critBonus" | "knockback"> & Partial<AttackDef>): SkillCombat => ({
  skillId,
  cooldown,
  effect: { kind: "attack", attack: { id: skillId, cooldown, manaCost: 0, critBonus: 0.05, knockback: 0.5, ...a } },
});

/**
 * Combat effect of every skill (ids from economy.ts SKILLS; mana costs and
 * prices come from there). Canon gives the spells' names and what they're
 * for; every number is a placeholder to tune (docs/decisions.md).
 */
export const SKILL_COMBAT: Record<string, SkillCombat> = {
  /* Swordsman */
  "rising-slash": attack("rising-slash", 4, { name: "Rising Slash", damage: 32, shape: melee(3, 180), knockback: 2.2, poise: 1.6 }),
  "guard-stance": { skillId: "guard-stance", cooldown: 10, effect: { kind: "guard", reduction: 0.5, duration: 4 } },
  "shield-bash": attack("shield-bash", 7, { name: "Shield Bash", damage: 18, shape: melee(2.2, 70), knockback: 1, onHit: { stun: 1.2 } }),
  parry: { skillId: "parry", cooldown: 9, effect: { kind: "parry", window: 0.7, counter: 30, stun: 1 } },
  whirlwind: attack("whirlwind", 8, { name: "Whirlwind", damage: 26, shape: melee(2.6, 360), knockback: 1.4, poise: 1.4 }),
  "leap-strike": {
    skillId: "leap-strike",
    cooldown: 9,
    effect: { kind: "dash", distance: 5.5, width: 1.2, damage: 0, look: "leap", land: { radius: 2.4, damage: 38, knockback: 1.6, onHit: { stun: 0.6 }, poise: 2 } },
  },
  "piercing-thrust": {
    skillId: "piercing-thrust",
    cooldown: 6,
    effect: { kind: "line", len: 5.5, width: 1.1, delay: 0.12, damage: 44, onHit: {}, look: "thrust", knockback: 2, poise: 2 },
  },

  /* Mage: the arcane basics */
  "mana-bolt": attack("mana-bolt", 2.5, { name: "Mana Bolt", damage: 30, shape: shot(13, 14, 0.45, true), knockback: 0.8 }),
  "arcane-ward": { skillId: "arcane-ward", cooldown: 12, effect: { kind: "ward", absorb: 40, duration: 6 } },
  "arcane-orb": attack("arcane-orb", 6, { name: "Arcane Orb", damage: 34, shape: shot(7, 13, 0.7, true), knockback: 0.8, poise: 1.6 }),
  repulse: attack("repulse", 10, { name: "Repulse", damage: 12, shape: melee(4, 140), knockback: 4.5, onHit: { stun: 0.5 }, poise: 2.2 }),

  /* Fire: burns over time, bursts */
  fireball: attack("fireball", 2.5, {
    name: "Fireball",
    element: "fire",
    damage: 26,
    shape: shot(14, 14, 0.4),
    burst: { radius: 1.5, share: 0.6 },
    onHit: { burn: { dps: 5, seconds: 3 } },
    knockback: 0.6,
  }),
  "flame-wave": attack("flame-wave", 6, {
    name: "Flame Wave",
    element: "fire",
    damage: 30,
    shape: melee(4.5, 110),
    onHit: { burn: { dps: 7, seconds: 4 } },
    knockback: 1,
  }),
  inferno: {
    skillId: "inferno",
    cooldown: 16,
    effect: { kind: "zone", element: "fire", radius: 3, seconds: 5, tick: 0.5, damage: 9, mode: "all", castRange: 9, onHit: { burn: { dps: 6, seconds: 2 } }, look: "inferno" },
  },

  /* Ice: slows and freezes */
  "frost-bolt": attack("frost-bolt", 2.2, {
    name: "Frost Bolt",
    element: "ice",
    damage: 24,
    shape: shot(15, 14, 0.38),
    onHit: { slow: { factor: 0.55, seconds: 3 } },
    knockback: 0.4,
  }),
  "frost-nova": attack("frost-nova", 9, {
    name: "Frost Nova",
    element: "ice",
    damage: 14,
    shape: melee(3.5, 360),
    onHit: { freeze: 2 },
    knockback: 0,
  }),
  blizzard: {
    skillId: "blizzard",
    cooldown: 18,
    effect: { kind: "zone", element: "ice", radius: 3.2, seconds: 6, tick: 0.5, damage: 6, mode: "all", castRange: 9, onHit: { slow: { factor: 0.35, seconds: 1 } }, look: "blizzard" },
  },

  /* Lightning: chains and stuns */
  "lightning-bolt": attack("lightning-bolt", 2.6, {
    name: "Lightning Bolt",
    element: "lightning",
    damage: 30,
    shape: shot(26, 15, 0.3),
    onHit: { stun: 0.5 },
    knockback: 0.3,
    critBonus: 0.08,
  }),
  "chain-lightning": {
    skillId: "chain-lightning",
    cooldown: 6,
    effect: { kind: "chain", element: "lightning", range: 10, arc: (50 * Math.PI) / 180, jumps: 3, jumpRange: 4.5, damage: 28, falloff: 0.8, onHit: { stun: 0.4 } },
  },
  thunderstorm: {
    skillId: "thunderstorm",
    cooldown: 18,
    effect: { kind: "zone", element: "lightning", radius: 4, seconds: 5, tick: 0.45, damage: 22, mode: "strike", castRange: 9, onHit: { stun: 0.5 }, look: "thunderstorm" },
  },

  /* Earth: controls the ground and blocks */
  "stone-spikes": {
    skillId: "stone-spikes",
    cooldown: 4,
    effect: { kind: "line", element: "earth", len: 7, width: 1.5, delay: 0.3, damage: 28, onHit: { root: 1.5 } },
  },
  earthquake: attack("earthquake", 10, {
    name: "Earthquake",
    element: "earth",
    damage: 24,
    shape: melee(4.5, 360),
    onHit: { stun: 1 },
    knockback: 1.6,
  }),
  terraform: { skillId: "terraform", cooldown: 16, effect: { kind: "wall", element: "earth", len: 4.5, thick: 0.9, seconds: 7, castRange: 6 } },

  /* Water: soaks and shoves (the web edition's own; decisions.md) */
  "water-jet": attack("water-jet", 2.4, {
    name: "Water Jet",
    element: "water",
    damage: 22,
    shape: shot(17, 13, 0.36),
    onHit: { soak: { seconds: 6 }, slow: { factor: 0.8, seconds: 1.5 } },
    knockback: 1.4,
  }),
  "tidal-wave": attack("tidal-wave", 7, {
    name: "Tidal Wave",
    element: "water",
    damage: 26,
    shape: melee(5, 100),
    onHit: { soak: { seconds: 8 } },
    knockback: 3,
    poise: 1.8,
  }),
  maelstrom: {
    skillId: "maelstrom",
    cooldown: 18,
    effect: {
      kind: "zone",
      element: "water",
      radius: 3.4,
      seconds: 6,
      tick: 0.5,
      damage: 7,
      mode: "all",
      castRange: 9,
      onHit: { soak: { seconds: 2 }, slow: { factor: 0.6, seconds: 1 } },
      look: "maelstrom",
      pull: 1.6,
    },
  },

  /* Wind: cuts and throws back; fans flames */
  "gale-blade": attack("gale-blade", 2.2, { name: "Gale Blade", element: "wind", damage: 20, shape: shot(24, 15, 0.32, true), knockback: 1 }),
  gust: attack("gust", 8, { name: "Gust", element: "wind", damage: 14, shape: melee(4, 120), knockback: 4, poise: 1.8 }),
  cyclone: {
    skillId: "cyclone",
    cooldown: 17,
    effect: {
      kind: "zone",
      element: "wind",
      radius: 3.2,
      seconds: 5,
      tick: 0.4,
      damage: 8,
      mode: "all",
      castRange: 9,
      onHit: { slow: { factor: 0.7, seconds: 0.8 } },
      look: "cyclone",
      pull: 2.4,
    },
  },

  /* Light: lances and bursts that mark foes */
  "light-lance": attack("light-lance", 2.6, {
    name: "Light Lance",
    element: "light",
    damage: 24,
    shape: shot(30, 16, 0.25, true),
    onHit: { radiance: { factor: 1.15, seconds: 5 } },
    knockback: 0.3,
    critBonus: 0.06,
  }),
  "radiant-burst": attack("radiant-burst", 9, {
    name: "Radiant Burst",
    element: "light",
    damage: 22,
    shape: melee(3.8, 360),
    onHit: { radiance: { factor: 1.2, seconds: 6 }, stun: 0.4 },
    knockback: 1.2,
  }),
  "dawn-pillar": {
    skillId: "dawn-pillar",
    cooldown: 17,
    effect: { kind: "zone", element: "light", radius: 2.6, seconds: 4, tick: 0.5, damage: 14, mode: "all", castRange: 9, onHit: { radiance: { factor: 1.2, seconds: 1.2 } }, look: "dawn" },
  },

  /* Dark: saps strength, drinks life */
  "dusk-bolt": attack("dusk-bolt", 2.5, {
    name: "Dusk Bolt",
    element: "dark",
    damage: 20,
    shape: shot(14, 14, 0.4),
    onHit: { gloom: { factor: 0.75, seconds: 5 } },
    knockback: 0.3,
    lifesteal: 0.25,
  }),
  "withering-grasp": attack("withering-grasp", 8, {
    name: "Withering Grasp",
    element: "dark",
    damage: 24,
    shape: melee(4, 90),
    onHit: { gloom: { factor: 0.7, seconds: 6 }, root: 1.2 },
    knockback: 0,
    lifesteal: 0.3,
  }),
  nightfall: {
    skillId: "nightfall",
    cooldown: 18,
    effect: {
      kind: "zone",
      element: "dark",
      radius: 3.4,
      seconds: 6,
      tick: 0.5,
      damage: 8,
      mode: "all",
      castRange: 9,
      onHit: { gloom: { factor: 0.7, seconds: 1.2 }, slow: { factor: 0.7, seconds: 0.8 } },
      look: "nightfall",
    },
  },

  /* Merchant */
  "snare-trap": {
    skillId: "snare-trap",
    cooldown: 6,
    effect: { kind: "trap", damage: 22, rootSeconds: 2.5, radius: 1.2, lifetime: 15 },
  },
  "lucky-shot": attack("lucky-shot", 4, { name: "Lucky Shot", damage: 20, shape: shot(20, 13, 0.3), critBonus: 0.42 }),
  caltrops: {
    skillId: "caltrops",
    cooldown: 10,
    effect: { kind: "zone", radius: 2.5, seconds: 8, tick: 0.5, damage: 2, mode: "all", castRange: 6, onHit: { slow: { factor: 0.45, seconds: 0.8 } }, look: "caltrops" },
  },
  "smoke-bomb": {
    skillId: "smoke-bomb",
    cooldown: 14,
    effect: { kind: "zone", radius: 3, seconds: 4, tick: 0.5, damage: 0, mode: "all", castRange: 0, onHit: { slow: { factor: 0.5, seconds: 0.8 } }, cloak: 2.5, look: "smoke" },
  },
  "clockwork-turret": { skillId: "clockwork-turret", cooldown: 16, effect: { kind: "turret", seconds: 8, interval: 0.8, damage: 10, range: 9, critBonus: 0.2 } },
  "fan-of-bolts": attack("fan-of-bolts", 5, {
    name: "Fan of Bolts",
    damage: 12,
    shape: shot(18, 10, 0.22),
    spread: { count: 5, arc: (50 * Math.PI) / 180 },
    critBonus: 0.15,
    knockback: 0.4,
  }),
  "flash-kick": attack("flash-kick", 7, { name: "Flash Kick", damage: 18, shape: melee(2.2, 90), knockback: 3.2, onHit: { stun: 0.9 }, poise: 2 }),

  /* ---------- Paths and ranks (economy.ts SKILLS; placeholder numbers) ---------- */

  /* Knight */
  "shield-wall": { skillId: "shield-wall", cooldown: 16, effect: { kind: "guard", reduction: 0.66, duration: 5 } },
  "crushing-blow": attack("crushing-blow", 7, { name: "Crushing Blow", damage: 46, shape: melee(2.6, 90), knockback: 1.8, onHit: { stun: 1 }, poise: 2.2 }),
  /* Duelist */
  lunge: { skillId: "lunge", cooldown: 6, effect: { kind: "dash", distance: 6, width: 1.4, damage: 34, look: "lunge" } },
  flurry: attack("flurry", 5, { name: "Flurry", damage: 40, shape: melee(2.5, 90), critBonus: 0.3, knockback: 0.3 }),
  /* Knight branches */
  smite: attack("smite", 8, { name: "Smite", damage: 52, shape: melee(2.8, 110), knockback: 1, onHit: { stun: 0.6 }, lifesteal: 0.3 }),
  "berserker-rage": { skillId: "berserker-rage", cooldown: 22, effect: { kind: "buff", target: "self", radius: 0, seconds: 8, damage: 0.35, taken: 0.15, look: "rage" } },
  "taunting-shout": attack("taunting-shout", 12, { name: "Taunting Shout", damage: 12, shape: melee(4.2, 360), knockback: 0, onHit: { taunt: 4, stun: 0.6 } }),
  /* Duelist branches */
  "blade-dance": attack("blade-dance", 7, { name: "Blade Dance", damage: 38, shape: melee(3, 360), critBonus: 0.15, knockback: 1, poise: 1.4 }),
  shadowstep: { skillId: "shadowstep", cooldown: 10, effect: { kind: "dash", distance: 7, width: 1.2, damage: 44, critBonus: 0.35, cloak: 2, look: "shadow" } },
  riposte: { skillId: "riposte", cooldown: 8, effect: { kind: "parry", window: 1.1, counter: 60, stun: 1.4 } },
  /* Swordsman rank techniques */
  cleave: attack("cleave", 6, { name: "Cleave", damage: 56, shape: melee(3.2, 160), knockback: 1.2 }),
  "blade-storm": {
    skillId: "blade-storm",
    cooldown: 14,
    effect: { kind: "zone", radius: 3.2, seconds: 3, tick: 0.3, damage: 14, mode: "all", castRange: 0, look: "blades" },
  },
  "sky-splitter": { skillId: "sky-splitter", cooldown: 12, effect: { kind: "line", len: 12, width: 1.8, delay: 0.25, damage: 110, onHit: { stun: 0.5 }, look: "slash" } },

  /* Elementalist */
  "elemental-surge": { skillId: "elemental-surge", cooldown: 20, effect: { kind: "buff", target: "self", radius: 0, seconds: 8, spell: 0.3, look: "surge" } },
  "arcane-nova": attack("arcane-nova", 8, { name: "Arcane Nova", damage: 28, shape: melee(4, 360), knockback: 2.2 }),
  /* Enchanter */
  "runic-ward": { skillId: "runic-ward", cooldown: 16, effect: { kind: "ward", absorb: 55, duration: 8, radius: 6 } },
  "hex-bolt": attack("hex-bolt", 4, { name: "Hex Bolt", damage: 16, shape: shot(16, 14, 0.35), knockback: 0.2, onHit: { weaken: { factor: 0.7, seconds: 5 } } }),
  /* Enchanter branches */
  "blessing-of-strength": {
    skillId: "blessing-of-strength",
    cooldown: 22,
    effect: { kind: "buff", target: "party", radius: 7, seconds: 12, damage: 0.25, look: "blessing" },
  },
  "curse-of-weakness": {
    skillId: "curse-of-weakness",
    cooldown: 18,
    effect: {
      kind: "zone",
      radius: 3.2,
      seconds: 6,
      tick: 0.5,
      damage: 2,
      mode: "all",
      castRange: 9,
      onHit: { weaken: { factor: 0.65, seconds: 1.2 }, expose: { factor: 1.25, seconds: 1.2 } },
      look: "curse",
    },
  },
  teleport: { skillId: "teleport", cooldown: 9, effect: { kind: "dash", distance: 7, width: 0, damage: 0, cloak: 1.5, look: "blink" } },
  /* Mage rank techniques */
  "arcane-missiles": attack("arcane-missiles", 3.5, { name: "Arcane Missiles", damage: 44, shape: shot(18, 16, 0.4, true), knockback: 0.6 }),
  "mana-tempest": {
    skillId: "mana-tempest",
    cooldown: 18,
    effect: { kind: "zone", radius: 4, seconds: 5, tick: 0.4, damage: 16, mode: "all", castRange: 9, look: "tempest" },
  },
  "astral-beam": { skillId: "astral-beam", cooldown: 14, effect: { kind: "line", len: 14, width: 1.6, delay: 0.35, damage: 120, onHit: {}, look: "beam" } },

  "runic-barrage": attack("runic-barrage", 9, {
    name: "Runic Barrage", damage: 36, shape: shot(15, 13, 0.37, true),
    spread: { count: 5, arc: 0.85 }, knockback: 0.45,
  }),
  "shadow-lance": attack("shadow-lance", 8, {
    name: "Shadow Lance", damage: 76, element: "dark",
    shape: shot(20, 15, 0.23, true), lifesteal: 0.18, knockback: 0.45,
  }),
  "tidal-prison": {
    skillId: "tidal-prison", cooldown: 16,
    effect: { kind: "zone", element: "water", radius: 3.3, seconds: 3, tick: 0.8,
      damage: 12, mode: "all", castRange: 9, look: "tidal-prison", onHit: { root: 0.7 } },
  },
  "solar-lance": {
    skillId: "solar-lance", cooldown: 12,
    effect: { kind: "line", element: "light", len: 13, width: 1.2, delay: 0.2,
      damage: 94, look: "beam", onHit: {} },
  },
  "gale-scissors": {
    skillId: "gale-scissors", cooldown: 11,
    effect: { kind: "line", element: "wind", len: 11, width: 2.2, delay: 0.16,
      damage: 58, look: "slash", onHit: {}, knockback: 1.2 },
  },
  "meteor-bloom": {
    skillId: "meteor-bloom", cooldown: 18,
    effect: { kind: "zone", element: "fire", radius: 4, seconds: 3, tick: 0.75,
      damage: 32, mode: "all", castRange: 10, look: "meteor-bloom",
      onHit: { burn: { dps: 7, seconds: 3 } } },
  },
  // Not an instant-kill network primitive: large-scale damage with a hard
  // cost, rare unlock and huge cooldown. Bosses retain their dramatic fights.
  "disintegration": {
    skillId: "disintegration",
    cooldown: 180,
    effect: { kind: "zone", radius: 8, seconds: 0.55, tick: 1, damage: 320, mode: "all", castRange: 9, look: "disintegration" },
  },

  /* Trader */
  "coin-toss": attack("coin-toss", 3, { name: "Coin Toss", damage: 22, shape: shot(22, 13, 0.25), critBonus: 0.5, knockback: 0.2 }),
  bribe: attack("bribe", 12, { name: "Bribe", damage: 4, shape: shot(16, 12, 0.35), knockback: 0, onHit: { stun: 2.5 } }),
  /* Entrepreneur */
  "spring-mine": { skillId: "spring-mine", cooldown: 8, effect: { kind: "trap", damage: 48, rootSeconds: 2.5, radius: 1.6, lifetime: 20 } },
  "gadget-drone": { skillId: "gadget-drone", cooldown: 10, effect: { kind: "turret", seconds: 5, interval: 0.6, damage: 9, range: 9, critBonus: 0.2, look: "drone" } },
  /* Trader branches */
  appraise: attack("appraise", 8, { name: "Appraise", damage: 12, shape: shot(20, 14, 0.3), knockback: 0, onHit: { expose: { factor: 1.3, seconds: 6 } } }),
  "contraband-cloud": {
    skillId: "contraband-cloud",
    cooldown: 16,
    effect: { kind: "zone", radius: 3, seconds: 5, tick: 0.5, damage: 6, mode: "all", castRange: 0, onHit: { slow: { factor: 0.5, seconds: 0.8 } }, cloak: 3, look: "contraband" },
  },
  "forged-barricade": { skillId: "forged-barricade", cooldown: 16, effect: { kind: "wall", len: 4.5, thick: 0.9, seconds: 8, castRange: 6, look: "wood" } },
  /* Entrepreneur branches */
  "arc-turret": {
    skillId: "arc-turret",
    cooldown: 18,
    effect: { kind: "turret", seconds: 9, interval: 0.9, damage: 18, range: 10, critBonus: 0.2, onHit: { stun: 0.4 }, look: "arc" },
  },
  "gold-rush": { skillId: "gold-rush", cooldown: 24, effect: { kind: "buff", target: "self", radius: 0, seconds: 10, crit: 0.3, speed: 0.2, look: "gold" } },
  patronage: { skillId: "patronage", cooldown: 24, effect: { kind: "buff", target: "party", radius: 7, seconds: 12, damage: 0.15, taken: -0.15, look: "patron" } },
  /* Merchant rank techniques */
  "scatter-shot": attack("scatter-shot", 5, { name: "Scatter Shot", damage: 34, shape: melee(6.5, 70), critBonus: 0.2, knockback: 0.6 }),
  "powder-keg": { skillId: "powder-keg", cooldown: 14, effect: { kind: "trap", damage: 120, rootSeconds: 2, radius: 1.8, lifetime: 25, blast: 3 } },
  "grand-turret": {
    skillId: "grand-turret",
    cooldown: 24,
    effect: { kind: "turret", seconds: 14, interval: 0.7, damage: 26, range: 11, critBonus: 0.25, look: "battery" },
  },

  /* The Church */
  mend: { skillId: "mend", cooldown: 12, effect: { kind: "heal", target: "self", amount: 45, radius: 0 } },
  "restoring-touch": { skillId: "restoring-touch", cooldown: 14, effect: { kind: "heal", target: "ally", amount: 70, radius: 7 } },
  sanctuary: { skillId: "sanctuary", cooldown: 22, effect: { kind: "heal", target: "area", amount: 40, radius: 5 } },
  "light-orb": { skillId: "light-orb", cooldown: 2, effect: { kind: "light" } },

  /* The Archer's Lodge (Seraphina): open to every class (canon: archery is one of the basics). Placeholder numbers. */
  "aimed-shot": attack("aimed-shot", 3, { name: "Aimed Shot", damage: 26, shape: shot(26, 16, 0.2), critBonus: 0.25, knockback: 0.3 }),
  "piercing-arrow": attack("piercing-arrow", 7, { name: "Piercing Arrow", damage: 34, shape: shot(28, 17, 0.24, true), critBonus: 0.15, knockback: 0.4 }),
  "hawk-eye": { skillId: "hawk-eye", cooldown: 22, effect: { kind: "buff", target: "self", radius: 0, seconds: 8, crit: 0.25, look: "hawk" } },
  "arrow-volley": {
    skillId: "arrow-volley",
    cooldown: 14,
    effect: { kind: "zone", radius: 3, seconds: 2.4, tick: 0.3, damage: 15, mode: "strike", castRange: 12, look: "volley" },
  },
  /* The Red Room (Tyrian): open to every class let in. Placeholder numbers. */
  vanish: { skillId: "vanish", cooldown: 14, effect: { kind: "dash", distance: 3, width: 0, damage: 0, cloak: 3, look: "shadow" } },
  backstab: attack("backstab", 6, { name: "Backstab", damage: 46, shape: melee(1.9, 70), critBonus: 0.5, knockback: 0.4 }),
  "death-mark": attack("death-mark", 16, { name: "Death Mark", damage: 8, shape: shot(24, 13, 0.18), knockback: 0, onHit: { expose: { factor: 1.35, seconds: 7 } } }),
  // Canon's Special Powers (powers.ts): open to every class, earned from bosses.
  ...POWER_COMBAT,
  ...RARE_SKILL_COMBAT,
};

/** The element a skill belongs to, if any. */
export function skillElement(skillId: string): ElementId | undefined {
  const e = SKILL_COMBAT[skillId]?.effect;
  if (!e) return undefined;
  if (e.kind === "attack") return e.attack.element;
  return "element" in e ? e.element : undefined;
}

/**
 * Stats matter (canon "Stats System"; formulas in growth/statMath.ts):
 * Strength, Intelligence or Luck raises each class's damage, the weapon adds
 * its power, Luck raises crit chance, Defense reduces damage taken.
 */
export function damageMultiplier(classId: ClassId, stats: StatBlock, power = 0): number {
  return damageMultiplierOf(classId, stats, power);
}

export function critChance(stats: StatBlock, bonus: number): number {
  return critChanceOf(stats, bonus);
}

export function damageTakenMultiplier(stats: StatBlock): number {
  return damageTakenOf(stats);
}

// An enormous Mana pool permits more casts, not an infinitely strong Fireball.
export const CHANTLESS_INTELLIGENCE = 280;
export const MAX_CHARGE_MS = 3500;
export const MAX_CHARGE_MULTIPLIER = 1.45;
/** Only Disintegration has a spoken/held casting phase; ordinary Mage skills are immediate. */
export function mageChantMs(skillId: string, intelligence: number): number {
  if (skillId !== "disintegration") return 0;
  const baseline = 20000;
  // A practiced Mage shortens the chant, but can never bypass Disintegration's ritual.
  return Math.max(3000, Math.round(baseline * Math.max(0.15, 1 - Math.max(0, intelligence) / CHANTLESS_INTELLIGENCE)));
}

/** No overcharge for normal instant spells; Disintegration scales via its rank upgrades. */
export function chargedSpellMultiplier(_skillId: string, _heldBeyondChantMs: number): number {
  return 1;
}

/** Rank-gated, increasingly expensive Disintegration upgrades at the Mage Tower. */
export const DISINTEGRATION_UPGRADES = [
  { tier: 2, level: 70, rank: 7, nexium: 150000 },
  { tier: 3, level: 80, rank: 8, nexium: 250000 },
  { tier: 4, level: 90, rank: 9, nexium: 400000 },
] as const;

/** Fixed, undiscountable cost for the cataclysm spell. */
/** The 92% sacrifice scales destructive output, not just the cost. A Mage
 * with 5,000 maximum Mana produces ~2.6× the base force of one with 1,500,
 * before Intelligence and tier bonuses. Bounded against absurd item stacks. */
export function disintegrationManaPower(maxMana: number): number {
  const reserves = Number.isFinite(maxMana) ? Math.max(0, maxMana) : 0;
  return Math.max(0.5, Math.min(6, Math.pow(reserves / 1500, 0.8)));
}

export function disintegrationManaCost(base: number, maxMana: number): number {
  return Math.max(base, Math.ceil(Math.max(0, maxMana) * 0.92));
}
