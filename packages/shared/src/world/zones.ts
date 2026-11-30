// Where a Legend is in the world between visits, and each zone's rules for
// where they arrive. The game server keeps one small record per Legend
// (whereabouts/{uid}, server only) and asks the arriving zone's policy where
// to put them. A new zone (other planets) adds its own policy here and decides
// for itself whether it remembers positions.

export type ZoneId = "aetheria" | "terra" | "forest" | "plains" | "arcadia";
const ZONE_IDS: readonly ZoneId[] = ["aetheria", "terra", "forest", "plains", "arcadia"];

/** A remembered spot in a zone: where the Legend stood and which way they faced. */
export interface SavedSpot {
  x: number;
  z: number;
  rotY: number;
  /** Server time it was saved (ms). */
  at: number;
}

/** How a Legend last left the zone they were in. */
export type LeftBy =
  /** Through the Portal Gate after banking (or leaving a cleared floor), or through a zone gate in the wilds. */
  | "gate"
  /** Fell in Terra or the wilds and woke in the capital. */
  | "fell"
  /** Still there, as far as the server knows (closed the tab, lost the connection). */
  | null;

export interface Whereabouts {
  /** The zone the Legend was last in (null: never anywhere yet). */
  zone: ZoneId | null;
  leftBy: LeftBy;
  /** Positions remembered per zone (only zones whose policy remembers them). */
  spots: Partial<Record<ZoneId, SavedSpot>>;
  updatedAt: number;
}

export const emptyWhereabouts = (): Whereabouts => ({ zone: null, leftBy: null, spots: {}, updatedAt: 0 });

/** Where to put an arriving Legend: their remembered spot, the zone's central spawn, the Portal Gate, or the gate to the Old Forest. */
export type Arrival = { kind: "saved"; spot: SavedSpot } | { kind: "spawn" } | { kind: "portal" } | { kind: "forestGate" };

export interface ZonePolicy {
  /** Positions here are saved (regularly, and when the Legend leaves or drops) and restored on return. */
  remembersPosition: boolean;
  /** How often a moving Legend's spot is saved, ms. */
  saveEveryMs: number;
  /** Where a Legend arrives, from what the server last knew. */
  arrival(w: Whereabouts | null): Arrival;
}

export const ZONE_POLICIES: Record<ZoneId, ZonePolicy> = {
  // The capital remembers where each Legend stood. Back from Terra through the
  // gate: at the gate. Anyone whose last zone was Terra but who never came
  // back through it (closed the tab or lost the connection down there), who fell,
  // who is new, or who has no saved spot: the plaza, the central spawn.
  // From the wilds: back through the Old Forest's gate, at that gate; anyone
  // who left the wilds any other way (closed the tab, lost the connection,
  // fell) wakes at the plaza.
  aetheria: {
    remembersPosition: true,
    saveEveryMs: 30_000,
    arrival(w) {
      if (!w || !w.zone) return { kind: "spawn" };
      if (w.zone === "terra") return w.leftBy === "gate" ? { kind: "portal" } : { kind: "spawn" };
      if (w.zone === "forest") return w.leftBy === "gate" ? { kind: "forestGate" } : { kind: "spawn" };
      if (w.zone === "plains") return { kind: "spawn" };
      // Home from Arcadia through its Portal Gate: at the capital's Portal Gate.
      if (w.zone === "arcadia") return w.leftBy === "gate" ? { kind: "portal" } : { kind: "spawn" };
      const spot = w.spots.aetheria;
      return spot ? { kind: "saved", spot } : { kind: "spawn" };
    },
  },
  // Terra's floors start at their entrance every time: nothing to remember.
  terra: {
    remembersPosition: false,
    saveEveryMs: 0,
    arrival: () => ({ kind: "spawn" }),
  },
  // The wilds: always entered through a gate (WildsRoom places Legends at it); nothing remembered.
  forest: { remembersPosition: false, saveEveryMs: 0, arrival: () => ({ kind: "spawn" }) },
  plains: { remembersPosition: false, saveEveryMs: 0, arrival: () => ({ kind: "spawn" }) },
  arcadia: { remembersPosition: false, saveEveryMs: 0, arrival: () => ({ kind: "spawn" }) },
};

/** Cleans a stored record (missing fields, bad numbers) into a usable one. */
export function normalizeWhereabouts(raw: unknown): Whereabouts {
  const v = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const zone = ZONE_IDS.find((z) => z === v.zone) ?? null;
  const leftBy = v.leftBy === "gate" || v.leftBy === "fell" ? v.leftBy : null;
  const spots: Whereabouts["spots"] = {};
  const given = (v.spots && typeof v.spots === "object" ? v.spots : {}) as Record<string, unknown>;
  for (const id of ["aetheria", "terra"] as const) {
    const s = given[id] as Partial<SavedSpot> | undefined;
    if (s && [s.x, s.z, s.rotY].every((n) => typeof n === "number" && Number.isFinite(n))) {
      spots[id] = { x: s.x!, z: s.z!, rotY: s.rotY!, at: typeof s.at === "number" ? s.at : 0 };
    }
  }
  return { zone, leftBy, spots, updatedAt: typeof v.updatedAt === "number" ? v.updatedAt : 0 };
}
