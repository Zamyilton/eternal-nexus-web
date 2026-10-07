// Saved positions: where an arriving Legend goes (the zone's policy in
// shared world/zones.ts), and making sure a remembered spot is still a good
// one. The capital can change between visits (a new building, a bench where
// they stood, a wider wall); a spot that's no longer walkable moves to the
// nearest one that is.

import { ZONE_POLICIES, isWalkable, type Arrival, type TownLayout, type Whereabouts } from "@eternal-nexus/shared";

/** A little wider than a Legend, so they can walk off in any direction. */
const SAFE_RADIUS = 0.45;

/**
 * The nearest walkable spot to (x, z) in the capital, searching outwards in
 * rings; null if nothing within `maxDistance` (the caller falls back to the
 * central spawn).
 */
export function nearestSafeSpot(layout: TownLayout, x: number, z: number, maxDistance = 14): { x: number; z: number } | null {
  if (![x, z].every(Number.isFinite)) return null;
  if (isWalkable(layout, x, z, SAFE_RADIUS)) return { x, z };
  for (let r = 0.4; r <= maxDistance; r += 0.4) {
    // More points on bigger rings, so the gaps stay small.
    const n = Math.max(12, Math.ceil((2 * Math.PI * r) / 0.35));
    let best: { x: number; z: number } | null = null;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (isWalkable(layout, px, pz, SAFE_RADIUS)) {
        best = { x: px, z: pz };
        break;
      }
    }
    if (best) return best;
  }
  return null;
}

export type ArrivalSpot = { kind: Arrival["kind"]; x: number; z: number; rotY: number };

/**
 * Where a Legend arrives in the capital: their saved spot (moved to the
 * nearest safe one if it's no longer walkable), the Portal Gate, the gate
 * to the Old Forest, or the central spawn. `spawn`, `portal` and
 * `forestGate` pick a free spot near those.
 */
export function aetheriaArrival(
  layout: TownLayout,
  w: Whereabouts | null,
  places: {
    spawn: () => { x: number; z: number; rotY: number };
    portal: () => { x: number; z: number; rotY: number };
    forestGate?: () => { x: number; z: number; rotY: number };
  },
): ArrivalSpot {
  const arrival = ZONE_POLICIES.aetheria.arrival(w);
  if (arrival.kind === "portal") return { kind: "portal", ...places.portal() };
  if (arrival.kind === "forestGate" && places.forestGate) return { kind: "forestGate", ...places.forestGate() };
  if (arrival.kind === "saved") {
    const safe = nearestSafeSpot(layout, arrival.spot.x, arrival.spot.z);
    if (safe) return { kind: "saved", x: safe.x, z: safe.z, rotY: Number.isFinite(arrival.spot.rotY) ? arrival.spot.rotY : 0 };
  }
  return { kind: "spawn", ...places.spawn() };
}
