// The Terra dungeon: 100 floors (CLAUDE.md), tiers by floor, a boss every 10
// floors, checkpoints on boss floors. Phase 3a builds floors 1–10.
//
// Wave make-up, scaling and reward amounts are placeholders (docs/decisions.md).

import type { MonsterKind } from "./monsters";

export const DUNGEON_FLOORS = 100;
/** Floors playable in this build. */
export const BUILT_FLOORS = 10;

export type DungeonTier = "Common" | "Rare" | "Elite" | "Legendary";

/** Canon tiers by floor band (CLAUDE.md): 1–25 Common, 26–50 Rare, 51–75 Elite, 76–100 Legendary. */
export function tierOf(floor: number): DungeonTier {
  if (floor <= 25) return "Common";
  if (floor <= 50) return "Rare";
  if (floor <= 75) return "Elite";
  return "Legendary";
}

export const isBossFloor = (floor: number) => floor % 10 === 0;
/** Boss floors are checkpoints: reaching one banks the run and saves the floor. */
export const isCheckpointFloor = isBossFloor;

/** The floor a Legend may start a run on: floor 1, or their last checkpoint (if built). */
export function allowedStartFloors(checkpointFloor: number): number[] {
  const floors = [1];
  if (checkpointFloor >= 10 && checkpointFloor <= BUILT_FLOORS) floors.push(checkpointFloor);
  return floors;
}

export interface FloorPlan {
  floor: number;
  tier: DungeonTier;
  boss: MonsterKind | null;
  /** Each wave spawns once the previous one is cleared. */
  waves: Array<Partial<Record<MonsterKind, number>>>;
  /** Monster HP and damage multipliers for this depth (a boss's HP is set by its own entry, not scaled). */
  hpScale: number;
  damageScale: number;
  /** Nexium for clearing the floor, and in the chest that appears when it's cleared. */
  clearNexium: number;
  chestNexium: number;
  /** Banner subtitle. */
  intro: string;
}

const WAVES: Record<number, FloorPlan["waves"]> = {
  1: [{ shade: 4 }],
  2: [{ shade: 4 }, { shade: 2, sentinel: 1 }],
  3: [{ shade: 3, sentinel: 2 }],
  4: [{ shade: 3 }, { brute: 1, shade: 2 }],
  5: [{ shade: 4, sentinel: 2 }, { brute: 1 }],
  6: [{ shade: 5 }, { sentinel: 2, brute: 1 }],
  7: [
    { shade: 4, sentinel: 2 },
    { shade: 3, sentinel: 2 },
  ],
  8: [{ brute: 2 }, { shade: 4, sentinel: 1 }],
  9: [
    { shade: 5, sentinel: 2 },
    { brute: 2, shade: 2 },
  ],
  10: [],
};

const INTROS: Record<number, string> = {
  1: "Shades stir in the dark",
  2: "Something watches from the far wall",
  3: "Sentinels guard the way down",
  4: "Something heavy approaches",
  5: "The stone remembers intruders",
  6: "Hold the line",
  7: "The walls are full of eyes",
  8: "The ground shakes",
  9: "The gate is close",
  10: "Warden of the First Gate",
};

export function floorPlan(floor: number): FloorPlan {
  if (floor < 1 || floor > BUILT_FLOORS) throw new Error(`Floor ${floor} isn't built yet`);
  return {
    floor,
    tier: tierOf(floor),
    boss: isBossFloor(floor) ? "warden" : null,
    waves: WAVES[floor] ?? [],
    hpScale: 1 + (floor - 1) * 0.09,
    damageScale: 1 + (floor - 1) * 0.05,
    clearNexium: isBossFloor(floor) ? 0 : 5 + floor,
    chestNexium: isBossFloor(floor) ? 50 : 10 + floor * 2,
    intro: INTROS[floor] ?? "",
  };
}

/** Extra Nexium for the Legend who lands the killing blow on a boss (canon "bonus drop roll"; fixed here, never random). */
export const KILLING_BLOW_BONUS = 25;

/** Portal Gate fee from Aetheria to Terra (canon: portals charge a Nexium fee). Waived if the Legend can't pay. */
export const PORTAL_FEE_TERRA = 10;

/** Share of max HP restored when a floor is cleared (a breather before the next). */
export const CLEAR_HEAL = 0.25;
