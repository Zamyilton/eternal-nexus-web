// The capital's duel bubbles (shared duel/bubble.ts): the capital opens one
// when a duel there is accepted, the bubble's DuelRoom admits only the two
// Legends it was opened for (each with a single-use ticket), and when the
// duel is over the capital takes the dome down. Rooms can only be made from
// a bubble opened here, so a client can't make one up.

import { randomUUID } from "node:crypto";
import type { DuelRing } from "@eternal-nexus/shared";

export interface BubbleSide {
  uid: string;
  name: string;
}

export interface Bubble {
  id: string;
  ring: DuelRing;
  a: BubbleSide;
  b: BubbleSide;
  /** ticket → account (single use). */
  tickets: Map<string, string>;
  /** The capital's copy that opened it (its dome is shown there). */
  copy: string;
  openedAt: number;
  /** The duel is over (or never began): the capital takes the dome down. */
  onEnd: () => void;
  ended: boolean;
}

const bubbles = new Map<string, Bubble>();
/** How long the two have to step in before the bubble gives up, ms. */
export const BUBBLE_JOIN_MS = 30_000;

export function openBubble(ring: DuelRing, a: BubbleSide, b: BubbleSide, copy: string, onEnd: () => void): Bubble {
  const bubble: Bubble = {
    id: randomUUID(),
    ring,
    a,
    b,
    tickets: new Map([
      [randomUUID(), a.uid],
      [randomUUID(), b.uid],
    ]),
    copy,
    openedAt: Date.now(),
    onEnd,
    ended: false,
  };
  bubbles.set(bubble.id, bubble);
  return bubble;
}

export function bubbleById(id: unknown): Bubble | undefined {
  return typeof id === "string" ? bubbles.get(id) : undefined;
}

/** The ticket made out to this account in this bubble. */
export function ticketFor(b: Bubble, uid: string): string | undefined {
  for (const [t, u] of b.tickets) if (u === uid) return t;
  return undefined;
}

/** Is this account in a bubble that's still going? */
export function inBubble(uid: string): boolean {
  for (const b of bubbles.values()) if (!b.ended && (b.a.uid === uid || b.b.uid === uid)) return true;
  return false;
}

/** The duel is over: the dome comes down (once). */
export function closeBubble(b: Bubble) {
  if (b.ended) return;
  b.ended = true;
  bubbles.delete(b.id);
  b.onEnd();
}
