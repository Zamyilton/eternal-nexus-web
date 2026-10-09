// Interior decorating, the rules: what a house's decor is (placed items,
// house storage, room purposes, doors, the house chest, who may decorate),
// where an item may go (the grid, wall snapping, overlaps, keeping doorways
// and a way through clear), where a Legend can walk among the furniture,
// comfort, what furnishes a room and what that gives, and where a Legend sits
// or lies on an item. Pure functions, the same on the server (which decides)
// and in the client (the ghost preview, walking, the 2D view).
//
// Positions are in the house's local frame (housing/interiors.ts): the front
// door at (0, 0), rooms going back towards -z. Items turn in quarter turns
// (`r` 0–3, rotY = r × 90°; front is +z at r 0). Numbers: decorCatalogue.ts.

import {
  DECOR,
  DECOR_RULES,
  ROOM_PURPOSES,
  ROOM_PURPOSE_IDS,
  isDecorId,
  isRoomPurpose,
  meetsNeed,
  useOf,
  hasUse,
  type DecorDef,
  type RoomPurpose,
} from "./decorCatalogue";
import { interiorLayout, roomAt, type Doorway, type InteriorLayout, type InteriorRoom, type RoomKind } from "./interiors";
import type { HouseTypeId } from "./catalogue";
import { GEAR, MAX_UPGRADE, isRarity, type GearInstance } from "../growth/gear";
import { gameClock } from "../world/sky";

export type Turn = 0 | 1 | 2 | 3;

/** An item standing in the house. */
export interface PlacedDecor {
  /** "d12": unique in this house. */
  id: string;
  /** Catalogue id (DECOR). */
  kind: string;
  x: number;
  z: number;
  r: Turn;
  /** Lights lit, curtains open. */
  on?: boolean;
  /** Came with the house (sells for nothing; can be discarded). */
  starter?: true;
  /** A gift from another Legend (can't be sold back). */
  gifted?: true;
}

/** An item in house storage. */
export interface StoredDecor {
  id: string;
  kind: string;
  starter?: true;
  gifted?: true;
}

/** What the house chest holds (owner only): bag stackables and gear. */
export interface ChestContents {
  items: Record<string, number>;
  gear: GearInstance[];
}

export interface HouseDecor {
  /** The house type it was arranged for (an upgrade rearranges it). */
  layout: HouseTypeId;
  /** Next item number. */
  seq: number;
  items: PlacedDecor[];
  stored: StoredDecor[];
  /** Each room's purpose ("" none), by room index. */
  purposes: Array<RoomPurpose | "">;
  /** Interior doorways that are shut (indices into the layout's doorways). */
  doors: number[];
  chest: ChestContents;
  /** Legends the owner lets decorate. */
  editors: Array<{ uid: string; name: string }>;
  /** Plants watered: item id → game day. */
  watered: Record<string, number>;
}

/** A decor gift waiting for its Legend (moved into storage when their house is next loaded). */
export interface DecorGift {
  kind: string;
  from: string;
  at: number;
}

/** Where a Legend last rested (sleeping in a bed sets it; canon "checkpoints are set when a Legend rests"). */
export interface RestPoint {
  /** The house's owner (a Legend may sleep in a friend's bed: it still counts as resting, but only their own house brings them back). */
  owner: string;
  itemId: string;
  at: number;
}

/** Bonuses from home, saved on the Legend. */
export interface HomeBuffs {
  /** Well rested: `pct` more XP until `until` (ms); `day` the game day it was last granted. */
  rested?: { pct: number; until: number; day: number };
  /** Well fed: mana returns faster until `until`; `day` the game day it was last granted. */
  fed?: { until: number; day: number };
}

/* ---------- Geometry ---------- */

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

const COS = [1, 0, -1, 0] as const;
const SIN = [0, 1, 0, -1] as const;
const EPS = 1e-6;

export const turnRotY = (r: Turn) => (r * Math.PI) / 2;
export const isTurn = (v: unknown): v is Turn => v === 0 || v === 1 || v === 2 || v === 3;
/** The quarter turn nearest an angle. */
export const turnOf = (rotY: number): Turn => ((((Math.round(rotY / (Math.PI / 2)) % 4) + 4) % 4) as Turn);

/** A point in an item's own frame (front +z), in the house's frame. */
export function toHouse(item: Pick<PlacedDecor, "x" | "z" | "r">, lx: number, lz: number): { x: number; z: number } {
  const c = COS[item.r];
  const s = SIN[item.r];
  return { x: item.x + lx * c + lz * s, z: item.z - lx * s + lz * c };
}

/** The floor area an item covers. */
export function footprint(def: DecorDef, at: Pick<PlacedDecor, "x" | "z" | "r">): Rect {
  const c = toHouse(at, def.ox, def.oz);
  const odd = at.r % 2 === 1;
  const hw = (odd ? def.d : def.w) / 2;
  const hd = (odd ? def.w : def.d) / 2;
  return { x0: c.x - hw, z0: c.z - hd, x1: c.x + hw, z1: c.z + hd };
}

export const overlaps = (a: Rect, b: Rect, margin = 0) => a.x0 < b.x1 + margin - EPS && b.x0 < a.x1 + margin - EPS && a.z0 < b.z1 + margin - EPS && b.z0 < a.z1 + margin - EPS;
const contains = (outer: Rect, inner: Rect, slack = 0.02) => inner.x0 >= outer.x0 - slack && inner.x1 <= outer.x1 + slack && inner.z0 >= outer.z0 - slack && inner.z1 <= outer.z1 + slack;
const grow = (r: Rect, by: number): Rect => ({ x0: r.x0 - by, z0: r.z0 - by, x1: r.x1 + by, z1: r.z1 + by });

/** Distance from a point to a rectangle (0 inside). */
export function distToRect(r: Rect, x: number, z: number): number {
  const dx = Math.max(r.x0 - x, 0, x - r.x1);
  const dz = Math.max(r.z0 - z, 0, z - r.z1);
  return Math.hypot(dx, dz);
}

export const rectCentre = (r: Rect) => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 });
const roomRect = (room: InteriorRoom): Rect => ({ x0: room.x0, z0: room.z0, x1: room.x1, z1: room.z1 });

/** The room an item stands in (by the middle of its footprint), or -1. */
export function itemRoom(layout: InteriorLayout, item: PlacedDecor): number {
  const def = DECOR[item.kind];
  if (!def) return -1;
  const c = rectCentre(footprint(def, item));
  return roomAt(layout, c.x, c.z);
}

const snap = (v: number) => Math.round(v / DECOR_RULES.grid) * DECOR_RULES.grid;

/** The wall of a room a wall item at turn `r` hangs on (r 0: the back wall, facing +z). */
function wallFace(room: InteriorRoom, r: Turn): { along: "x" | "z"; at: number; lo: number; hi: number } {
  if (r === 0) return { along: "x", at: room.z0, lo: room.x0, hi: room.x1 };
  if (r === 1) return { along: "z", at: room.x0, lo: room.z0, hi: room.z1 };
  if (r === 2) return { along: "x", at: room.z1, lo: room.x0, hi: room.x1 };
  return { along: "z", at: room.x1, lo: room.z0, hi: room.z1 };
}

/** The room nearest a point (the one it's in, or the closest). */
function nearestRoom(layout: InteriorLayout, x: number, z: number): InteriorRoom {
  let best = layout.rooms[0]!;
  let bestD = Infinity;
  for (const room of layout.rooms) {
    const d = distToRect(roomRect(room), x, z);
    if (d < bestD) {
      best = room;
      bestD = d;
    }
  }
  return best;
}

/**
 * Where an item goes for a pointer at (x, z): on the grid (floor, rug and
 * small items, turned `r`), or for wall items on the nearest wall of the
 * room under the pointer, facing in (`keepWall`: stay on the wall `r` says).
 */
export function snapPlacement(layout: InteriorLayout, def: DecorDef, x: number, z: number, r: Turn, keepWall = false): { x: number; z: number; r: Turn } {
  if (def.place !== "wall") return { x: snap(x), z: snap(z), r };
  const room = nearestRoom(layout, x, z);
  let turn = r;
  if (!keepWall) {
    const ds: Array<[Turn, number]> = [
      [0, Math.abs(z - room.z0)],
      [1, Math.abs(x - room.x0)],
      [2, Math.abs(z - room.z1)],
      [3, Math.abs(x - room.x1)],
    ];
    turn = ds.sort((a, b) => a[1] - b[1])[0]![0];
  }
  const face = wallFace(room, turn);
  const half = def.w / 2;
  const along = face.along === "x" ? x : z;
  // Keep the whole item on this wall.
  const pos = Math.min(face.hi - half, Math.max(face.lo + half, snap(along)));
  // An item's origin sits on the wall; its footprint's middle is offset along the wall by ox (mirrored as it turns).
  const shift = turn === 0 ? -def.ox : turn === 2 ? def.ox : turn === 1 ? def.ox : -def.ox;
  return face.along === "x" ? { x: pos + shift, z: face.at, r: turn } : { x: face.at, z: pos + shift, r: turn };
}

/* ---------- Walking among the furniture ---------- */

/** What stands in the way inside a house: solid items and shut doors. */
export interface DecorSolids {
  rects: Rect[];
  /** Shut doorways (Legends can't walk through). */
  shut: Doorway[];
  /** Rects per room, for quick checks. */
  byRoom: Map<number, Rect[]>;
}

/** Solid items and shut doors (built once per change; the walking check uses it many times a second). */
export function decorSolids(layout: InteriorLayout, decor: Pick<HouseDecor, "items" | "doors">): DecorSolids {
  const rects: Rect[] = [];
  const byRoom = new Map<number, Rect[]>();
  for (const item of decor.items) {
    const def = DECOR[item.kind];
    if (!def?.solid) continue;
    const rect = footprint(def, item);
    rects.push(rect);
    const room = itemRoom(layout, item);
    const list = byRoom.get(room) ?? [];
    list.push(rect);
    byRoom.set(room, list);
  }
  const shut = decor.doors.map((i) => layout.doorways[i]).filter((d): d is Doorway => !!d && d.a >= 0);
  return { rects, shut, byRoom };
}

/** Can a Legend of `radius` stand at local (x, z)? On a floor or in an open doorway, clear of solid furniture. */
export function decorWalkable(layout: InteriorLayout, solids: DecorSolids, x: number, z: number, radius = 0.35): boolean {
  const inRoom = layout.rooms.some((r) => x >= r.x0 + radius && x <= r.x1 - radius && z >= r.z0 + radius && z <= r.z1 - radius);
  const inDoor =
    !inRoom &&
    layout.doorways.some((d) => d.a >= 0 && (d.along === "x" ? x >= d.x0 + radius && x <= d.x1 - radius && z >= d.z0 - radius && z <= d.z1 + radius : z >= d.z0 + radius && z <= d.z1 - radius && x >= d.x0 - radius && x <= d.x1 + radius));
  if (!inRoom && !inDoor) return false;
  for (const d of solids.shut) if (distToRect(d, x, z) < radius) return false;
  for (const r of solids.rects) if (distToRect(r, x, z) < radius) return false;
  return true;
}

/* ---------- Where an item may go ---------- */

/** Doorways and the space in front of them on both sides stay clear (metres into each room). */
const DOOR_CLEAR = 0.9;
/** A Legend's width for "is there still a way through". */
const PASS_RADIUS = 0.45;

/** The area kept clear around a doorway. */
export function doorClearance(d: Doorway): Rect {
  return d.along === "x" ? { x0: d.x0 - 0.15, x1: d.x1 + 0.15, z0: d.z0 - DOOR_CLEAR, z1: d.z1 + DOOR_CLEAR } : { x0: d.x0 - DOOR_CLEAR, x1: d.x1 + DOOR_CLEAR, z0: d.z0 - 0.15, z1: d.z1 + 0.15 };
}

/** Where small items on a surface stand: the item under `rect` with a surface that holds all of it (null: the floor). */
export function surfaceUnder(items: readonly PlacedDecor[], rect: Rect, skip?: (id: string) => boolean): PlacedDecor | null {
  for (const other of items) {
    if (skip?.(other.id)) continue;
    const def = DECOR[other.kind];
    if (!def || !useOf(def, "surface")) continue;
    if (contains(footprint(def, other), rect, 0.05)) return other;
  }
  return null;
}

/** How high an item stands: on a wall, on a surface, or on the floor. */
export function itemY(items: readonly PlacedDecor[], item: PlacedDecor): number {
  const def = DECOR[item.kind];
  if (!def) return 0;
  if (def.place === "wall") return def.mount ?? 0;
  if (def.place !== "top") return 0;
  const under = surfaceUnder(items, footprint(def, item), (id) => id === item.id);
  return under ? (useOf(DECOR[under.kind]!, "surface")?.height ?? 0) : 0;
}

/** Items carried along when `id` moves (small things standing on it). */
export function carriedBy(items: readonly PlacedDecor[], id: string): PlacedDecor[] {
  const base = items.find((i) => i.id === id);
  const def = base && DECOR[base.kind];
  if (!base || !def || !useOf(def, "surface")) return [];
  const rect = footprint(def, base);
  return items.filter((i) => {
    if (i.id === id) return false;
    const d = DECOR[i.kind];
    return d?.place === "top" && contains(rect, footprint(d, i), 0.05);
  });
}

export interface PlacementOptions {
  /** Items not to check against (the one being moved, and what it carries). */
  ignore?: ReadonlySet<string>;
  /** Legends standing in the house (local coordinates): solid items can't go on top of them. */
  bodies?: ReadonlyArray<{ x: number; z: number }>;
  /** Skip the per-room limit (houses being furnished at first). */
  noLimit?: boolean;
}

/**
 * Why an item can't go there (null: it can). The server checks every
 * placement with this; the client's ghost shows the same answer.
 */
export function placementError(layout: InteriorLayout, decor: Pick<HouseDecor, "items">, kind: string, at: { x: number; z: number; r: Turn }, opts: PlacementOptions = {}): string | null {
  const def = DECOR[kind];
  if (!def) return "There's no such item.";
  if (![at.x, at.z].every(Number.isFinite) || !isTurn(at.r)) return "Bad position.";
  const rect = footprint(def, at);
  const others = decor.items.filter((i) => !opts.ignore?.has(i.id));
  const centre = rectCentre(rect);
  const roomIndex = roomAt(layout, centre.x, centre.z);
  const room = layout.rooms[roomIndex];
  if (!room) return "Put it inside a room.";
  if (!contains(roomRect(room), rect)) return "It doesn't fit there: keep it inside the room.";
  if (def.place === "wall") {
    const face = wallFace(room, at.r);
    const onWall = face.along === "x" ? Math.abs(at.z - face.at) < 0.02 : Math.abs(at.x - face.at) < 0.02;
    if (!onWall) return "Hang it on a wall.";
  }
  if (!opts.noLimit && others.filter((i) => itemRoom(layout, i) === roomIndex).length >= DECOR_RULES.maxPerRoom)
    return `This room is full (${DECOR_RULES.maxPerRoom} items). Store something first.`;

  // Doorways stay clear (rugs can lie in front of them).
  if (def.place !== "rug") {
    for (const d of layout.doorways) {
      const keep = def.place === "wall" && !def.solid ? grow(d, 0.1) : doorClearance(d);
      if (overlaps(rect, keep)) return d.a < 0 ? "Keep the front door clear." : "Keep the doorway clear.";
    }
    if (def.place !== "wall" || def.solid) {
      const e = layout.entry;
      if (distToRect(rect, e.x, e.z) < 1) return "Keep the way in from the front door clear.";
    }
  }

  // Overlaps.
  const verticalClash = (a: DecorDef, b: DecorDef) => {
    const a0 = a.place === "wall" ? (a.mount ?? 0) : 0;
    const b0 = b.place === "wall" ? (b.mount ?? 0) : 0;
    return a0 < b0 + b.h - EPS && b0 < a0 + a.h - EPS;
  };
  let support: PlacedDecor | null = null;
  if (def.place === "top") {
    support = surfaceUnder(others, rect);
    if (!support) {
      for (const o of others) {
        const od = DECOR[o.kind];
        if (od?.solid && overlaps(rect, footprint(od, o))) return "It needs a clear table, shelf top or patch of floor.";
      }
    }
  }
  for (const o of others) {
    const od = DECOR[o.kind];
    if (!od) continue;
    const orect = footprint(od, o);
    if (!overlaps(rect, orect)) continue;
    if (def.place === "rug" && od.place === "rug") return "Rugs can't overlap.";
    if (def.solid && od.solid) {
      // Two wall-backed solids (fireplaces) or a fireplace and a floor item.
      return "Something is already there.";
    }
    if (def.place === "wall" && od.place === "wall" && o.r === at.r && verticalClash(def, od)) return "Something already hangs there.";
    if (def.place === "wall" && !def.solid && od.solid && od.place === "wall" && o.r === at.r && verticalClash(def, od)) return "Something already hangs there.";
    if (def.place === "top" && od.place === "top") {
      const theirs = surfaceUnder(others, orect, (id) => id === o.id);
      if ((theirs?.id ?? "") === (support?.id ?? "")) return "Something is already there.";
    }
    if (def.solid && od.place === "top") {
      // A solid item can't go over small things on the floor (they'd be inside it).
      const theirs = surfaceUnder(others, orect, (id) => id === o.id);
      if (!theirs) return "Move the small things off the floor there first.";
    }
  }

  if (def.solid) {
    for (const b of opts.bodies ?? []) if (distToRect(rect, b.x, b.z) < 0.35) return "Someone is standing there.";
    const solids = decorSolids(layout, { items: [...others, { id: "~new", kind, x: at.x, z: at.z, r: at.r }], doors: [] });
    if (!keepsWayThrough(layout, solids, roomIndex)) return "That would block the way through.";
  }
  return null;
}

/**
 * After a change in room `roomIndex`: can a Legend still get from each of
 * its doorways to every other (and, in the first room, from the front door)?
 * Furniture never cuts a house in two.
 */
export function keepsWayThrough(layout: InteriorLayout, solids: DecorSolids, roomIndex: number): boolean {
  const room = layout.rooms[roomIndex];
  if (!room) return true;
  const inset = PASS_RADIUS + 0.05;
  // Points just inside the room in front of each doorway.
  const goals: Array<{ x: number; z: number }> = [];
  for (const d of layout.doorways) {
    if (d.a !== roomIndex && d.b !== roomIndex) continue;
    const mx = (d.x0 + d.x1) / 2;
    const mz = (d.z0 + d.z1) / 2;
    if (d.along === "x") goals.push({ x: mx, z: Math.abs(mz - room.z0) < Math.abs(mz - room.z1) ? room.z0 + inset : room.z1 - inset });
    else goals.push({ x: Math.abs(mx - room.x0) < Math.abs(mx - room.x1) ? room.x0 + inset : room.x1 - inset, z: mz });
  }
  if (roomIndex === 0) goals.push({ x: layout.entry.x, z: layout.entry.z });
  if (goals.length < 2) return true;
  const rects = solids.byRoom.get(roomIndex) ?? solids.rects.filter((r) => overlaps(r, roomRect(room)));
  const step = 0.25;
  const nx = Math.floor((room.x1 - room.x0) / step);
  const nz = Math.floor((room.z1 - room.z0) / step);
  const free = (i: number, j: number) => {
    const x = room.x0 + (i + 0.5) * step;
    const z = room.z0 + (j + 0.5) * step;
    if (x < room.x0 + PASS_RADIUS || x > room.x1 - PASS_RADIUS || z < room.z0 + PASS_RADIUS || z > room.z1 - PASS_RADIUS) return false;
    for (const r of rects) if (distToRect(r, x, z) < PASS_RADIUS) return false;
    return true;
  };
  const cellOf = (p: { x: number; z: number }) => ({ i: Math.min(nx - 1, Math.max(0, Math.floor((p.x - room.x0) / step))), j: Math.min(nz - 1, Math.max(0, Math.floor((p.z - room.z0) / step))) });
  // The nearest free cell to a goal (within half a metre).
  const start = (p: { x: number; z: number }) => {
    const c = cellOf(p);
    for (let ring = 0; ring <= 2; ring++)
      for (let di = -ring; di <= ring; di++)
        for (let dj = -ring; dj <= ring; dj++) {
          const i = c.i + di;
          const j = c.j + dj;
          if (i >= 0 && j >= 0 && i < nx && j < nz && free(i, j)) return i + j * nx;
        }
    return -1;
  };
  const cells = goals.map(start);
  if (cells.some((c) => c < 0)) return false;
  const seen = new Uint8Array(nx * nz);
  const queue = [cells[0]!];
  seen[cells[0]!] = 1;
  while (queue.length) {
    const c = queue.pop()!;
    const i = c % nx;
    const j = (c - i) / nx;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const a = i + di;
      const b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
      const k = a + b * nx;
      if (seen[k] || !free(a, b)) continue;
      seen[k] = 1;
      queue.push(k);
    }
  }
  return cells.every((c) => seen[c] === 1);
}

/* ---------- Using items ---------- */

/** Where a Legend sits, lies or stands on an item (house frame), facing `rotY`, `y` up. */
export interface Pose {
  x: number;
  z: number;
  y: number;
  rotY: number;
}

export type PoseKind = "sit" | "lie" | "sleep" | "floor";

/** Seat keys: "<item id>:<spot>". */
export const seatKey = (itemId: string, spot: number) => `${itemId}:${spot}`;

/** The places on an item to sit or lie (how many Legends it holds). */
export function spotsOf(def: DecorDef): number {
  return useOf(def, "sit")?.seats.length ?? useOf(def, "bed")?.spots.length ?? 0;
}

/** Sitting on a seat (chairs, sofas, benches) or on a bed's edge; lying on a bed. */
export function poseAt(item: PlacedDecor, spot: number, kind: PoseKind): Pose | null {
  const def = DECOR[item.kind];
  if (!def) return null;
  const rotY = turnRotY(item.r);
  const sit = useOf(def, "sit");
  if (sit) {
    const s = sit.seats[spot];
    if (!s || kind !== "sit") return null;
    return { ...toHouse(item, s.x, s.z), y: sit.height, rotY };
  }
  const bed = useOf(def, "bed");
  if (bed) {
    const s = bed.spots[spot];
    if (!s) return null;
    if (kind === "sit") {
      // On the edge at the foot, facing out.
      const foot = def.oz + def.d / 2 - 0.32;
      return { ...toHouse(item, s.x, foot), y: bed.height, rotY };
    }
    // Lying along the bed, head to the headboard (the Legend faces the foot; the client lays them back).
    return { ...toHouse(item, s.x, s.z + 0.15), y: bed.height, rotY };
  }
  return null;
}

/** A clear spot to stand by an item (in front first, then the sides and back), or null. */
export function standSpot(layout: InteriorLayout, solids: DecorSolids, item: PlacedDecor, radius = 0.4): { x: number; z: number; rotY: number } | null {
  const def = DECOR[item.kind];
  if (!def) return null;
  const rotY = turnRotY(item.r);
  const front = def.oz + def.d / 2 + radius + 0.2;
  const back = def.oz - def.d / 2 - radius - 0.2;
  const side = def.w / 2 + radius + 0.2;
  const tries: Array<[number, number, number]> = [
    [0, front, rotY],
    [-0.4, front, rotY],
    [0.4, front, rotY],
    [-side, def.oz, rotY - Math.PI / 2],
    [side, def.oz, rotY + Math.PI / 2],
    [0, front + 0.5, rotY],
    [0, back, rotY + Math.PI],
  ];
  for (const [lx, lz, ry] of tries) {
    const p = toHouse(item, lx, lz);
    if (decorWalkable(layout, solids, p.x, p.z, radius)) return { ...p, rotY: ry };
  }
  return null;
}

/** Close enough to use an item? (from its edge; wall items from the floor below them) */
export function inReach(def: DecorDef, item: PlacedDecor, x: number, z: number, extra = 0): boolean {
  return distToRect(footprint(def, item), x, z) <= DECOR_RULES.reach + extra;
}

/** The nearest spot on a rug to sit on the floor (inside its edge). */
export function floorSeat(def: DecorDef, item: PlacedDecor, x: number, z: number, rotY: number): Pose {
  const r = grow(footprint(def, item), -0.3);
  return { x: Math.min(r.x1, Math.max(r.x0, x)), z: Math.min(r.z1, Math.max(r.z0, z)), y: 0, rotY };
}

/* ---------- Comfort, purposes, benefits ---------- */

/** The game day at a moment (plants, daily bonuses). */
export const gameDayOf = (ms: number) => gameClock(ms).day;

export type HomePerks = Record<RoomPurpose, boolean>;
export const NO_PERKS: HomePerks = { bedroom: false, living: false, kitchen: false, study: false, storage: false, trophy: false, training: false };

export interface RoomStatus {
  index: number;
  purpose: RoomPurpose | "";
  furnished: boolean;
  /** What's still needed ("a bed", "two seats"). */
  missing: string[];
}

/** Each room's purpose and whether it's furnished for it. */
export function roomStatus(layout: InteriorLayout, decor: Pick<HouseDecor, "items" | "purposes">): RoomStatus[] {
  const byRoom = new Map<number, DecorDef[]>();
  for (const item of decor.items) {
    const def = DECOR[item.kind];
    if (!def) continue;
    const room = itemRoom(layout, item);
    const list = byRoom.get(room) ?? [];
    list.push(def);
    byRoom.set(room, list);
  }
  return layout.rooms.map((room) => {
    const purpose = decor.purposes[room.index] ?? "";
    if (!purpose) return { index: room.index, purpose, furnished: false, missing: [] };
    const defs = byRoom.get(room.index) ?? [];
    const missing = ROOM_PURPOSES[purpose].needs
      .filter((n) => defs.filter((d) => meetsNeed(d, n)).length < n.count)
      .map((n) => n.label);
    return { index: room.index, purpose, furnished: missing.length === 0, missing };
  });
}

/** Which purposes have a furnished room (their benefits apply). */
export function perksOf(layout: InteriorLayout, decor: Pick<HouseDecor, "items" | "purposes">): HomePerks {
  const perks = { ...NO_PERKS };
  for (const s of roomStatus(layout, decor)) if (s.purpose && s.furnished) perks[s.purpose] = true;
  return perks;
}

/**
 * The house's comfort score: every item's comfort, further copies of the
 * same item adding less each (DECOR_RULES.copyFalloff), watered plants
 * counting double today, and a furnished living room on top.
 */
export function comfortOf(layout: InteriorLayout, decor: Pick<HouseDecor, "items" | "purposes" | "watered">, now: number): number {
  const day = gameDayOf(now);
  const byKind = new Map<string, number[]>();
  for (const item of decor.items) {
    const def = DECOR[item.kind];
    if (!def) continue;
    const watered = hasUse(def, "water") && decor.watered[item.id] === day;
    const list = byKind.get(item.kind) ?? [];
    list.push(def.comfort * (watered ? DECOR_RULES.wateredComfort : 1));
    byKind.set(item.kind, list);
  }
  let total = 0;
  for (const list of byKind.values()) list.sort((a, b) => b - a).forEach((c, k) => (total += c * Math.pow(DECOR_RULES.copyFalloff, k)));
  if (perksOf(layout, decor).living) total *= DECOR_RULES.livingComfort;
  return Math.round(total);
}

/** The well-rested bonus a night here gives: extra XP share. */
export function restedBonus(comfort: number, perks: HomePerks): number {
  const base = Math.min(DECOR_RULES.restedMax, DECOR_RULES.restedBase + comfort * DECOR_RULES.restedPerComfort);
  return Math.round(base * (perks.bedroom ? DECOR_RULES.bedroomRested : 1) * 1000) / 1000;
}

/** How many stacks and pieces of gear the house chest holds. */
export function chestSlots(decor: Pick<HouseDecor, "items">, perks: HomePerks): number {
  let slots = DECOR_RULES.baseChestSlots;
  for (const item of decor.items) {
    const def = DECOR[item.kind];
    if (!def) continue;
    slots += (useOf(def, "chest")?.slots ?? 0) + (useOf(def, "storage")?.slots ?? 0);
  }
  return slots + (perks.storage ? DECOR_RULES.storageSlots : 0);
}

/** Slots used: one per kind of stackable, one per piece of gear. */
export const chestUsed = (c: ChestContents) => Object.keys(c.items).length + c.gear.length;

/** Is a lit light in this room (reading at night needs one)? Hearths, lamps, candles, torches. */
export function roomLit(layout: InteriorLayout, decor: Pick<HouseDecor, "items">, room: number): boolean {
  return decor.items.some((i) => i.on && DECOR[i.kind] && hasUse(DECOR[i.kind]!, "light") && itemRoom(layout, i) === room);
}

/* ---------- A new house's furniture ---------- */

/** Starting purposes for a house's rooms (from what each room was built as). */
export const DEFAULT_PURPOSE: Record<RoomKind, RoomPurpose | ""> = {
  cabin: "bedroom",
  hall: "",
  bedroom: "bedroom",
  kitchen: "kitchen",
  living: "living",
  study: "study",
  dining: "kitchen",
  guest: "bedroom",
  library: "study",
  armoury: "trophy",
  chapel: "",
  gallery: "trophy",
  "great-hall": "living",
};

/** The catalogue item drawn with exactly this one model (furniture that came with houses). */
const BY_MODEL = new Map<string, string>();
for (const def of Object.values(DECOR)) {
  if (def.parts?.length === 1 && !BY_MODEL.has(def.parts[0]!.model)) BY_MODEL.set(def.parts[0]!.model, def.id);
}

const emptyChest = (): ChestContents => ({ items: {}, gear: [] });

/**
 * A house's furniture as it comes (interiors.ts furnish), as decor the owner
 * can rearrange, store or discard like any other. Anything that wouldn't
 * pass today's placement rules starts in storage. Ids start at `seq`.
 */
export function seedDecor(type: HouseTypeId, seq = 1): HouseDecor {
  const layout = interiorLayout(type);
  const decor: HouseDecor = {
    layout: type,
    seq,
    items: [],
    stored: [],
    purposes: layout.rooms.map((r) => DEFAULT_PURPOSE[r.kind]),
    doors: [],
    chest: emptyChest(),
    editors: [],
    watered: {},
  };
  // Two bookshelves hung one above the other (the library) are one tall bookcase.
  const furniture = [...layout.starter];
  const used = new Set<number>();
  const wanted: Array<{ kind: string; x: number; z: number; rotY: number }> = [];
  furniture.forEach((f, i) => {
    if (used.has(i)) return;
    if (f.model === "shelf_B_large_decorated") {
      const j = furniture.findIndex((g, k) => k !== i && !used.has(k) && g.model === f.model && Math.abs(g.x - f.x) < 0.05 && Math.abs(g.z - f.z) < 0.05);
      if (j >= 0) {
        used.add(j);
        used.add(i);
        wanted.push({ kind: "bookcase_tall", x: f.x, z: f.z, rotY: f.rotY });
        return;
      }
    }
    const kind = BY_MODEL.get(f.model);
    if (kind) wanted.push({ kind, x: f.x, z: f.z, rotY: f.rotY });
  });
  for (const w of wanted) {
    const def = DECOR[w.kind]!;
    const id = `d${decor.seq++}`;
    const first = def.place === "wall" ? snapPlacement(layout, def, w.x, w.z, 0, true) : { x: w.x, z: w.z, r: turnOf(w.rotY) };
    // Where it was meant to go, or the nearest free spot in the same room (houses' furniture predates today's rules).
    const at = placementError(layout, decor, w.kind, first, { noLimit: true }) ? freeSpotNear(layout, decor, def, first) : first;
    if (at) decor.items.push({ id, kind: w.kind, ...at, starter: true, ...(hasUse(def, "light") || hasUse(def, "curtain") ? { on: true } : {}) });
    else decor.stored.push({ id, kind: w.kind, starter: true });
  }
  return decor;
}

/** The nearest spot in the same room (same wall first, for wall items) where an item may go, or null. */
export function freeSpotNear(layout: InteriorLayout, decor: Pick<HouseDecor, "items">, def: DecorDef, at: { x: number; z: number; r: Turn }): { x: number; z: number; r: Turn } | null {
  const c = rectCentre(footprint(def, at));
  const room = layout.rooms[roomAt(layout, c.x, c.z)];
  if (!room) return null;
  const tries: Array<{ x: number; z: number; r: Turn; d: number }> = [];
  if (def.place === "wall") {
    for (const r of [at.r, ...([0, 1, 2, 3] as Turn[]).filter((t) => t !== at.r)]) {
      const face = wallFace(room, r);
      for (let p = face.lo + def.w / 2; p <= face.hi - def.w / 2 + EPS; p += 0.5) {
        const s = face.along === "x" ? snapPlacement(layout, def, p, face.at, r, true) : snapPlacement(layout, def, face.at, p, r, true);
        tries.push({ ...s, d: (r === at.r ? 0 : 100) + Math.hypot(s.x - at.x, s.z - at.z) });
      }
    }
  } else {
    for (let x = room.x0 + 0.5; x <= room.x1 - 0.5; x += 0.5)
      for (let z = room.z0 + 0.5; z <= room.z1 - 0.5; z += 0.5) for (const r of [at.r, ((at.r + 1) % 4) as Turn]) tries.push({ x: snap(x), z: snap(z), r, d: Math.hypot(x - at.x, z - at.z) + (r === at.r ? 0 : 0.75) });
  }
  tries.sort((a, b) => a.d - b.d);
  for (const t of tries.slice(0, 160)) {
    const spot = { x: t.x, z: t.z, r: t.r };
    if (!placementError(layout, decor, def.id, spot, { noLimit: true })) return spot;
  }
  return null;
}

/**
 * The house became a different one (an upgrade): its own furniture as it
 * comes, with everything bought or gifted moved to storage (furniture that
 * came with the old house stays behind). The chest, decorators and storage carry over.
 */
export function refitDecor(old: HouseDecor, type: HouseTypeId): HouseDecor {
  const fresh = seedDecor(type, old.seq);
  const kept = old.items.filter((i) => !i.starter).map(toStored);
  return { ...fresh, stored: [...old.stored, ...kept, ...fresh.stored], chest: old.chest, editors: old.editors };
}

export const toStored = (i: PlacedDecor): StoredDecor => ({ id: i.id, kind: i.kind, ...(i.starter ? { starter: true as const } : {}), ...(i.gifted ? { gifted: true as const } : {}) });

/** What selling an item back pays (gifted and starter items: nothing). */
export function sellValue(item: Pick<StoredDecor, "kind" | "starter" | "gifted">): number {
  const def = DECOR[item.kind];
  if (!def || item.starter || item.gifted || def.price === null) return 0;
  return Math.floor(def.price * DECOR_RULES.sellBack);
}

/* ---------- Saved shape ---------- */

const ID = /^d\d{1,7}$/;
const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const flags = (o: Record<string, unknown>) => ({ ...(o.starter === true ? { starter: true as const } : {}), ...(o.gifted === true ? { gifted: true as const } : {}) });

function normalizeGear(v: unknown): GearInstance | null {
  const g = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  if (typeof g.id !== "string" || !/^[a-z0-9-]{1,40}$/.test(g.id) || typeof g.base !== "string" || !GEAR[g.base]) return null;
  const plus = typeof g.plus === "number" && Number.isInteger(g.plus) ? Math.min(MAX_UPGRADE, Math.max(0, g.plus)) : 0;
  return { id: g.id, base: g.base, rarity: isRarity(g.rarity) ? g.rarity : "common", plus, ...(g.bound === true ? { bound: true as const } : {}) };
}

/** Tidies saved decor for a house of `type` (null: none saved, or arranged for another house type). */
export function normalizeDecor(v: unknown, type: HouseTypeId): HouseDecor | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Record<string, unknown>;
  if (d.layout !== type) return null;
  const layout = interiorLayout(type);
  const seen = new Set<string>();
  let maxSeq = 0;
  const idOk = (id: unknown): id is string => {
    if (typeof id !== "string" || !ID.test(id) || seen.has(id)) return false;
    seen.add(id);
    maxSeq = Math.max(maxSeq, Number(id.slice(1)));
    return true;
  };
  const items: PlacedDecor[] = [];
  for (const raw of Array.isArray(d.items) ? (d.items as unknown[]) : []) {
    const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const x = num(o.x, -400, 400);
    const z = num(o.z, -400, 400);
    if (!isDecorId(o.kind) || x === null || z === null || !isTurn(o.r) || !idOk(o.id)) continue;
    const def = DECOR[o.kind]!;
    const toggles = hasUse(def, "light") || hasUse(def, "curtain");
    items.push({ id: o.id, kind: o.kind, x, z, r: o.r, ...(toggles ? { on: o.on === true } : {}), ...flags(o) });
  }
  const stored: StoredDecor[] = [];
  for (const raw of Array.isArray(d.stored) ? (d.stored as unknown[]) : []) {
    const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (!isDecorId(o.kind) || !idOk(o.id)) continue;
    stored.push({ id: o.id, kind: o.kind, ...flags(o) });
  }
  const rawPurposes = Array.isArray(d.purposes) ? (d.purposes as unknown[]) : [];
  const purposes = layout.rooms.map((_, i) => (isRoomPurpose(rawPurposes[i]) ? (rawPurposes[i] as RoomPurpose) : ""));
  const doors = Array.isArray(d.doors) ? [...new Set((d.doors as unknown[]).filter((i): i is number => typeof i === "number" && Number.isInteger(i) && (layout.doorways[i]?.a ?? -1) >= 0))] : [];
  const c = (d.chest && typeof d.chest === "object" ? d.chest : {}) as Record<string, unknown>;
  const chestItems: Record<string, number> = {};
  if (c.items && typeof c.items === "object")
    for (const [k, n] of Object.entries(c.items as Record<string, unknown>)) if (/^[a-z0-9-]{1,40}$/.test(k) && typeof n === "number" && Number.isInteger(n) && n > 0) chestItems[k] = Math.min(n, 9999);
  const gearSeen = new Set<string>();
  const chestGear = (Array.isArray(c.gear) ? (c.gear as unknown[]) : []).map(normalizeGear).filter((g): g is GearInstance => !!g && !gearSeen.has(g.id) && !!gearSeen.add(g.id));
  const editors = (Array.isArray(d.editors) ? (d.editors as unknown[]) : [])
    .filter((e): e is { uid: string; name: string } => !!e && typeof (e as { uid?: unknown }).uid === "string" && typeof (e as { name?: unknown }).name === "string")
    .slice(0, DECOR_RULES.maxEditors)
    .map((e) => ({ uid: e.uid, name: e.name }));
  const watered: Record<string, number> = {};
  if (d.watered && typeof d.watered === "object")
    for (const [k, day] of Object.entries(d.watered as Record<string, unknown>)) if (items.some((i) => i.id === k) && typeof day === "number" && Number.isInteger(day)) watered[k] = day;
  const seq = Math.max(maxSeq + 1, typeof d.seq === "number" && Number.isInteger(d.seq) ? d.seq : 1);
  return { layout: type, seq, items, stored, purposes, doors, chest: { items: chestItems, gear: chestGear }, editors, watered };
}

export function normalizeGifts(v: unknown): DecorGift[] {
  if (!Array.isArray(v)) return [];
  return (v as unknown[])
    .map((g) => (g && typeof g === "object" ? (g as Record<string, unknown>) : {}))
    .filter((g) => isDecorId(g.kind) && typeof g.from === "string")
    .slice(0, DECOR_RULES.maxStored)
    .map((g) => ({ kind: g.kind as string, from: (g.from as string).slice(0, 40), at: typeof g.at === "number" ? g.at : 0 }));
}

export function normalizeRest(v: unknown): RestPoint | undefined {
  if (!v || typeof v !== "object") return undefined;
  const r = v as Record<string, unknown>;
  if (typeof r.owner !== "string" || typeof r.itemId !== "string" || !ID.test(r.itemId) || typeof r.at !== "number") return undefined;
  return { owner: r.owner, itemId: r.itemId, at: r.at };
}

export function normalizeHomeBuffs(v: unknown): HomeBuffs | undefined {
  if (!v || typeof v !== "object") return undefined;
  const b = v as Record<string, unknown>;
  const out: HomeBuffs = {};
  const r = b.rested && typeof b.rested === "object" ? (b.rested as Record<string, unknown>) : null;
  if (r && num(r.pct, 0, 1) !== null && typeof r.until === "number" && typeof r.day === "number") out.rested = { pct: r.pct as number, until: r.until, day: r.day };
  const f = b.fed && typeof b.fed === "object" ? (b.fed as Record<string, unknown>) : null;
  if (f && typeof f.until === "number" && typeof f.day === "number") out.fed = { until: f.until, day: f.day };
  return out.rested || out.fed ? out : undefined;
}

/** The well-rested XP share right now (0 when it has run out). */
export const restedNow = (b: HomeBuffs | undefined, now: number) => (b?.rested && b.rested.until > now ? b.rested.pct : 0);
/** Well fed right now? */
export const fedNow = (b: HomeBuffs | undefined, now: number) => !!b?.fed && b.fed.until > now;

/** Is a bed checkpoint recent enough to wake at (canon: "a recent checkpoint")? */
export const restIsRecent = (r: RestPoint | undefined, now: number) => !!r && now - r.at < DECOR_RULES.checkpointHours * 3_600_000;

/**
 * What a Legend's home does for them in a fight right now: well fed (mana
 * returns faster) and a furnished trophy room (more Nexium found). Applied
 * when they join Terra or the wilds, and whenever their progress is synced.
 */
export function homeMods(p: { house?: { type: HouseTypeId; decor?: HouseDecor }; homeBuffs?: HomeBuffs }, now: number): { regen: number; nexium: number } {
  const perks = p.house?.decor ? perksOf(interiorLayout(p.house.type), p.house.decor) : NO_PERKS;
  return { regen: fedNow(p.homeBuffs, now) ? 1 + DECOR_RULES.fedManaRegen : 1, nexium: perks.trophy ? 1 + DECOR_RULES.trophyNexium : 1 };
}

/** A furnished study's mastery bonus applies to this Legend. */
export const studyPerk = (p: { house?: { type: HouseTypeId; decor?: HouseDecor } }) => !!p.house?.decor && perksOf(interiorLayout(p.house.type), p.house.decor).study;

/** Every room purpose, for menus. */
export const PURPOSE_LIST = ROOM_PURPOSE_IDS.map((id) => ROOM_PURPOSES[id]);
