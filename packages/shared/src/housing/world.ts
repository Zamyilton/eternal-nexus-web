// Houses in the world, the same on the server and in the client: where each
// model of a house stands on its plot, and where a Legend can walk (houses
// are solid outside; their insides are pocket spaces, housing/interiors.ts).

import { HOUSES, type HouseTypeId } from "./catalogue";
import { interiorIndexAt, interiorLayout, interiorOrigin, interiorWalkable, isIndoors } from "./interiors";
import { decorWalkable, type DecorSolids } from "./decor";
import { plotFrame, type Plot } from "./plots";

/** One model of a house, placed in the zone (scale is times TOWN_SCALE). */
export interface HousePlacement {
  model: string;
  x: number;
  z: number;
  rotY: number;
  scale?: number;
}

/** The models of a house standing on a plot (houses.glb). */
export function housePlacements(plot: Plot, type: HouseTypeId): HousePlacement[] {
  const { fx, fz, rx, rz } = plotFrame(plot.rotY);
  return HOUSES[type].pieces.map((p) => ({
    model: p.model,
    x: plot.x + fx * p.forward + rx * p.side,
    z: plot.z + fz * p.forward + rz * p.side,
    rotY: plot.rotY + (p.turn ?? 0),
    ...(p.scale !== undefined ? { scale: p.scale } : {}),
  }));
}

/**
 * Can a body of `radius` stand at (x, z)? Inside a house: on its floors (if
 * it's standing). Outside: wherever the zone allows (`base`), and not inside
 * a standing house's walls. `typeAt` says which house stands on a plot;
 * `solidsAt` what its furniture and shut doors block (housing/decor.ts;
 * without it, the furniture a house comes with).
 */
export function housingWalkable(
  plots: readonly Plot[],
  typeAt: (plotId: string) => HouseTypeId | null | undefined,
  x: number,
  z: number,
  radius: number,
  base: (x: number, z: number) => boolean,
  solidsAt?: (plotId: string) => DecorSolids | null | undefined,
): boolean {
  if (isIndoors(x, z)) {
    const plot = plots.find((p) => p.index === interiorIndexAt(x, z));
    const type = plot && typeAt(plot.id);
    if (!plot || !type) return false;
    const o = interiorOrigin(plot);
    const solids = solidsAt?.(plot.id);
    return solids ? decorWalkable(interiorLayout(type), solids, x - o.x, z - o.z, radius) : interiorWalkable(interiorLayout(type), x - o.x, z - o.z, radius);
  }
  if (!base(x, z)) return false;
  for (const p of plots) {
    const type = typeAt(p.id);
    if (type && Math.hypot(x - p.x, z - p.z) < HOUSES[type].footprint + radius) return false;
  }
  return true;
}
