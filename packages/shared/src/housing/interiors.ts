// A house's inside: rooms on a grid, doorways between them, furniture, and
// where a Legend can walk. Pure data, built the same way on the server
// (moves are checked against it) and the client (it draws it).
//
// Insides are bigger than the outsides suggest (a castle's twelve rooms
// wouldn't fit in its hex). Each loaded house's inside sits far from the zone
// itself, in the same room's space, at interiorOrigin(plot): entering is a
// step from the door to there, and leaving the step back.
//
// Local frame: the front door is at (0, 0) in the middle of the entry
// room's front wall; rooms go back (towards -z) and sideways from there.
// Models come from the KayKit Furniture Bits and Dungeon packs
// (interiors.glb, tools/models/build-houses.mjs).

import { HOUSES, type HouseTypeId } from "./catalogue";
import type { Plot } from "./plots";

export type RoomKind =
  | "cabin"
  | "hall"
  | "bedroom"
  | "kitchen"
  | "living"
  | "study"
  | "dining"
  | "guest"
  | "library"
  | "armoury"
  | "chapel"
  | "gallery"
  | "great-hall";

export const ROOM_NAMES: Record<RoomKind, string> = {
  cabin: "The Cabin",
  hall: "Entrance Hall",
  bedroom: "Bedroom",
  kitchen: "Kitchen",
  living: "Sitting Room",
  study: "Study",
  dining: "Dining Room",
  guest: "Guest Room",
  library: "Library",
  armoury: "Armoury",
  chapel: "Chapel",
  gallery: "Gallery",
  "great-hall": "Great Hall",
};

const ROOM_ORDER: RoomKind[] = ["hall", "bedroom", "kitchen", "living", "study", "dining", "guest", "library", "armoury", "chapel", "gallery", "great-hall"];

export interface InteriorRoom {
  index: number;
  kind: RoomKind;
  name: string;
  /** Floor rectangle (inside the walls). */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** A gap in a wall between two rooms (or the front door), as the rectangle a Legend walks through. */
export interface Doorway {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** The wall runs along x ("x") or z ("z"). */
  along: "x" | "z";
  /** Rooms either side (-1: outside, for the front door). */
  a: number;
  b: number;
}

/** A wall segment (between doorways), centre line from (x0, z0) to (x1, z1). */
export interface WallSegment {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface Furnishing {
  model: string;
  x: number;
  z: number;
  rotY: number;
  scale?: number;
  /** On the wall at this height (frames, banners, torches), metres. */
  y?: number;
}

export interface InteriorLayout {
  type: HouseTypeId;
  rooms: InteriorRoom[];
  doorways: Doorway[];
  walls: WallSegment[];
  furniture: Furnishing[];
  /** All the furniture a house comes with, before any near doorways is left out (decor seeding moves it somewhere free). */
  starter: Furnishing[];
  /** Solid furniture (circles). */
  blockers: Array<{ x: number; z: number; r: number }>;
  /** Where Legends arrive, just inside the front door, facing in. */
  entry: { x: number; z: number; rotY: number };
  /** The front door (stand near it to leave). */
  door: { x: number; z: number };
  /** Bounds of everything, for the camera and the 2D view. */
  bounds: { x0: number; z0: number; x1: number; z1: number };
  wallHeight: number;
}

/** Wall thickness and door width, metres. */
export const WALL = 0.4;
export const DOOR_WIDTH = 2;
/** Within this distance of the front door (inside), Legends can leave. */
export const DOOR_REACH = 2.2;

/** Rooms grow with the house: a hut's room is small, a castle's halls are grand. */
function roomSize(tier: number): number {
  return tier <= 3 ? 7 : tier <= 10 ? 8.5 : tier <= 16 ? 10 : 11.5;
}

function gridFor(n: number): { cols: number; rows: number } {
  const cols = n <= 2 ? n : n <= 4 ? 2 : n <= 9 ? 3 : 4;
  return { cols, rows: Math.ceil(n / cols) };
}

/** Furniture models are drawn at this scale (the packs' units are a little over a metre). */
export const FURNITURE_SCALE = 0.7;

/**
 * Furniture for one room around its middle (cx, cz), `size` across; front (door side) is +z.
 * Floor pieces sit at fractions of the room's half-size (less a margin); wall pieces (fz = -1, a height y) hang on the back wall.
 */
function furnish(kind: RoomKind, cx: number, cz: number, size: number, out: Furnishing[], solid: InteriorLayout["blockers"]) {
  const h = size / 2 - 0.6;
  const put = (model: string, fx: number, fz: number, rotY: number, r = 0, extra: Partial<Furnishing> = {}) => {
    const onWall = fz <= -0.94 && extra.y !== undefined;
    const x = cx + fx * h;
    const z = onWall ? cz - size / 2 + 0.02 : cz + fz * h;
    out.push({ model, x, z, rotY, ...extra });
    if (r > 0) solid.push({ x, z, r });
  };
  const back = Math.PI; // facing +z (towards the room's front)
  switch (kind) {
    case "cabin":
      put("bed_single_A", -0.62, -0.55, Math.PI / 2, 0.9);
      put("table_small", 0.45, -0.4, 0, 0.55);
      put("chair_A_wood", 0.45, -0.05, back, 0.3);
      put("rug_oval_A", 0, 0.1, 0);
      put("lamp_standing", 0.75, 0.6, 0, 0.25);
      break;
    case "hall":
      put("rug_rectangle_stripes_A", 0, 0, Math.PI / 2);
      put("table_small", -0.7, -0.6, 0, 0.55);
      put("lamp_standing", 0.75, -0.7, 0, 0.25);
      put("pictureframe_large_A", 0, -0.96, 0, 0, { y: 1.9 });
      put("chair_B_wood", 0.72, 0.5, -Math.PI / 2, 0.3);
      break;
    case "bedroom":
      put("bed_double_A", 0, -0.62, 0, 1.3);
      put("cabinet_small", -0.7, -0.75, 0, 0.4);
      put("lamp_table", -0.7, -0.75, 0, 0, { y: 0.75 });
      put("rug_oval_B", 0, 0.25, 0);
      put("pictureframe_medium", 0.7, -0.96, 0, 0, { y: 1.8 });
      break;
    case "kitchen":
      put("table_medium", 0, -0.1, 0, 1.0);
      put("chair_A_wood", -0.42, -0.1, Math.PI / 2, 0.3);
      put("chair_A_wood", 0.42, -0.1, -Math.PI / 2, 0.3);
      put("barrel_large", -0.75, -0.75, 0, 0.6);
      put("keg", 0.75, -0.75, 0, 0.55);
      put("shelf_small", 0, -0.97, 0, 0, { y: 1.5 });
      put("plate_food_A", 0, -0.1, 0, 0, { y: 0.7 });
      break;
    case "living":
      put("couch_pillows", 0, -0.6, 0, 1.1);
      put("table_low", 0, -0.05, 0, 0.6);
      put("armchair_pillows", -0.65, 0.2, Math.PI / 2, 0.55);
      put("rug_rectangle_A", 0, -0.15, 0);
      put("lamp_standing", 0.75, -0.75, 0, 0.25);
      put("pictureframe_large_B", 0, -0.96, 0, 0, { y: 2 });
      break;
    case "study":
      put("shelf_B_large_decorated", -0.4, -0.97, 0, 0, { y: 1.3 });
      put("shelf_B_large_decorated", 0.4, -0.97, 0, 0, { y: 1.3 });
      put("table_small", 0.1, -0.2, 0, 0.55);
      put("chair_C", 0.1, 0.12, back, 0.3);
      put("book_set", 0.1, -0.2, 0, 0, { y: 0.78 });
      put("lamp_standing", -0.75, 0.3, 0, 0.25);
      break;
    case "dining":
      put("table_long_tablecloth_decorated_A", 0, -0.15, Math.PI / 2, 1.2);
      put("chair", -0.5, -0.15, Math.PI / 2, 0.3);
      put("chair", 0.5, -0.15, -Math.PI / 2, 0.3);
      put("candle_triple", 0.85, -0.85, 0, 0.2);
      put("barrel_small", -0.85, 0.6, 0, 0.35);
      put("banner_patternA_red", 0, -0.97, 0, 0, { y: 0 });
      break;
    case "guest":
      put("bed_single_B", -0.55, -0.6, 0, 0.9);
      put("bed_single_B", 0.55, -0.6, 0, 0.9);
      put("cabinet_small_decorated", 0, -0.82, 0, 0.35);
      put("rug_oval_A", 0, 0.2, 0);
      break;
    case "library":
      put("shelf_B_large_decorated", -0.6, -0.97, 0, 0, { y: 0.9 });
      put("shelf_B_large_decorated", 0, -0.97, 0, 0, { y: 0.9 });
      put("shelf_B_large_decorated", 0.6, -0.97, 0, 0, { y: 0.9 });
      put("shelf_B_large_decorated", -0.6, -0.97, 0, 0, { y: 1.8 });
      put("shelf_B_large_decorated", 0.6, -0.97, 0, 0, { y: 1.8 });
      put("armchair", -0.45, 0.15, Math.PI / 4, 0.55);
      put("table_low", 0.15, 0.15, 0, 0.5);
      put("rug_rectangle_B", 0, 0.1, 0);
      break;
    case "armoury":
      put("sword_shield", -0.6, -0.97, 0, 0, { y: 1.3 });
      put("sword_shield_gold", 0.6, -0.97, 0, 0, { y: 1.3 });
      put("chest", 0, -0.75, 0, 0.55);
      put("barrel_small", -0.8, 0.5, 0, 0.35);
      put("box_large", 0.75, 0.55, 0.3, 0.55);
      put("banner_shield_red", 0, -0.97, 0, 0, { y: 0 });
      break;
    case "chapel":
      put("rug_rectangle_stripes_B", 0, 0, Math.PI / 2);
      put("candle_triple", -0.5, -0.8, 0, 0.2);
      put("candle_triple", 0.5, -0.8, 0, 0.2);
      put("pillar_decorated", -0.8, -0.8, 0, 0.5);
      put("pillar_decorated", 0.8, -0.8, 0, 0.5);
      put("banner_patternC_yellow", 0, -0.97, 0, 0, { y: 0 });
      break;
    case "gallery":
      put("pictureframe_large_A", -0.5, -0.96, 0, 0, { y: 1.9 });
      put("pictureframe_large_B", 0.5, -0.96, 0, 0, { y: 1.9 });
      put("pictureframe_standing_A", -0.7, 0.3, Math.PI / 2, 0.3);
      put("pictureframe_standing_B", 0.7, 0.3, -Math.PI / 2, 0.3);
      put("couch", 0, 0, 0, 1.0);
      put("rug_rectangle_A", 0, 0.1, 0);
      break;
    case "great-hall":
      put("table_long_decorated_A", 0, -0.25, Math.PI / 2, 1.3);
      put("chair", -0.55, -0.25, Math.PI / 2, 0.3);
      put("chair", 0.55, -0.25, -Math.PI / 2, 0.3);
      put("chest_gold", 0, -0.82, 0, 0.55);
      put("pillar_decorated", -0.8, 0.6, 0, 0.5);
      put("pillar_decorated", 0.8, 0.6, 0, 0.5);
      put("banner_triple_blue", 0, -0.97, 0, 0, { y: 0 });
      put("coin_stack_large", 0.35, -0.82, 0, 0);
      break;
  }
}

const built = new Map<HouseTypeId, InteriorLayout>();

/** The inside of a house type (built once and shared). */
export function interiorLayout(type: HouseTypeId): InteriorLayout {
  const cached = built.get(type);
  if (cached) return cached;
  const house = HOUSES[type];
  const n = house.rooms;
  const size = roomSize(house.tier);
  const { cols } = gridFor(n);
  const pitch = size + WALL;
  // Snake order: row 0 left to right, row 1 right to left, … so each room opens into the next.
  const cell = (i: number) => {
    const row = Math.floor(i / cols);
    const k = i % cols;
    return { col: row % 2 === 0 ? k : cols - 1 - k, row };
  };
  // The entry room is in the front row, as near the middle as the grid allows; the front door is at x = 0.
  const entryCol = cell(0).col;
  const ox = -(entryCol * pitch + size / 2);
  const rooms: InteriorRoom[] = [];
  for (let i = 0; i < n; i++) {
    const { col, row } = cell(i);
    const kind = n === 1 ? "cabin" : ROOM_ORDER[i]!;
    const x0 = ox + col * pitch;
    const z1 = -row * pitch;
    rooms.push({ index: i, kind, name: ROOM_NAMES[kind], x0, z0: z1 - size, x1: x0 + size, z1 });
  }
  const at = new Map(rooms.map((r) => [`${cell(r.index).col},${cell(r.index).row}`, r]));
  const doorways: Doorway[] = [];
  const half = DOOR_WIDTH / 2;
  const link = (a: InteriorRoom, b: InteriorRoom) => {
    const ca = cell(a.index);
    const cb = cell(b.index);
    if (ca.row === cb.row) {
      // Side by side: a door in the wall between, halfway along it.
      const left = ca.col < cb.col ? a : b;
      const zm = (a.z0 + a.z1) / 2;
      doorways.push({ x0: left.x1 - 0.05, x1: left.x1 + WALL + 0.05, z0: zm - half, z1: zm + half, along: "z", a: a.index, b: b.index });
    } else {
      // One behind the other: a door in the wall between, halfway across it.
      const front = ca.row < cb.row ? a : b;
      const xm = (a.x0 + a.x1) / 2;
      doorways.push({ x0: xm - half, x1: xm + half, z0: front.z0 - WALL - 0.05, z1: front.z0 + 0.05, along: "x", a: a.index, b: b.index });
    }
  };
  for (let i = 1; i < n; i++) link(rooms[i - 1]!, rooms[i]!);
  // A second way round: each room also opens to the one straight behind it (when that isn't the next in line).
  for (const r of rooms) {
    const c = cell(r.index);
    const behind = at.get(`${c.col},${c.row + 1}`);
    if (behind && behind.index !== r.index + 1 && behind.index !== r.index - 1) link(r, behind);
  }
  // The front door, in the entry room's front wall.
  const entry = rooms[0]!;
  doorways.push({ x0: -half, x1: half, z0: entry.z1 - 0.05, z1: entry.z1 + WALL, along: "x", a: -1, b: 0 });

  // Walls: every room's four sides, minus the doorways in them (shared walls are drawn once).
  const walls: WallSegment[] = [];
  const seen = new Set<string>();
  const addWall = (x0: number, z0: number, x1: number, z1: number) => {
    const key = [x0, z0, x1, z1].map((v) => v.toFixed(2)).join(",");
    if (seen.has(key)) return;
    seen.add(key);
    // Cut the doorways out of it.
    const horizontal = Math.abs(z0 - z1) < 1e-6;
    let pieces: Array<[number, number]> = [[horizontal ? Math.min(x0, x1) : Math.min(z0, z1), horizontal ? Math.max(x0, x1) : Math.max(z0, z1)]];
    for (const d of doorways) {
      if (horizontal && d.along === "x" && z0 >= d.z0 - 0.3 && z0 <= d.z1 + 0.3) pieces = cut(pieces, d.x0, d.x1);
      if (!horizontal && d.along === "z" && x0 >= d.x0 - 0.3 && x0 <= d.x1 + 0.3) pieces = cut(pieces, d.z0, d.z1);
    }
    for (const [a, b] of pieces) {
      if (b - a < 0.05) continue;
      walls.push(horizontal ? { x0: a, z0, x1: b, z1: z0 } : { x0, z0: a, x1: x0, z1: b });
    }
  };
  const hw = WALL / 2;
  for (const r of rooms) {
    // Wall centre lines sit half a wall out from the floor's edge.
    addWall(r.x0 - hw, r.z0 - hw, r.x1 + hw, r.z0 - hw); // back
    addWall(r.x0 - hw, r.z1 + hw, r.x1 + hw, r.z1 + hw); // front
    addWall(r.x0 - hw, r.z0 - hw, r.x0 - hw, r.z1 + hw); // left
    addWall(r.x1 + hw, r.z0 - hw, r.x1 + hw, r.z1 + hw); // right
  }

  const furniture: Furnishing[] = [];
  const blockers: InteriorLayout["blockers"] = [];
  for (const r of rooms) furnish(r.kind, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, size, furniture, blockers);
  // Torches by the front door, and in every room's back wall.
  for (const r of rooms) furniture.push({ model: "torch_mounted", x: (r.x0 + r.x1) / 2 + size * 0.3, z: r.z0 + 0.12, rotY: 0, y: 1.6 });
  // Keep every doorway clear (furniture never blocks a way through).
  const clearOfDoors = (b: { x: number; z: number; r: number }) =>
    doorways.every((d) => {
      const cx = Math.max(d.x0, Math.min(b.x, d.x1));
      const cz = Math.max(d.z0, Math.min(b.z, d.z1));
      return Math.hypot(b.x - cx, b.z - cz) > b.r + 1.4;
    });
  const solid = blockers.filter(clearOfDoors);
  const kept = furniture.filter((f) => f.y !== undefined || f.model.startsWith("rug") || clearOfDoors({ x: f.x, z: f.z, r: 0.3 }));

  const xs = rooms.flatMap((r) => [r.x0, r.x1]);
  const zs = rooms.flatMap((r) => [r.z0, r.z1]);
  const layout: InteriorLayout = {
    type,
    rooms,
    doorways,
    walls,
    furniture: kept,
    starter: furniture,
    blockers: solid,
    entry: { x: 0, z: entry.z1 - 1.6, rotY: Math.PI },
    door: { x: 0, z: entry.z1 },
    bounds: { x0: Math.min(...xs) - WALL, z0: Math.min(...zs) - WALL, x1: Math.max(...xs) + WALL, z1: Math.max(...zs) + WALL },
    wallHeight: 3.6,
  };
  built.set(type, layout);
  return layout;
}

function cut(pieces: Array<[number, number]>, a: number, b: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [p, q] of pieces) {
    if (b <= p || a >= q) out.push([p, q]);
    else {
      if (a > p) out.push([p, a]);
      if (b < q) out.push([b, q]);
    }
  }
  return out;
}

/** Can a Legend of `radius` stand at local (x, z) inside this house? On a room's floor or in a doorway, clear of furniture. */
export function interiorWalkable(layout: InteriorLayout, x: number, z: number, radius = 0.35): boolean {
  const inRoom = layout.rooms.some((r) => x >= r.x0 + radius && x <= r.x1 - radius && z >= r.z0 + radius && z <= r.z1 - radius);
  // Doorways between rooms (not the front door: that's for leaving through the door, not walking out of the house).
  const inDoor =
    !inRoom &&
    layout.doorways.some((d) => d.a >= 0 && (d.along === "x" ? x >= d.x0 + radius && x <= d.x1 - radius && z >= d.z0 - radius && z <= d.z1 + radius : z >= d.z0 + radius && z <= d.z1 - radius && x >= d.x0 - radius && x <= d.x1 + radius));
  if (!inRoom && !inDoor) return false;
  return layout.blockers.every((b) => Math.hypot(x - b.x, z - b.z) >= b.r + radius);
}

/** The room a local point is in (-1 if none). */
export function roomAt(layout: InteriorLayout, x: number, z: number): number {
  return layout.rooms.find((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1)?.index ?? -1;
}

/** A clear spot in a room (its middle, or near it), local coordinates. */
export function roomSpot(layout: InteriorLayout, index: number): { x: number; z: number } | null {
  const r = layout.rooms[index];
  if (!r) return null;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  for (const [dx, dz] of [[0, 0.3], [0, 0], [0.4, 0.3], [-0.4, 0.3], [0, 0.6], [0.6, 0.6], [-0.6, 0.6]] as const) {
    const x = cx + dx * (r.x1 - r.x0) * 0.5;
    const z = cz + dz * (r.z1 - r.z0) * 0.5;
    if (interiorWalkable(layout, x, z, 0.45)) return { x, z };
  }
  return null;
}

/* ---------- Where insides are ---------- */

/** Insides start this far out (metres): far beyond any zone. */
export const INTERIOR_BASE = 6000;
const INTERIOR_PITCH = 160;

/** Where a plot's inside is, in the zone's coordinates (its local (0, 0) is here). */
export function interiorOrigin(plot: Pick<Plot, "index">): { x: number; z: number } {
  return { x: INTERIOR_BASE + plot.index * INTERIOR_PITCH, z: INTERIOR_BASE };
}

/** The plot index whose inside contains (x, z), or -1 (out in the zone). */
export function interiorIndexAt(x: number, z: number): number {
  if (x < INTERIOR_BASE - INTERIOR_PITCH / 2 || Math.abs(z - INTERIOR_BASE) > INTERIOR_PITCH / 2) return -1;
  return Math.round((x - INTERIOR_BASE) / INTERIOR_PITCH);
}

/** True when (x, z) is inside some house rather than out in the zone. */
export const isIndoors = (x: number, z: number) => x > INTERIOR_BASE - INTERIOR_PITCH;
