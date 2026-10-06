// A Legend's fighting numbers: their own stats plus everything equipped.

import { STAT_IDS, type StatBlock } from "../stats";
import { GEAR, gearBonus, type GearInstance, type GearSlot } from "./gear";

export interface Build {
  /** Stats with gear bonuses (canon: equipment boosts stack on base stats while equipped). */
  stats: StatBlock;
  /** The equipped weapon's power: extra damage, percent. */
  power: number;
}

export interface Equipment {
  stats: StatBlock;
  gear: GearInstance[];
  equipped: Partial<Record<GearSlot, string>>;
}

export function equippedGear(p: Pick<Equipment, "gear" | "equipped">): Partial<Record<GearSlot, GearInstance>> {
  const out: Partial<Record<GearSlot, GearInstance>> = {};
  for (const [slot, id] of Object.entries(p.equipped) as Array<[GearSlot, string | undefined]>) {
    const inst = id ? p.gear.find((g) => g.id === id) : undefined;
    if (inst && GEAR[inst.base]?.slot === slot) out[slot] = inst;
  }
  return out;
}

export function buildOf(p: Equipment): Build {
  const stats = { ...p.stats };
  let power = 0;
  for (const inst of Object.values(equippedGear(p))) {
    if (!inst) continue;
    const b = gearBonus(inst);
    for (const id of STAT_IDS) stats[id] += b.stats[id] ?? 0;
    power += b.power;
  }
  return { stats, power };
}
