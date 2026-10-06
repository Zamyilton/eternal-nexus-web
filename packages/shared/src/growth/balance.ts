// The Legend each floor is tuned for. Floors 1–100 scale their monsters by how
// strong a Legend of the expected level, with the gear they could have bought
// or found by then, really is, using the same stat and gear formulas as play.
// So depth stays a challenge at any level instead of being tuned for level 1.
// The plans and gear assumptions are placeholders (docs/decisions.md).

import { CLASS_IDS, type ClassId } from "../classes";
import { BASIC_ATTACKS } from "../dungeon/combat";
import type { StatBlock, StatId } from "../stats";
import { buildOf, type Build } from "./build";
import { GEAR_LIST, SHOP_MAX_GRADE, gradeForLevel, type GearInstance, type GearSlot, type Rarity } from "./gear";
import { expectedLevel } from "./leveling";
import {
  attackSpeedOf,
  critChanceOf,
  damageMultiplierOf,
  damageTakenOf,
  deriveStats,
  dodgeChanceOf,
  emptyAlloc,
  maxVitalsOf,
  pointsForLevel,
} from "./statMath";

/** How a typical Legend of each class spends their points. */
export const TYPICAL_PLANS: Record<ClassId, Partial<Record<StatId, number>>> = {
  swordsman: { strength: 0.4, hp: 0.2, defense: 0.2, agility: 0.15, stamina: 0.05 },
  mage: { intelligence: 0.45, mana: 0.15, hp: 0.15, stamina: 0.15, defense: 0.1 },
  merchant: { luck: 0.4, hp: 0.2, defense: 0.15, charisma: 0.15, perception: 0.1 },
};

export function typicalAlloc(classId: ClassId, level: number): StatBlock {
  const alloc = emptyAlloc();
  const points = pointsForLevel(level);
  let used = 0;
  const plan = Object.entries(TYPICAL_PLANS[classId]) as Array<[StatId, number]>;
  for (const [id, share] of plan) {
    alloc[id] = Math.floor(points * share);
    used += alloc[id];
  }
  alloc[plan[0]![0]] += points - used;
  return alloc;
}

/** Gear a Legend has by a floor: shop gear a grade behind what they could wear, upgraded a little, Rare from the Elite floors. */
export function typicalGear(floor: number, classId: ClassId): GearInstance[] {
  if (floor < 3) return [];
  const level = expectedLevel(floor);
  const grade = Math.max(1, Math.min(SHOP_MAX_GRADE + 1, gradeForLevel(level) - 1));
  const plus = Math.min(8, Math.floor(floor / 12));
  const rarity: Rarity = floor >= 51 ? "rare" : "common";
  const slots: GearSlot[] = ["weapon", "head", "body", "feet", "accessory"];
  return slots.map((slot) => {
    const base = GEAR_LIST.find((b) => b.slot === slot && b.grade === grade && (!b.classId || b.classId === classId))!;
    return { id: slot, base: base.id, rarity, plus };
  });
}

export function expectedLegend(floor: number, classId: ClassId): Build & { level: number } {
  const level = expectedLevel(floor);
  const gear = typicalGear(floor, classId);
  const stats = deriveStats(classId, level, typicalAlloc(classId, level));
  const equipped = Object.fromEntries(gear.map((g) => [g.id, g.id]));
  return { level, ...buildOf({ stats, gear, equipped }) };
}

/** Damage a second from the class's basic attack, crits included. */
export function damageRate(classId: ClassId, b: Build): number {
  const atk = BASIC_ATTACKS[classId];
  const crit = critChanceOf(b.stats, atk.critBonus);
  return ((atk.damage * damageMultiplierOf(classId, b.stats, b.power)) / (atk.cooldown / attackSpeedOf(b.stats))) * (1 + crit * 0.8);
}

/** Raw damage it takes to fell the Legend, after Defense and dodging. */
export function toughness(b: Build): number {
  return maxVitalsOf(b.stats).hp / damageTakenOf(b.stats) / (1 - dodgeChanceOf(b.stats));
}

const raw = new Map<number, { hp: number; damage: number }>();

function rawRatios(floor: number): { hp: number; damage: number } {
  let r = raw.get(floor);
  if (!r) {
    let hp = 0;
    let damage = 0;
    for (const c of CLASS_IDS) {
      const at = expectedLegend(floor, c);
      const start = expectedLegend(1, c);
      hp += damageRate(c, at) / damageRate(c, start);
      damage += toughness(at) / toughness(start);
    }
    r = { hp: hp / CLASS_IDS.length, damage: damage / CLASS_IDS.length };
    raw.set(floor, r);
  }
  return r;
}

/** Floors the ratios are measured at; floors between are interpolated, so scaling rises smoothly (levels and gear come in steps). */
const ANCHOR_STEP = 5;

/** How much tougher and harder-hitting monsters must be on a floor than on floor 1 to match the expected Legend. */
export function growthRatios(floor: number): { hp: number; damage: number } {
  const f = Math.max(1, floor);
  const lo = f <= ANCHOR_STEP ? 1 : Math.floor(f / ANCHOR_STEP) * ANCHOR_STEP;
  const hi = f <= ANCHOR_STEP ? ANCHOR_STEP : lo + ANCHOR_STEP;
  if (f === lo) return rawRatios(lo);
  const a = rawRatios(lo);
  const b = rawRatios(hi);
  const t = (f - lo) / (hi - lo);
  return { hp: a.hp + (b.hp - a.hp) * t, damage: a.damage + (b.damage - a.damage) * t };
}
