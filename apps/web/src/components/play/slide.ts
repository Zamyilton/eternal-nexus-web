// Walking into things: the Legend slides along walls and around trees and
// the well instead of stopping dead (used by WalkingLegend every frame).

/** Is this spot clear for the Legend (the room's walls, buildings, trees, houses)? */
export type Walkable = (x: number, z: number) => boolean;

// When the way ahead is blocked, try veering off at these angles (radians),
// each side in turn, so the Legend slides along walls and around trees and
// the well instead of stopping.
const VEER = [0.35, 0.7, 1.05, 1.4];
/** Walking straight into a wall (both sides equally open only this far round): stop, don't drift sideways. */
const HEAD_ON = 1.0;

/**
 * Moves `pos` by `step` if the way is clear, sliding around obstacles; returns
 * false if fully blocked. `side` remembers which way the last slide went, so
 * the Legend keeps sliding the same way along a wall instead of jittering.
 */
export function tryMove(pos: { x: number; z: number }, step: { x: number; z: number }, walkable: Walkable, side: { current: number }): boolean {
  // Never trap a Legend who somehow ended up inside an obstacle: let them walk out.
  if (walkable(pos.x + step.x, pos.z + step.z) || !walkable(pos.x, pos.z)) {
    pos.x += step.x;
    pos.z += step.z;
    side.current = 0;
    return true;
  }
  for (const a of VEER) {
    // Shorter the further we veer, so sliding feels like brushing past.
    const k = Math.cos(a);
    const clear = (sign: number, reach: number) => {
      const c = Math.cos(a * sign);
      const s = Math.sin(a * sign);
      return walkable(pos.x + (step.x * c - step.z * s) * k * reach, pos.z + (step.x * s + step.z * c) * k * reach);
    };
    const free = [1, -1].filter((sign) => clear(sign, 1));
    if (!free.length) continue;
    let sign = free[0]!;
    if (free.length === 2) {
      // Both ways open: carry on the way we were sliding; else the side with more room
      // (round a tree); square on to a flat wall (no side better), stop instead of drifting.
      const roomy = free.filter((sg) => clear(sg, 3));
      if (side.current) sign = side.current;
      else if (roomy.length === 1) sign = roomy[0]!;
      else if (a >= HEAD_ON) return false;
    }
    const c = Math.cos(a * sign);
    const s = Math.sin(a * sign);
    pos.x += (step.x * c - step.z * s) * k;
    pos.z += (step.x * s + step.z * c) * k;
    side.current = sign;
    return true;
  }
  return false;
}

