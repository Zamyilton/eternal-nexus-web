// Server-side movement checks shared by the hub and the dungeon: no faster
// than sprinting, no higher than a jump, no longer in the air than a jump
// lasts (no flying), never through walls. A refused move leaves the Legend
// where they were, and the client is told to snap back.

import { JUMP_AIR_TIME, JUMP_HEIGHT, SPRINT_SPEED, type MoveMessage } from "@eternal-nexus/shared";

/** Fastest allowed speed (sprinting), with headroom for timing jitter. */
export const MAX_SPEED = SPRINT_SPEED * 1.25;
/** Highest a Legend can be off the ground: one jump, plus a little slack. */
export const MAX_HEIGHT = JUMP_HEIGHT + 0.25;
/** Longest a Legend can stay off the ground: one jump, plus network slack. Longer is flying. */
export const MAX_AIR_MS = JUMP_AIR_TIME * 1000 + 450;
/** Most distance that can be "saved up", so bunched-up packets still pass. */
export const MOVE_BUDGET_CAP = 2.5;

/** Per-Legend movement bookkeeping. */
export interface MoveTracker {
  moveBudget: number;
  /** Agility's speed bonus in Terra (1 = none). */
  speedMult?: number;
  lastMoveAt: number;
  airSince: number | null;
  /** Extra distance allowed for a moment (a dodge roll), used before the budget, and when it runs out (ms). */
  burst?: number;
  burstUntil?: number;
}

export function newMoveTracker(now = Date.now()): MoveTracker {
  return { moveBudget: MOVE_BUDGET_CAP, lastMoveAt: now, airSince: null };
}

export type MoveVerdict = { ok: true; y: number; air: boolean; gait: 0 | 1 | 2 } | { ok: false };

/**
 * Checks a move from `from` to `m`. `walkable` is the room's wall test (with
 * a radius a little smaller than the client's, so honest moves never fail).
 */
export function checkMove(
  t: MoveTracker,
  from: { x: number; z: number },
  m: MoveMessage,
  walkable: (x: number, z: number) => boolean,
  now = Date.now(),
): MoveVerdict {
  if (!m || ![m.x, m.z, m.y, m.rotY].every(Number.isFinite)) return { ok: false };
  t.moveBudget = Math.min(MOVE_BUDGET_CAP, t.moveBudget + (MAX_SPEED * (t.speedMult ?? 1) * Math.max(0, now - t.lastMoveAt)) / 1000);
  t.lastMoveAt = now;
  const airborne = m.y > 0.05;
  if (airborne) t.airSince ??= now;
  const flying = m.y < -0.05 || m.y > MAX_HEIGHT || (airborne && now - (t.airSince ?? now) > MAX_AIR_MS);
  const dist = Math.hypot(m.x - from.x, m.z - from.z);
  if (t.burst && now > (t.burstUntil ?? 0)) t.burst = 0;
  const burst = t.burst ?? 0;
  const budget = t.moveBudget + burst;
  // Check the entire segment, not just its endpoint (thin walls can be crossed
  // within an otherwise legitimate movement budget).
  const steps = Math.ceil(dist / 0.1);
  const blocked = dist <= budget && Array.from({ length: steps + 1 }, (_, i) => {
    const part = steps ? i / steps : 1;
    return !walkable(from.x + (m.x - from.x) * part, from.z + (m.z - from.z) * part);
  }).some(Boolean);
  if (flying || dist > budget || blocked) {
    // Rejected packets must not buy a fresh jump/flight timer.
    return { ok: false };
  }
  if (!airborne) t.airSince = null;
  // A roll's extra distance is spent first.
  const fromBurst = Math.min(burst, dist);
  t.burst = burst - fromBurst;
  t.moveBudget -= dist - fromBurst;
  return { ok: true, y: Math.max(0, m.y), air: Boolean(m.air) || airborne, gait: m.gait === 1 || m.gait === 2 ? m.gait : 0 };
}

/** A dodge roll: `distance` more metres allowed over the next `ms` (with slack for the network). */
export function allowBurst(t: MoveTracker, distance: number, ms: number, now = Date.now()) {
  t.burst = (t.burst ?? 0) + distance;
  t.burstUntil = now + ms;
}

/** After a teleport (travel, new floor): full budget, on the ground. */
export function resetMoveTracker(t: MoveTracker, now = Date.now()) {
  t.burst = 0;
  t.moveBudget = MOVE_BUDGET_CAP;
  t.lastMoveAt = now;
  t.airSince = null;
}
