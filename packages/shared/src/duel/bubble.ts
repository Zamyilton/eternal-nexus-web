// A duel in the capital (canon "Duels": they may happen anywhere, Safe Zones
// included). The capital itself has no fighting, so when a duel there is
// accepted the Nexus forms a bubble where the two stand: a separate fight
// (apps/server DuelRoom) on a ring of clear ground at that spot, drawn with
// the capital around it. Onlookers in the capital see the dome and the two
// names; the duellists come back to where they stood. decisions.md
// "Duels anywhere".

import { isWalkable, type TownLayout } from "../town/townLayout";
import { DUEL } from "../wilds/protocol";

export const DUEL_ROOM = "duel";

/** A duel bubble on clear ground in the capital (centre and radius, metres). */
export interface DuelRing {
  x: number;
  z: number;
  r: number;
}

/** Server → client in the capital (WILDS_MESSAGES.duelGo): walk into the bubble. */
export interface DuelGo {
  roomId: string;
  ticket: string;
  ring: DuelRing;
  opponent: string;
}

export interface DuelJoinOptions {
  ticket: string;
}

/** Sent once both are in the bubble (DUNGEON hello reply carries the fight; this carries the duel). */
export interface DuelWelcome {
  ring: DuelRing;
  opponent: string;
  startsAt: number;
  endsAt: number;
}

/** What onlookers in the capital see: a dome and the two names. */
export interface DuelBubbleView {
  id: string;
  x: number;
  z: number;
  r: number;
  a: string;
  b: string;
}

/** Is a ring of radius r at (x, z) all open ground (props smaller than a bench are set aside while it stands)? */
export function ringIsClear(layout: TownLayout, x: number, z: number, r: number): boolean {
  if (!isWalkable(layout, x, z, 0.6)) return false;
  for (const k of [0.5, 1]) {
    const rr = r * k;
    const n = Math.max(10, Math.ceil((2 * Math.PI * rr) / 1.1));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      if (!isWalkable(layout, x + Math.sin(a) * rr, z + Math.cos(a) * rr, 0.35)) return false;
    }
  }
  return true;
}

/**
 * Where the bubble forms for two Legends at a and b: on clear ground as near
 * their midpoint as it can be, as big as fits (up to DUEL.capitalRadius,
 * never under capitalMinRadius). Null if there's no room within 12 m.
 */
export function bubbleSpot(layout: TownLayout, a: { x: number; z: number }, b: { x: number; z: number }): DuelRing | null {
  const mx = (a.x + b.x) / 2;
  const mz = (a.z + b.z) / 2;
  for (let r = DUEL.capitalRadius; r >= DUEL.capitalMinRadius; r -= 0.5) {
    for (let d = 0; d <= 12; d += 1) {
      const n = d === 0 ? 1 : Math.max(8, Math.ceil((2 * Math.PI * d) / 1.5));
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2;
        const x = mx + Math.sin(t) * d;
        const z = mz + Math.cos(t) * d;
        if (ringIsClear(layout, x, z, r)) return { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, r };
      }
    }
  }
  return null;
}
