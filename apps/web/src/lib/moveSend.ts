// Sending the Legend's position. Moves go out about ten times a second, and
// the game server checks the straight line between each one and the last
// (movement.ts: never through a wall). Sliding round a corner, a tree or the
// well between two sends, that straight line can cut through the obstacle
// and the server snaps the Legend back. So whenever the path bends, the bend
// itself is sent at once: the server then sees the path the Legend took.

import type { MoveMessage } from "@eternal-nexus/shared";

/** A bend sharper than this (radians) since the last sent spot is sent straight away. */
const BEND = (20 * Math.PI) / 180;
/** Shortest leg worth checking for a bend (metres): smaller jitters don't count. */
const MIN_LEG = 0.08;
/** Never more often than this (ms), however twisty the path. */
export const CORNER_GAP_MS = 30;

/**
 * The spot to send now because the path bent there: `prev` (the previous
 * frame's position) when the way from the last sent spot to it and the way on
 * from it to `next` differ by more than BEND. Null otherwise.
 */
export function cornerToSend(lastSent: MoveMessage | null, prev: MoveMessage | null, next: MoveMessage): MoveMessage | null {
  if (!lastSent || !prev) return null;
  const ax = prev.x - lastSent.x;
  const az = prev.z - lastSent.z;
  const bx = next.x - prev.x;
  const bz = next.z - prev.z;
  const la = Math.hypot(ax, az);
  const lb = Math.hypot(bx, bz);
  if (la < MIN_LEG || lb < 1e-4) return null;
  return (ax * bx + az * bz) / (la * lb) < Math.cos(BEND) ? prev : null;
}
