// What Terra drops. Canon (docs/canon.md → "Dungeon Rewards"): loot is
// weapons, armour, materials and consumables appropriate to the tier; bosses
// drop significantly better loot (higher-tier equipment, rare materials),
// shared among every Legend present, and the killing blow gets a bonus drop
// roll. Luck improves loot quality. Rates and tables are placeholders
// (docs/decisions.md). Every Legend rolls their own loot.

import type { PowerId } from "../powers";
import type { ClassId } from "../classes";
import { TIER_INDEX, tierOf } from "../dungeon/floors";
import { expectedLevel } from "./leveling";
import { GEAR_LIST, GRADES, MATERIALS, RARITIES, gradeForLevel, type GearInstance, type GearSlot, type Rarity } from "./gear";
import { STAT_TUNING } from "../stats";

export type LootDrop =
  | { kind: "gear"; item: Omit<GearInstance, "id"> }
  | { kind: "material"; id: string; count: number }
  | { kind: "potion"; id: string; count: number }
  /** A bound Power Shard (powers.ts): never sold, traded or gifted. */
  | { kind: "shard"; power: PowerId; count: number }
  /** A Skill Book or Scroll, or a skill core (skillBooks.ts), by the skill it holds. */
  | { kind: "book"; skill: string; count: number }
  /** Bound skill fragments of a core (skillFragments.ts). */
  | { kind: "fragment"; skill: string; count: number };

/** kill: an ordinary monster; heavy: a big one; chest: a floor's chest; boss: each Legend at a boss kill; bonus: the killing blow's extra roll. */
export type LootSource = "kill" | "heavy" | "chest" | "boss" | "bonus";

/** Rarity weights per dungeon tier (Common, Rare, Elite, Legendary floors). */
const RARITY_WEIGHTS: Record<number, [number, number, number, number]> = {
  0: [82, 16, 2, 0],
  1: [62, 30, 7, 1],
  2: [45, 37, 15, 3],
  3: [30, 40, 22, 8],
};

/** Chance of a piece of gear, a material and a potion per source. */
const CHANCES: Record<LootSource, { gear: number; material: number; potion: number }> = {
  kill: { gear: 0.03, material: 0.1, potion: 0.03 },
  heavy: { gear: 0.1, material: 0.25, potion: 0.05 },
  chest: { gear: 0.45, material: 1, potion: 0.35 },
  boss: { gear: 1, material: 1, potion: 0.5 },
  bonus: { gear: 1, material: 0.5, potion: 0 },
};

/** Grade that drops on a floor: what the floor's expected level can wear, a grade more from bosses. */
export function dropGrade(floor: number, boss: boolean, rng: () => number): number {
  const g = gradeForLevel(expectedLevel(floor)) + (boss ? 1 : 0) - (!boss && rng() < 0.3 ? 1 : 0);
  return Math.max(1, Math.min(GRADES, g));
}

/** Rolls a rarity. `luckTilt` (0..1, statMath rarityLuckOf, or a boss's party luck) moves weight from Common to the rarer tiers (at a boss, from Rare up too); bosses roll one tier up. */
export function rollRarity(floor: number, luckTilt: number, boss: boolean, rng: () => number): Rarity {
  const t = Math.min(3, TIER_INDEX[tierOf(floor)] + (boss ? 1 : 0));
  const w = [...RARITY_WEIGHTS[t]!];
  const moved = w[0]! * 0.5 * luckTilt;
  w[0]! -= moved;
  w[1]! += moved * 0.6;
  w[2]! += moved * 0.3;
  if (w[3]! > 0 || t >= 1) w[3]! += moved * 0.1;
  else w[2]! += moved * 0.1;
  // Bosses never drop Common gear, so at a boss Luck also lifts Rare towards Elite and Legendary.
  if (boss) {
    w[0] = 0;
    const up = w[1]! * 0.5 * luckTilt;
    w[1]! -= up;
    w[2]! += up * 0.75;
    w[3]! += up * 0.25;
  }
  const total = w.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < RARITIES.length; i++) if ((r -= w[i]!) <= 0) return RARITIES[i]!;
  return "common";
}

const SLOT_WEIGHTS: Array<[GearSlot, number]> = [
  ["weapon", 3],
  ["body", 2],
  ["head", 2],
  ["feet", 2],
  ["accessory", 1.5],
];

function rollSlot(rng: () => number): GearSlot {
  const total = SLOT_WEIGHTS.reduce((n, [, w]) => n + w, 0);
  let r = rng() * total;
  for (const [s, w] of SLOT_WEIGHTS) if ((r -= w) <= 0) return s;
  return "weapon";
}

export function rollGear(floor: number, classId: ClassId, luckTilt: number, boss: boolean, rng: () => number): Omit<GearInstance, "id"> {
  const slot = rollSlot(rng);
  const grade = dropGrade(floor, boss, rng);
  const base = GEAR_LIST.find((b) => b.slot === slot && b.grade === grade && (!b.classId || b.classId === classId))!;
  return { base: base.id, rarity: rollRarity(floor, luckTilt, boss, rng), plus: 0 };
}

function rollMaterial(floor: number, boss: boolean, rng: () => number, luck = 0): { id: string; count: number } {
  const deep = floor >= MATERIALS["void-crystal"]!.fromFloor;
  const mid = floor >= MATERIALS["starmetal-ingot"]!.fromFloor;
  const r = rng();
  // Boss luck makes the rarer materials likelier.
  if (boss && deep && r < 0.4 * (1 + luck)) return { id: "void-crystal", count: 1 + Math.floor(rng() * 2) };
  if (deep && r < 0.12) return { id: "void-crystal", count: 1 };
  if (mid && r < (boss ? 0.6 : 0.3)) return { id: "starmetal-ingot", count: 1 + (boss ? Math.floor(rng() * 2) : 0) };
  if (r < 0.6) return { id: "etherite-shard", count: 1 + Math.floor(rng() * (boss ? 3 : 2)) };
  return { id: "rune-dust", count: 2 + Math.floor(rng() * (boss ? 6 : 4)) };
}

/**
 * Luck at a boss (canon: Luck influences loot quality and rare drop rates).
 * The party's highest Luck helps every Legend present: their rarity tilt is
 * at least this good, an extra drop roll may come, and rare materials (the
 * Eternium Ingot included) are likelier. Diminishing returns, then a cap.
 * Placeholder numbers (decisions.md "Luck at bosses").
 */
export const BOSS_LUCK = {
  /** bonus = cap × L / (L + half), L = Luck above base. */
  cap: 0.6,
  half: 120,
  /** Chance of one extra drop roll = bonus × this. */
  extraRoll: 0.5,
} as const;

/** 0..BOSS_LUCK.cap: the party's boss luck from its highest Luck. */
export function bossLuckOf(highestLuck: number): number {
  const l = Math.max(0, highestLuck - STAT_TUNING.baseStatValue);
  return (BOSS_LUCK.cap * l) / (l + BOSS_LUCK.half);
}

/**
 * The Eternium Ingot (the top material): only on Terra floor 50 and deeper,
 * extremely rare. Chance per roll by source; boss luck multiplies it by up to
 * 1 + BOSS_LUCK.cap. Placeholders.
 */
export const ETERNIUM = {
  fromFloor: 50,
  chance: { kill: 0.0001, heavy: 0.0004, chest: 0.001, boss: 0.004, bonus: 0.006 } as Record<LootSource, number>,
} as const;

/** Exceptional boss-only legendary focus; zero chance without extraordinary party Luck. */
export function eternalGrimoireChance(source: LootSource, floor: number, classId: ClassId, terra: boolean, bossLuck = 0): number {
  if (!terra || floor < 80 || classId !== "mage" || source !== "boss") return 0;
  const luck = Math.max(0, Math.min(BOSS_LUCK.cap, bossLuck));
  const highLuck = Math.max(0, (luck - 0.30) / (BOSS_LUCK.cap - 0.30));
  return 0.00035 * highLuck * highLuck;
}

export interface LootOptions {
  /** Perception's chance of a concealed extra find in a chest. */
  hiddenFind?: number;
  /** The party's boss luck (bossLuckOf), at a boss. */
  bossLuck?: number;
  /** A roll in the Terra dungeon (the Eternium Ingot drops nowhere else). */
  terra?: boolean;
}

/** The chance of an Eternium Ingot from one roll. */
export function eterniumChance(source: LootSource, floor: number, terra: boolean, bossLuck = 0): number {
  if (!terra || floor < ETERNIUM.fromFloor) return 0;
  return ETERNIUM.chance[source] * (1 + Math.min(BOSS_LUCK.cap, Math.max(0, bossLuck)));
}

/** One Legend's roll from a source. `hiddenFind` (statMath hiddenLootOf, Perception) can add a concealed extra find to a chest. */
export function rollLoot(
  source: LootSource,
  floor: number,
  classId: ClassId,
  luckTilt: number,
  rng: () => number,
  opts: LootOptions | number = {},
): LootDrop[] {
  const o: LootOptions = typeof opts === "number" ? { hiddenFind: opts } : opts;
  const hiddenFind = o.hiddenFind ?? 0;
  const c = CHANCES[source];
  const boss = source === "boss" || source === "bonus";
  const luck = boss ? Math.min(BOSS_LUCK.cap, Math.max(0, o.bossLuck ?? 0)) : 0;
  // At a boss, the party's Luck lifts everyone's rarity tilt to at least its own.
  const tilt = Math.max(luckTilt, luck);
  const out: LootDrop[] = [];
  if (rng() < c.gear) out.push({ kind: "gear", item: rollGear(floor, classId, tilt, boss, rng) });
  if (rng() < c.material) {
    const m = rollMaterial(floor, boss, rng, luck);
    out.push({ kind: "material", ...m });
  }
  // Boss luck: sometimes one more find.
  if (luck > 0 && rng() < luck * BOSS_LUCK.extraRoll) {
    out.push(rng() < 0.5 ? { kind: "gear", item: rollGear(floor, classId, tilt, boss, rng) } : { kind: "material", ...rollMaterial(floor, boss, rng, luck) });
  }
  // Only rolled where it can drop (no extra draw elsewhere, so other rolls stay as they were).
  const eternium = eterniumChance(source, floor, o.terra ?? false, luck);
  if (eternium > 0 && rng() < eternium) out.push({ kind: "material", id: "eternium-ingot", count: 1 });
  const bookChance = eternalGrimoireChance(source, floor, classId, o.terra ?? false, luck);
  if (bookChance > 0 && rng() < bookChance)
    out.push({ kind: "gear", item: { base: "grimoire-eternal", rarity: "legendary", plus: 0 } });
  if (rng() < c.potion) out.push({ kind: "potion", id: rng() < 0.6 ? "health-potion" : "mana-potion", count: 1 });
  if (source === "chest" && rng() < hiddenFind) {
    out.push(
      rng() < 0.35
        ? { kind: "gear", item: rollGear(floor, classId, luckTilt, false, rng) }
        : { kind: "material", ...rollMaterial(floor, false, rng) },
    );
  }
  return out;
}
