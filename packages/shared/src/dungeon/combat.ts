// Class combat for the Terra dungeon: one basic attack per class, plus the
// starter skills taught in Aetheria (economy.ts SKILLS). Skills stay
// class-locked (canon); a Legend can only use skills they have learned.
//
// Canon fixes the identities (Swordsman frontline, Mage arcane, Merchant
// gadgets/traps/luck crits per CLAUDE.md) and that skills cost mana; every
// number here is a placeholder to tune (docs/decisions.md).

import type { ClassId } from "../classes";
import type { StatBlock } from "../stats";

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
}

/** Combat numbers for every Legend in the dungeon. */
export const PLAYER_COMBAT = {
  radius: 0.45,
  /** Mana regained per second. */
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
  | { kind: "trap"; damage: number; rootSeconds: number; radius: number; lifetime: number };

export interface SkillCombat {
  skillId: string;
  cooldown: number;
  effect: SkillEffect;
}

/** Combat effect of each starter skill (ids from economy.ts SKILLS; mana costs come from there too). */
export const SKILL_COMBAT: Record<string, SkillCombat> = {
  "rising-slash": {
    skillId: "rising-slash",
    cooldown: 4,
    effect: {
      kind: "attack",
      attack: {
        id: "rising-slash",
        name: "Rising Slash",
        damage: 32,
        cooldown: 4,
        manaCost: 4,
        shape: { kind: "melee", range: 3, arc: Math.PI },
        critBonus: 0.05,
        knockback: 2.2,
      },
    },
  },
  "guard-stance": { skillId: "guard-stance", cooldown: 10, effect: { kind: "guard", reduction: 0.5, duration: 4 } },
  "mana-bolt": {
    skillId: "mana-bolt",
    cooldown: 2.5,
    effect: {
      kind: "attack",
      attack: {
        id: "mana-bolt",
        name: "Mana Bolt",
        damage: 30,
        cooldown: 2.5,
        manaCost: 5,
        shape: { kind: "shot", speed: 13, range: 14, radius: 0.45, pierce: true },
        critBonus: 0.05,
        knockback: 0.8,
      },
    },
  },
  "arcane-ward": { skillId: "arcane-ward", cooldown: 12, effect: { kind: "ward", absorb: 40, duration: 6 } },
  "snare-trap": {
    skillId: "snare-trap",
    cooldown: 6,
    effect: { kind: "trap", damage: 22, rootSeconds: 2.5, radius: 1.2, lifetime: 15 },
  },
  "lucky-shot": {
    skillId: "lucky-shot",
    cooldown: 4,
    effect: {
      kind: "attack",
      attack: {
        id: "lucky-shot",
        name: "Lucky Shot",
        damage: 20,
        cooldown: 4,
        manaCost: 6,
        shape: { kind: "shot", speed: 20, range: 13, radius: 0.3, pierce: false },
        critBonus: 0.42,
        knockback: 0.5,
      },
    },
  },
};

/**
 * Stats matter (canon "Stats System"): Strength raises Swordsman damage,
 * Intelligence raises Mage damage, Luck raises everyone's crit chance and
 * Merchants' damage a little, Defense reduces damage taken. Placeholder rates.
 */
export function damageMultiplier(classId: ClassId, stats: StatBlock): number {
  const key = classId === "swordsman" ? stats.strength : classId === "mage" ? stats.intelligence : stats.luck;
  return 1 + Math.max(0, key - 10) * 0.03;
}

export function critChance(stats: StatBlock, bonus: number): number {
  return Math.min(0.9, PLAYER_COMBAT.baseCrit + bonus + Math.max(0, stats.luck - 10) * 0.01);
}

export function damageTakenMultiplier(stats: StatBlock): number {
  return 1 - Math.min(0.35, Math.max(0, stats.defense - 10) * 0.025);
}
