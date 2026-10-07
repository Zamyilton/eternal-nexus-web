// Class combat for the Terra dungeon: one basic attack per class, plus the
// starter skills taught in Aetheria (economy.ts SKILLS). Skills stay
// class-locked (canon); a Legend can only use skills they have learned.
//
// Canon fixes the identities (Swordsman frontline, Mage arcane, Merchant
// gadgets/traps/luck crits per CLAUDE.md) and that skills cost mana; every
// number here is a placeholder to tune (docs/decisions.md).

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
  /** Mana regained per second at base Stamina (growth/statMath.ts manaRegenOf). */
  manaRegen: 4,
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
  /** Absorbs damage for a while. */
  | { kind: "ward"; absorb: number; duration: number }
  /** A trap at the Legend's feet: the first monster to step in is rooted and hurt. */
  | { kind: "trap"; damage: number; rootSeconds: number; radius: number; lifetime: number }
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
    }
  /** Lightning that leaps: the first foe in front within `range`, then up to `jumps` more, each within `jumpRange` of the last. */
  | { kind: "chain"; element: ElementId; range: number; arc: number; jumps: number; jumpRange: number; damage: number; falloff: number; onHit: HitEffects }
  /** Spikes along a line from the Legend, erupting after `delay`. */
  | { kind: "line"; element: ElementId; len: number; width: number; delay: number; damage: number; onHit: HitEffects }
  /** A wall across the aim, `castRange` ahead at most: monsters can't pass it and their shots break on it. */
  | { kind: "wall"; element: ElementId; len: number; thick: number; seconds: number; castRange: number }
  /** Healing (the Church): the Legend, the most wounded ally in reach, or everyone close by. */
  | { kind: "heal"; target: "self" | "ally" | "area"; amount: number; radius: number }
  /** The light orb: on or off. */
  | { kind: "light" }
  /** For `window` seconds the next blow is turned aside and answered (counter damage and a stun). */
  | { kind: "parry"; window: number; counter: number; stun: number }
  /** A gadget that fires at the nearest monster every `interval` seconds for a while. */
  | { kind: "turret"; seconds: number; interval: number; damage: number; range: number; critBonus: number };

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
  "rising-slash": attack("rising-slash", 4, { name: "Rising Slash", damage: 32, shape: melee(3, 180), knockback: 2.2 }),
  "guard-stance": { skillId: "guard-stance", cooldown: 10, effect: { kind: "guard", reduction: 0.5, duration: 4 } },
  "shield-bash": attack("shield-bash", 7, { name: "Shield Bash", damage: 18, shape: melee(2.2, 70), knockback: 1, onHit: { stun: 1.2 } }),
  parry: { skillId: "parry", cooldown: 9, effect: { kind: "parry", window: 0.7, counter: 30, stun: 1 } },
  whirlwind: attack("whirlwind", 8, { name: "Whirlwind", damage: 26, shape: melee(2.6, 360), knockback: 1.4 }),

  /* Mage: the arcane basics */
  "mana-bolt": attack("mana-bolt", 2.5, { name: "Mana Bolt", damage: 30, shape: shot(13, 14, 0.45, true), knockback: 0.8 }),
  "arcane-ward": { skillId: "arcane-ward", cooldown: 12, effect: { kind: "ward", absorb: 40, duration: 6 } },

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

  /* The Church */
  mend: { skillId: "mend", cooldown: 12, effect: { kind: "heal", target: "self", amount: 45, radius: 0 } },
  "restoring-touch": { skillId: "restoring-touch", cooldown: 14, effect: { kind: "heal", target: "ally", amount: 70, radius: 7 } },
  sanctuary: { skillId: "sanctuary", cooldown: 22, effect: { kind: "heal", target: "area", amount: 40, radius: 5 } },
  "light-orb": { skillId: "light-orb", cooldown: 2, effect: { kind: "light" } },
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
