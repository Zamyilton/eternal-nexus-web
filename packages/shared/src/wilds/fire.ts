// Fire in the wilds: where the dragon breathes (or a fire spreads), grass,
// trees and wooden structures burn for a while, spread to their neighbours
// with the wind, hurt anyone standing in them, and leave the ground scorched,
// which slowly grows back. Rain puts fires out faster. The game server runs
// the fire (apps/server/src/wilds/fire.ts) on the zone's grid (wilds/zones.ts
// FIRE_CELL); clients draw it. Canon has no fire rules: every number here is
// a placeholder (docs/decisions.md → "Fire").

import { FUEL, type FuelKind } from "./zones";

export const FIRE_TUNING = {
  /** The fire updates this often (seconds). */
  tick: 0.5,
  /** How long each fuel burns once lit (seconds), and how hot it gets (0–255). */
  burnSeconds: { [FUEL.none]: 0, [FUEL.grass]: 18, [FUEL.brush]: 30, [FUEL.trees]: 60, [FUEL.structure]: 90 } as Record<FuelKind, number>,
  peakHeat: { [FUEL.none]: 0, [FUEL.grass]: 150, [FUEL.brush]: 190, [FUEL.trees]: 255, [FUEL.structure]: 235 } as Record<FuelKind, number>,
  /** Chance per tick that a burning cell lights each neighbour, by the neighbour's fuel… */
  spread: { [FUEL.none]: 0, [FUEL.grass]: 0.05, [FUEL.brush]: 0.04, [FUEL.trees]: 0.03, [FUEL.structure]: 0.035 } as Record<FuelKind, number>,
  /** …more downwind (×), less upwind. */
  windBoost: 2.2,
  /** In rain, spread is this share and fires burn out this many times faster; in a storm, more so. */
  rainSpread: 0.25,
  rainBurnout: 2.5,
  stormSpread: 0.1,
  stormBurnout: 4,
  /** Most cells burning at once in a zone (a safety cap; the oldest go out first). */
  maxBurning: 220,
  /** A scorched cell grows back over this many real minutes. */
  regrowMinutes: 12,
  /** Standing in a burning cell hurts this much per second at full heat (scaled by heat). */
  dps: 14,
} as const;

/** One cell's state as clients see it. */
export interface FireCellView {
  /** 0 not burning … 255 at its hottest. */
  heat: number;
  /** 0 untouched … 255 freshly scorched (falls as it grows back). */
  scorch: number;
}

/** Wind over the wilds (radians, the way it blows towards), from the weather's wind and a slow drift. */
export function windAngle(ms: number): number {
  return ((ms / 600_000) % 1) * Math.PI * 2 * 0.25 + Math.PI * 0.15;
}
