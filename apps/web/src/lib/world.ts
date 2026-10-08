"use client";

// This screen's copy of the world events the game server announces (shared
// world/events.ts): the dragon's flights. Every room (the capital, the
// forest, the plains) passes its "world:event" and "world:now" messages in;
// scenes read the flight every frame and place the dragon from the shared
// maths, so everyone sees it in the same place at the same moment.

import { FLIGHT_SECONDS, LANDING_AT, DRAGON_TUNING, type DragonFlight, type WorldEvent, type WorldNow } from "@eternal-nexus/shared";
import { serverNow } from "./sky";

let flight: DragonFlight | null = null;
/** A landed dragon still in the plains (its flight id). */
let landed: string | null = null;
const listeners = new Set<(e: WorldEvent) => void>();

export function applyWorldNow(m: WorldNow) {
  for (const e of m.events) applyWorldEvent(e);
}

export function applyWorldEvent(e: WorldEvent) {
  if (e.kind === "dragon") {
    flight = e.flight;
    if (e.flight.kind === "landing") landed = e.flight.id;
  } else if (e.kind === "dragonEnd" && landed === e.id) landed = null;
  listeners.forEach((fn) => fn(e));
}

export function onWorldEvent(fn: (e: WorldEvent) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The flight in the sky now (and seconds since it began), or null. */
export function activeFlight(): { flight: DragonFlight; t: number } | null {
  if (!flight) return null;
  const t = (serverNow() - flight.startAt) / 1000;
  if (t < -5) return null;
  if (t <= FLIGHT_SECONDS) return { flight, t };
  // A landing stays down (in the plains) until it's slain or flies off.
  if (flight.kind === "landing" && landed === flight.id && t < LANDING_AT + DRAGON_TUNING.stayMinutes * 60) return { flight, t };
  return null;
}

/** Tests: forget everything. */
export function resetWorld() {
  flight = null;
  landed = null;
}
