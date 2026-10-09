// Mage aim assist (decisions.md "Mage aiming"), on by default and switched in
// Settings. The game server applies it when a Mage's attack or spell asks for
// it, so it can't be made stronger from the client:
//  - monsters: a full lock on the best monster ahead (closest to where the
//    Mage aimed, then nearest) within reach
//  - Legends (duels, sparring, PvP): a soft nudge only, a share of the way
//    towards a Legend already almost in the sights, never more than a few
//    degrees, so PvP stays a matter of aim
// Placeholder numbers.

export const AIM_ASSIST = {
  /** Monsters within this half-angle of the aim (radians) can be locked onto. */
  lockHalfArc: (75 * Math.PI) / 180,
  /** Legends within this half-angle are nudged towards… */
  softHalfArc: (14 * Math.PI) / 180,
  /** …by this share of the gap… */
  softShare: 0.5,
  /** …but never more than this (radians). */
  softMax: (6 * Math.PI) / 180,
  /** How far it looks when the move has no reach of its own (metres). */
  defaultRange: 14,
} as const;

export interface AimTarget {
  x: number;
  z: number;
  /** Body radius, metres. */
  r: number;
  legend: boolean;
}

const angleTo = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(tx - fx, tz - fz);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The aim after assist, from (x, z) aiming `aim` with a move reaching `range` metres. */
export function assistAim(x: number, z: number, aim: number, range: number, targets: readonly AimTarget[]): number {
  let lock: { a: number; score: number } | null = null;
  let soft: { gap: number; d: number } | null = null;
  for (const t of targets) {
    const d = Math.hypot(t.x - x, t.z - z);
    if (d > range + t.r || d < 1e-3) continue;
    const a = angleTo(x, z, t.x, t.z);
    const gap = wrap(a - aim);
    if (t.legend) {
      if (Math.abs(gap) <= AIM_ASSIST.softHalfArc && (!soft || Math.abs(gap) < Math.abs(soft.gap))) soft = { gap, d };
    } else if (Math.abs(gap) <= AIM_ASSIST.lockHalfArc) {
      // Closest to the aim first; distance breaks near-ties.
      const score = Math.abs(gap) + (d / Math.max(1, range)) * 0.35;
      if (!lock || score < lock.score) lock = { a, score };
    }
  }
  // A Legend right in the sights wins over a monster further off the aim.
  if (soft && (!lock || Math.abs(soft.gap) < Math.abs(wrap(lock.a - aim)))) {
    const turn = Math.sign(soft.gap) * Math.min(AIM_ASSIST.softMax, Math.abs(soft.gap) * AIM_ASSIST.softShare);
    return wrap(aim + turn);
  }
  return lock ? lock.a : aim;
}
