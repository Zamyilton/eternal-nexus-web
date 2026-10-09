// What the ten stats do, in numbers. Source: docs/canon.md → "Stats System".
//
// Canon fixes: every Legend starts with the same base stats; each level-up
// gives points to place by hand; class affinities make points in three stats
// go further; higher levels raise base HP, mana, strength, agility and defense
// regardless of rank; points can be reset at the Stat Reallocation NPC for a
// Nexium fee that scales with level. Canon gives no numbers: every rate below
// is a placeholder recorded in docs/decisions.md. Most effects flatten out as
// a stat grows (x / (x + k)), so no stat runs away.

import { CLASSES, type ClassId } from "../classes";
import { pathGrowth, type PathChoice } from "../paths";
import { STAT_IDS, STAT_TUNING, createBaseStats, type StatBlock, type StatId } from "../stats";

/** Canon: higher levels raise these base stats regardless of rank. +1 each per level (placeholder). */
export const LEVEL_GROWTH_STATS: readonly StatId[] = ["hp", "mana", "strength", "defense", "agility"];

export function emptyAlloc(): StatBlock {
  const a = {} as StatBlock;
  for (const id of STAT_IDS) a[id] = 0;
  return a;
}

export function allocTotal(alloc: StatBlock): number {
  return STAT_IDS.reduce((n, id) => n + alloc[id], 0);
}

/** Stat points a Legend has earned by this level (all levels after the first). */
export function pointsForLevel(level: number): number {
  return Math.max(0, Math.floor(level) - 1) * STAT_TUNING.pointsPerLevel;
}

export function isAffinity(classId: ClassId, stat: StatId): boolean {
  return CLASSES[classId].affinities.includes(stat);
}

/** What one placed point is worth in a stat: more in the class's affinities, and in what the Legend's path grows fastest (canon). */
export function growthRate(classId: ClassId, stat: StatId, path?: PathChoice): number {
  const own = isAffinity(classId, stat) ? STAT_TUNING.affinityMultiplier : 1;
  return Math.max(own, pathGrowth(path, stat) ?? 0);
}

/** What `points` placed in a stat add to it: more in the class's affinity stats and the path's growth stats (canon). */
export function allocGain(classId: ClassId, stat: StatId, points: number, path?: PathChoice): number {
  const rate = growthRate(classId, stat, path);
  return rate === 1 ? points : Math.floor(points * rate);
}

/** A Legend's own stats (no gear): the shared base, level growth, and the points they placed. */
export function deriveStats(classId: ClassId, level: number, alloc: StatBlock, path?: PathChoice): StatBlock {
  const s = createBaseStats();
  const growth = Math.max(0, Math.floor(level) - 1);
  for (const id of LEVEL_GROWTH_STATS) s[id] += growth;
  for (const id of STAT_IDS) s[id] += allocGain(classId, id, alloc[id], path);
  return s;
}

/** Canon: the Stat Reallocation NPC's fee scales with level ("early cheap, late a serious decision"). Placeholder curve. */
export function reallocationFee(level: number): number {
  const l = Math.max(1, Math.floor(level));
  return Math.round(50 + 10 * Math.pow(l, 1.5));
}

/* ---------- Effects ---------- */

const above = (v: number) => Math.max(0, v - STAT_TUNING.baseStatValue);
/** Rises from 0 towards `cap`, reaching half of it at `half` points above base. */
const soft = (v: number, cap: number, half: number) => (cap * above(v)) / (above(v) + half);

/** Placeholder rates for every stat effect. */
export const STAT_EFFECTS = {
  vitalsPerPoint: 10,
  /** Damage per point of a class's attack stat (Strength, Intelligence, Luck). */
  damagePerPoint: 0.03,
  baseCrit: 0.08,
  critCap: 0.9,
  critFromLuck: { cap: 0.4, half: 100 },
  defense: { cap: 0.75, half: 120 },
  moveSpeed: { cap: 0.35, half: 150 },
  attackSpeed: { cap: 0.5, half: 150 },
  dodge: { cap: 0.25, half: 200 },
  manaCost: { cap: 0.4, half: 100 },
  /** Mana a second out of a fight at base Stamina (MANA_RULES: much less in one). */
  manaRegen: { base: 1.5, cap: 0.8, half: 80 },
  priceDiscount: { cap: 0.3, half: 80 },
  nexiumGain: { cap: 0.5, half: 100 },
  sellBonus: { cap: 0.5, half: 100 },
  trapReduction: { cap: 0.6, half: 80 },
  hiddenLoot: { cap: 0.4, half: 100 },
  rarityLuck: { cap: 1, half: 150 },
} as const;

const E = STAT_EFFECTS;

/**
 * Mana in a fight (decisions.md "Mana"): it comes back slowly, and far more
 * slowly while fighting, so a Mage who casts without pause runs dry in a long
 * fight. The basic staff bolt is always free, and mana potions refill it.
 * A Legend is "in a fight" for `combatSeconds` after they last hit, were hit,
 * or cast anything that costs mana.
 */
export const MANA_RULES = {
  combatSeconds: 6,
  /**
   * Share of the normal rate while in a fight, by class: Mages' spells are
   * their damage and they hold the deepest pools (canon), so theirs drops the
   * most; Swordsmen's and Merchants' skills are short techniques from small pools.
   */
  combatShare: { mage: 0.25, swordsman: 0.6, merchant: 0.6 } as Record<ClassId, number>,
} as const;

export function maxVitalsOf(stats: StatBlock): { hp: number; mana: number } {
  return { hp: stats.hp * E.vitalsPerPoint, mana: stats.mana * E.vitalsPerPoint };
}

/** The stat that drives each class's damage: Strength (blade), Intelligence (magic), Luck (gadgets). */
export function attackStat(classId: ClassId): StatId {
  return classId === "swordsman" ? "strength" : classId === "mage" ? "intelligence" : "luck";
}

/** Damage multiplier from the class's attack stat and the weapon's power (percent). */
export function damageMultiplierOf(classId: ClassId, stats: StatBlock, power = 0): number {
  return (1 + above(stats[attackStat(classId)]) * E.damagePerPoint) * (1 + power / 100);
}

export function critChanceOf(stats: StatBlock, bonus: number): number {
  return Math.min(E.critCap, E.baseCrit + bonus + soft(stats.luck, E.critFromLuck.cap, E.critFromLuck.half));
}

/** Share of damage that gets through Defense (canon: reduces the proportion, never invulnerable). */
export function damageTakenOf(stats: StatBlock): number {
  return 1 - soft(stats.defense, E.defense.cap, E.defense.half);
}

export const moveSpeedOf = (stats: StatBlock) => 1 + soft(stats.agility, E.moveSpeed.cap, E.moveSpeed.half);
/** Attack and skill cooldowns are divided by this. */
export const attackSpeedOf = (stats: StatBlock) => 1 + soft(stats.agility, E.attackSpeed.cap, E.attackSpeed.half);
export const dodgeChanceOf = (stats: StatBlock) => soft(stats.agility, E.dodge.cap, E.dodge.half);
/** Skill mana costs are multiplied by this (canon: low Stamina makes skills cost more). */
export const manaCostOf = (stats: StatBlock) => 1 - soft(stats.stamina, E.manaCost.cap, E.manaCost.half);
export const manaRegenOf = (stats: StatBlock) => E.manaRegen.base * (1 + soft(stats.stamina, E.manaRegen.cap, E.manaRegen.half));
/** Share knocked off market prices (canon: Charisma gives favourable trade prices). */
export const priceDiscountOf = (stats: StatBlock) => soft(stats.charisma, E.priceDiscount.cap, E.priceDiscount.half);
/** Nexium found in Terra is multiplied by this (the Merchant's economic edge, CLAUDE.md). */
export const nexiumGainOf = (stats: StatBlock) => 1 + soft(stats.charisma, E.nexiumGain.cap, E.nexiumGain.half);
/** What the market pays for unwanted items is multiplied by this. */
export const sellBonusOf = (stats: StatBlock) => 1 + soft(stats.charisma, E.sellBonus.cap, E.sellBonus.half);
/** Share of trap damage avoided (canon: Perception spots traps). */
export const trapReductionOf = (stats: StatBlock) => soft(stats.perception, E.trapReduction.cap, E.trapReduction.half);
/** Chance a chest holds a concealed extra find (canon: Perception detects concealed loot). */
export const hiddenLootOf = (stats: StatBlock) => soft(stats.perception, E.hiddenLoot.cap, E.hiddenLoot.half);
/** 0..1: how far Luck tilts drops towards rarer items (canon: Luck influences loot quality). */
export const rarityLuckOf = (stats: StatBlock) => soft(stats.luck, E.rarityLuck.cap, E.rarityLuck.half);

const pct = (v: number) => `${Math.round(v * 100)}%`;
const plusPct = (mult: number) => `+${Math.round((mult - 1) * 100)}%`;

/**
 * What each stat does for this Legend right now, in plain words (the stats
 * panel). `power` is the equipped weapon's power.
 */
export function describeStat(id: StatId, classId: ClassId, stats: StatBlock): string[] {
  const v = maxVitalsOf(stats);
  switch (id) {
    case "hp":
      return [`${v.hp} max HP. When it hits zero you fall.`];
    case "mana":
      return [`${v.mana} max mana. Every skill spends it.`];
    case "strength":
      return attackStat(classId) === "strength"
        ? [`Sword damage ${plusPct(1 + above(stats.strength) * E.damagePerPoint)}.`]
        : ["Raw melee power. Your class hits with another stat, so this does little for you."];
    case "defense":
      return [`Blocks ${pct(1 - damageTakenOf(stats))} of the damage you take.`];
    case "agility":
      return [
        `Move ${plusPct(moveSpeedOf(stats))} faster and attack ${plusPct(attackSpeedOf(stats))} faster in Terra.`,
        `${pct(dodgeChanceOf(stats))} chance to dodge a hit.`,
      ];
    case "intelligence":
      return attackStat(classId) === "intelligence"
        ? [`Spell damage ${plusPct(1 + above(stats.intelligence) * E.damagePerPoint)}.`]
        : ["Amplifies magic. Your class doesn't cast, so this does little for you."];
    case "luck": {
      const lines = [`${pct(critChanceOf(stats, 0))} base critical chance. Rarer drops (${pct(rarityLuckOf(stats))} luck tilt).`];
      if (attackStat(classId) === "luck") lines.push(`Gadget damage ${plusPct(1 + above(stats.luck) * E.damagePerPoint)}.`);
      return lines;
    }
    case "stamina":
      return [
        `Skills cost ${pct(1 - manaCostOf(stats))} less mana.`,
        `Mana returns at ${manaRegenOf(stats).toFixed(1)} a second out of a fight, ${(manaRegenOf(stats) * MANA_RULES.combatShare[classId]).toFixed(2)} in one.`,
      ];
    case "charisma":
      return [
        `${pct(priceDiscountOf(stats))} off Denizens' prices; they pay ${plusPct(sellBonusOf(stats))} more for what you sell.`,
        `Nexium found in Terra ${plusPct(nexiumGainOf(stats))}.`,
      ];
    case "perception":
      return [
        `Avoid ${pct(trapReductionOf(stats))} of trap damage.`,
        `${pct(hiddenLootOf(stats))} chance to spot a hidden find in a chest.`,
      ];
  }
}
