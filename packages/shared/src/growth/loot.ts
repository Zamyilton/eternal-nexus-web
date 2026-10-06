// What Terra drops. Canon (docs/canon.md → "Dungeon Rewards"): loot is
// weapons, armour, materials and consumables appropriate to the tier; bosses
// drop significantly better loot (higher-tier equipment, rare materials),
// shared among every Legend present, and the killing blow gets a bonus drop
// roll. Luck improves loot quality. Rates and tables are placeholders
// (docs/decisions.md). Every Legend rolls their own loot.

import type { ClassId } from "../classes";
import { TIER_INDEX, tierOf } from "../dungeon/floors";
import { expectedLevel } from "./leveling";
import { GEAR_LIST, GRADES, MATERIALS, RARITIES, gradeForLevel, type GearInstance, type GearSlot, type Rarity } from "./gear";

export type LootDrop =
  | { kind: "gear"; item: Omit<GearInstance, "id"> }
  | { kind: "material"; id: string; count: number }
  | { kind: "potion"; id: string; count: number };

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

/** Rolls a rarity. `luckTilt` (0..1, statMath rarityLuckOf) moves weight from Common to the rarer tiers; bosses roll one tier up. */
export function rollRarity(floor: number, luckTilt: number, boss: boolean, rng: () => number): Rarity {
  const t = Math.min(3, TIER_INDEX[tierOf(floor)] + (boss ? 1 : 0));
  const w = [...RARITY_WEIGHTS[t]!];
  const moved = w[0]! * 0.5 * luckTilt;
  w[0]! -= moved;
  w[1]! += moved * 0.6;
  w[2]! += moved * 0.3;
  if (w[3]! > 0 || t >= 1) w[3]! += moved * 0.1;
  else w[2]! += moved * 0.1;
  // Bosses never drop Common gear.
  if (boss) w[0] = 0;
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

function rollMaterial(floor: number, boss: boolean, rng: () => number): { id: string; count: number } {
  const deep = floor >= MATERIALS["void-crystal"]!.fromFloor;
  const mid = floor >= MATERIALS["starmetal-ingot"]!.fromFloor;
  const r = rng();
  if (boss && deep && r < 0.4) return { id: "void-crystal", count: 1 + Math.floor(rng() * 2) };
  if (deep && r < 0.12) return { id: "void-crystal", count: 1 };
  if (mid && r < (boss ? 0.6 : 0.3)) return { id: "starmetal-ingot", count: 1 + (boss ? Math.floor(rng() * 2) : 0) };
  if (r < 0.6) return { id: "etherite-shard", count: 1 + Math.floor(rng() * (boss ? 3 : 2)) };
  return { id: "rune-dust", count: 2 + Math.floor(rng() * (boss ? 6 : 4)) };
}

/** One Legend's roll from a source. `hiddenFind` (statMath hiddenLootOf, Perception) can add a concealed extra find to a chest. */
export function rollLoot(
  source: LootSource,
  floor: number,
  classId: ClassId,
  luckTilt: number,
  rng: () => number,
  hiddenFind = 0,
): LootDrop[] {
  const c = CHANCES[source];
  const boss = source === "boss" || source === "bonus";
  const out: LootDrop[] = [];
  if (rng() < c.gear) out.push({ kind: "gear", item: rollGear(floor, classId, luckTilt, boss, rng) });
  if (rng() < c.material) {
    const m = rollMaterial(floor, boss, rng);
    out.push({ kind: "material", ...m });
  }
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
