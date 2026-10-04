// Floor arenas for the Terra dungeon, built from the KayKit Dungeon pack
// (tools/models/build-dungeon.mjs → dungeon.glb). Pure data, no three.js: the
// 3D floor, the server's collision checks and the 2D view all read this.
//
// Each floor is a walled hall: Legends enter through the arch in the south
// wall, fight, and leave through the doorway in the north wall once the floor
// is cleared. Layouts are seeded by the floor number, so a floor is always the
// same for everyone. Deeper tiers get larger halls, more broken layouts
// (half-walls you fight around), harsher dressing and spike traps (canon:
// "the deeper the floor, the more the environment itself becomes hostile").
// Floor 100 is the chamber of the sealed door.
//
// Axes: x east, z south (the entrance is at +z), y up. One pack tile is 4
// units; the pack shares the Adventurers' scale, so DUNGEON_SCALE matches the
// Legends' 0.68.

import type { Placement } from "../town/townLayout";
import { SEALED_FLOOR, TIER_INDEX, bandOf, floorPlan, isBossFloor, tierOf } from "./floors";

export const DUNGEON_SCALE = 0.68;
/** One floor tile / wall segment, metres. */
export const TILE = 4 * DUNGEON_SCALE;
const WALL_T = 1 * DUNGEON_SCALE; // wall thickness

export type WallSide = "n" | "s" | "e" | "w";

export interface WallPlacement extends Placement {
  side: WallSide;
}

export interface Circle {
  x: number;
  z: number;
  r: number;
}

/** An axis-aligned solid block (interior half-walls): centre and half sizes. */
export interface Box {
  x: number;
  z: number;
  hw: number;
  hd: number;
}

export type ArenaLayout = "hall" | "pillars" | "cross" | "split" | "ring" | "sealed";

export interface Arena {
  floor: number;
  layout: ArenaLayout;
  /** Interior half-width (x) and half-depth (z), metres. */
  halfW: number;
  halfD: number;
  tiles: Placement[];
  walls: WallPlacement[];
  /** Props and pillars (drawn), torches and banners (drawn, not solid). */
  props: Placement[];
  /** Solid circles: pillars and props. */
  solids: Circle[];
  /** Solid boxes: interior half-walls. */
  boxes: Box[];
  /** Spike-trap tiles (the server springs them; Rare floors and deeper). */
  spikes: Circle[];
  /** Where Legends enter, facing north. */
  start: { x: number; z: number; rotY: number };
  /** Centre of the exit doorway in the north wall (opens when the floor is cleared). */
  exit: { x: number; z: number };
  /** Where monsters appear. */
  spawns: Array<{ x: number; z: number }>;
  /** Where the reward chest appears once the floor is cleared. */
  chest: { x: number; z: number };
  /** Floor 100: the sealed door in the north wall (centre, width, height). */
  sealedDoor: { x: number; z: number; w: number; h: number } | null;
}

function rng(seed: number) {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Tiles across (cols) and deep (rows) for each floor. */
function sizeFor(floor: number): [cols: number, rows: number] {
  if (floor === SEALED_FLOOR) return [11, 13];
  if (isBossFloor(floor)) return floor === 10 ? [11, 11] : [12, 12];
  if (floor <= 3) return [7, 8];
  if (floor <= 6) return [8, 8];
  if (floor <= 10) return [9, 9];
  const t = TIER_INDEX[tierOf(floor)];
  const wobble = floor % 3;
  return [9 + t + (wobble === 1 ? 1 : 0), 9 + t + (wobble === 2 ? 1 : 0)];
}

/** Which layouts each tier may use (deeper tiers get more broken halls). */
const LAYOUTS: ArenaLayout[][] = [
  ["hall", "pillars"],
  ["hall", "pillars", "cross"],
  ["pillars", "cross", "split"],
  ["cross", "split", "ring"],
];

/** Floor tile mix and clutter by tier. */
const TILE_MIX: Array<Array<[string, number]>> = [
  [
    ["floor_tile_large", 82],
    ["floor_tile_large_rocks", 12],
    ["floor_tile_big_grate", 6],
  ],
  [
    ["floor_tile_large", 64],
    ["floor_tile_large_rocks", 18],
    ["floor_dirt_large_rocky", 10],
    ["floor_tile_big_grate", 8],
  ],
  [
    ["floor_tile_large", 50],
    ["floor_tile_large_rocks", 20],
    ["floor_dirt_large_rocky", 14],
    ["floor_tile_big_grate_open", 8],
    ["floor_tile_big_grate", 8],
  ],
  [
    ["floor_tile_large", 36],
    ["floor_tile_large_rocks", 22],
    ["floor_dirt_large_rocky", 22],
    ["floor_tile_big_grate_open", 12],
    ["floor_dirt_large", 8],
  ],
];
const CLUTTER: Array<readonly string[]> = [
  ["barrel_large", "barrel_small", "box_large", "box_small", "crates_stacked", "keg", "rubble_half"],
  ["barrel_large", "box_large", "trunk_large_A", "table_long_broken", "sword_shield", "rubble_half", "crates_stacked"],
  ["rubble_half", "rubble_large", "table_long_broken", "shelf_small_candles", "trunk_large_A", "sword_shield_broken"],
  ["rubble_large", "rubble_half", "sword_shield_broken", "bottle_A_green", "candle_melted", "table_long_broken"],
];
const CLUTTER_RADIUS: Record<string, number> = {
  barrel_large: 0.65,
  barrel_small: 0.45,
  box_large: 0.75,
  box_small: 0.5,
  crates_stacked: 1.15,
  keg: 0.55,
  rubble_half: 0.9,
  rubble_large: 1.15,
  trunk_large_A: 0.75,
  table_long_broken: 1.0,
  sword_shield: 0.5,
  sword_shield_broken: 0.5,
  shelf_small_candles: 0.6,
  bottle_A_green: 0.25,
  candle_melted: 0.25,
};

const cache = new Map<number, Arena>();

export function arenaFor(floor: number): Arena {
  const hit = cache.get(floor);
  if (hit) return hit;
  const arena = floor === SEALED_FLOOR ? sealedChamber() : buildArena(floor);
  cache.set(floor, arena);
  return arena;
}

function buildArena(floor: number): Arena {
  const rand = rng(floor * 97 + 13);
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)]!;
  const [cols, rows] = sizeFor(floor);
  const halfW = (cols * TILE) / 2;
  const halfD = (rows * TILE) / 2;
  const boss = isBossFloor(floor);
  const early = floor <= 10;
  const tier = TIER_INDEX[tierOf(floor)];
  // Phase 3b extras use their own random stream, so floors 1–10 stay exactly as they were.
  const extra = rng(floor * 7919 + 3);
  const pickX = <T>(list: readonly T[]) => list[Math.floor(extra() * list.length)]!;
  const weighted = (mix: Array<[string, number]>) => {
    let r = extra() * mix.reduce((n, [, w]) => n + w, 0);
    for (const [model, w] of mix) if ((r -= w) <= 0) return model;
    return mix[0]![0];
  };

  const tiles: Placement[] = [];
  const walls: WallPlacement[] = [];
  const props: Placement[] = [];
  const solids: Circle[] = [];
  const boxes: Box[] = [];
  const spikes: Circle[] = [];

  /* Floor */
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const x = -halfW + TILE * (c + 0.5);
      const z = -halfD + TILE * (r + 0.5);
      const roll = rand();
      const model = early
        ? roll < 0.12
          ? "floor_tile_large_rocks"
          : roll < 0.18
            ? "floor_tile_big_grate"
            : "floor_tile_large"
        : weighted(TILE_MIX[tier]!);
      tiles.push({ model, x, z, rotY: Math.floor(rand() * 4) * (Math.PI / 2) });
    }
  }

  /* Walls: the pack's wall runs along x and faces +z. Deeper floors crack and break. */
  const crack = early ? 0.2 : 0.18 + tier * 0.08;
  const broken = early ? 0 : tier * 0.06;
  const wallModel = (roll: number, base: number) => (roll < broken ? "wall_broken" : roll < base ? "wall_cracked" : "wall");
  const midCol = Math.floor(cols / 2);
  for (let c = 0; c < cols; c++) {
    const x = -halfW + TILE * (c + 0.5);
    const north = c === midCol ? "wall_doorway" : early ? (rand() < 0.2 ? "wall_cracked" : "wall") : wallModel(extra(), crack);
    const south = c === midCol ? "wall_arched" : early ? (rand() < 0.15 ? "wall_cracked" : "wall") : wallModel(extra(), crack);
    walls.push({ model: north, x, z: -halfD - WALL_T / 2, rotY: 0, side: "n" });
    walls.push({ model: south, x, z: halfD + WALL_T / 2, rotY: Math.PI, side: "s" });
  }
  for (let r = 0; r < rows; r++) {
    const z = -halfD + TILE * (r + 0.5);
    const w = early ? (rand() < 0.15 ? "wall_cracked" : "wall") : wallModel(extra(), crack);
    const e = early ? (rand() < 0.15 ? "wall_cracked" : "wall") : wallModel(extra(), crack);
    walls.push({ model: w, x: -halfW - WALL_T / 2, z, rotY: Math.PI / 2, side: "w" });
    walls.push({ model: e, x: halfW + WALL_T / 2, z, rotY: -Math.PI / 2, side: "e" });
  }
  // Corner posts hide the joins.
  for (const [sx, sz, side] of [
    [-1, -1, "n"],
    [1, -1, "n"],
    [-1, 1, "s"],
    [1, 1, "s"],
  ] as const) {
    walls.push({ model: "pillar", x: sx * (halfW + WALL_T / 2), z: sz * (halfD + WALL_T / 2), rotY: 0, side });
  }

  /* Torches and banners on the inner faces (decoration only). */
  const banner = bandOf(floor).theme.banner;
  for (let c = 1; c < cols; c += 2) {
    if (c === midCol) continue;
    const x = -halfW + TILE * (c + 0.5);
    props.push({ model: "torch_mounted", x, z: -halfD, y: 2.4 * DUNGEON_SCALE, rotY: 0 });
  }
  for (let r = 1; r < rows; r += 3) {
    const z = -halfD + TILE * (r + 0.5);
    props.push({ model: "torch_mounted", x: -halfW, z, y: 2.4 * DUNGEON_SCALE, rotY: Math.PI / 2 });
    props.push({ model: "torch_mounted", x: halfW, z, y: 2.4 * DUNGEON_SCALE, rotY: -Math.PI / 2 });
  }
  for (const dx of [-1, 1]) {
    props.push({ model: banner, x: dx * TILE * 1.1, z: -halfD - WALL_T / 2, rotY: 0 });
  }
  if (!early) {
    for (const dx of [-1, 1])
      props.push({ model: banner, x: dx * (halfW + WALL_T / 2), z: -halfD * 0.2, rotY: dx > 0 ? -Math.PI / 2 : Math.PI / 2 });
  }

  /* Clutter along the walls (solid). */
  const clutter = early ? CLUTTER[0]! : CLUTTER[tier]!;
  const corners: Array<[number, number]> = [
    [-halfW + 1.1, -halfD + 1.1],
    [halfW - 1.1, -halfD + 1.1],
    [-halfW + 1.1, halfD - 1.4],
    [halfW - 1.1, halfD - 1.4],
  ];
  for (const [x, z] of corners) {
    const model = early ? pick(clutter) : pickX(clutter);
    if (early) props.push({ model, x, z, rotY: rand() * Math.PI * 2 });
    else props.push({ model, x, z, rotY: extra() * Math.PI * 2 });
    solids.push({ x, z, r: CLUTTER_RADIUS[model] ?? 0.6 });
  }
  for (let i = 0; i < 3; i++) {
    const side = rand() < 0.5 ? -1 : 1;
    const x = side * (halfW - 0.9);
    const z = (rand() * 2 - 1) * (halfD - 3.5);
    const small = clutter.filter((m) => (CLUTTER_RADIUS[m] ?? 0.6) < 0.8);
    const model = early ? pick(small) : pickX(small);
    props.push({ model, x, z, rotY: rand() * Math.PI * 2 });
    solids.push({ x, z, r: CLUTTER_RADIUS[model] ?? 0.6 });
  }
  // Deeper floors: candles and broken arms on the floor (decoration, not solid).
  if (!early) {
    const scatter = ["candle_lit", "candle_melted", "sword_shield_broken", "keyring_hanging"];
    for (let i = 0; i < 2 + tier * 2; i++) {
      const x = (extra() * 2 - 1) * (halfW - 1.2);
      const z = (extra() * 2 - 1) * (halfD - 1.6);
      if (Math.abs(x) < TILE && z > 0) continue; // keep the entry lane clean
      props.push({ model: pickX(scatter.slice(0, 2 + Math.min(2, tier))), x, z, rotY: extra() * Math.PI * 2 });
    }
  }

  /* Interior layout. */
  const layout: ArenaLayout = early || boss ? "hall" : pickX(LAYOUTS[tier]!);
  const halfWall = (cx: number, cz: number, alongX: boolean, length: number) => {
    // A run of half-walls (low enough to see over) centred at (cx, cz).
    const n = Math.max(1, Math.round(length / TILE));
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * TILE;
      props.push({ model: "wall_half", x: alongX ? cx + off : cx, z: alongX ? cz : cz + off, rotY: alongX ? 0 : Math.PI / 2 });
    }
    boxes.push(
      alongX ? { x: cx, z: cz, hw: (n * TILE) / 2, hd: WALL_T / 2 + 0.05 } : { x: cx, z: cz, hw: WALL_T / 2 + 0.05, hd: (n * TILE) / 2 },
    );
  };
  if (layout === "cross") {
    // An L of half-wall in each corner quarter, leaving a cross of open floor.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cx = sx * halfW * 0.5;
        const cz = sz * halfD * 0.42;
        halfWall(cx, cz, true, TILE * 2);
      }
    }
  } else if (layout === "split") {
    // A wall across the middle with three gaps.
    const z = -halfD * 0.1;
    const span = halfW * 2;
    const seg = span / 4;
    for (const sx of [-1.5, 1.5]) halfWall(sx * seg, z, true, seg * 0.9);
    halfWall(0, z - TILE * 1.5, true, TILE);
  } else if (layout === "ring") {
    // A block in the middle you circle around.
    halfWall(0, -halfD * 0.12 - TILE, true, TILE * 2);
    halfWall(0, -halfD * 0.12 + TILE, true, TILE * 2);
    halfWall(-TILE * 1.5, -halfD * 0.12, false, TILE);
    halfWall(TILE * 1.5, -halfD * 0.12, false, TILE);
    props.push({ model: "barrier_column", x: 0, z: -halfD * 0.12, rotY: 0 });
    solids.push({ x: 0, z: -halfD * 0.12, r: 0.6 });
  }

  /* Pillars inside the hall: cover from ranged attacks. Never on the entry/exit lane or the centre. */
  const pillarCount = boss ? 4 : layout === "pillars" ? 6 : layout === "ring" ? 0 : 2 + Math.floor(rand() * 3);
  const spots: Array<[number, number]> = boss
    ? [
        [-halfW * 0.55, -halfD * 0.55],
        [halfW * 0.55, -halfD * 0.55],
        [-halfW * 0.55, halfD * 0.45],
        [halfW * 0.55, halfD * 0.45],
      ]
    : [];
  const free = (x: number, z: number, r: number) =>
    !boxes.some((b) => Math.abs(x - b.x) < b.hw + r && Math.abs(z - b.z) < b.hd + r) &&
    !solids.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + r);
  for (let tries = 0; spots.length < pillarCount && tries < 80; tries++) {
    const x = (Math.floor(rand() * (cols - 2)) + 1 - cols / 2 + 0.5) * TILE;
    const z = (Math.floor(rand() * (rows - 3)) + 1 - rows / 2 + 0.5) * TILE;
    if (Math.abs(x) < TILE * 1.2) continue; // keep the middle lane open
    if (spots.some(([px, pz]) => Math.hypot(px - x, pz - z) < TILE * (layout === "pillars" ? 1.6 : 2))) continue;
    if (!early && !free(x, z, 1.4)) continue;
    spots.push([x, z]);
  }
  for (const [x, z] of spots) {
    props.push({ model: boss ? "pillar_decorated" : rand() < 0.5 ? "pillar" : "pillar_decorated", x, z, rotY: 0 });
    solids.push({ x, z, r: 0.75 });
  }

  // The reward chest: in the middle, nudged north if a half-wall is in the way.
  const chest = { x: 0, z: -halfD * 0.35 };
  while (!free(chest.x, chest.z, 0.9) && chest.z > -halfD + 2) chest.z -= 0.5;

  /* Spike traps (Rare and deeper): floor tiles the server springs on a timer. */
  const trapCount = early ? 0 : floorPlan(floor).traps.count;
  for (let tries = 0; spikes.length < trapCount && tries < 120; tries++) {
    const c = 1 + Math.floor(extra() * (cols - 2));
    const r = 1 + Math.floor(extra() * (rows - 3));
    const x = -halfW + TILE * (c + 0.5);
    const z = -halfD + TILE * (r + 0.5);
    if (Math.abs(x) < TILE && z > halfD - TILE * 2.5) continue; // not on the entrance
    if (Math.hypot(x - chest.x, z - chest.z) < TILE) continue; // not under the chest
    if (spikes.some((s) => Math.hypot(s.x - x, s.z - z) < TILE * 1.5) || !free(x, z, TILE * 0.45)) continue;
    spikes.push({ x, z, r: TILE * 0.45 });
  }
  for (const s of spikes) {
    const i = tiles.findIndex((t) => Math.abs(t.x - s.x) < 0.01 && Math.abs(t.z - s.z) < 0.01);
    if (i >= 0) tiles[i] = { ...tiles[i]!, model: "floor_tile_big_spikes", rotY: 0 };
  }

  /* Spawn points: the northern two-thirds, away from walls, pillars and half-walls. */
  const spawns: Arena["spawns"] = [];
  for (let gx = -2; gx <= 2; gx++) {
    for (let gz = -3; gz <= 1; gz++) {
      const x = (gx / 2.6) * (halfW - 1.6);
      const z = -halfD * 0.15 + (gz / 3.2) * (halfD - 1.6);
      if (floor > 10 && z < -halfD + 1.2) continue; // clear of the north wall (floors 1–10 keep their Phase 3a points)
      if (solids.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + 1.2)) continue;
      if (boxes.some((b) => Math.abs(x - b.x) < b.hw + 1.2 && Math.abs(z - b.z) < b.hd + 1.2)) continue;
      spawns.push({ x, z });
    }
  }

  return {
    floor,
    layout,
    halfW,
    halfD,
    tiles,
    walls,
    props,
    solids,
    boxes,
    spikes,
    start: { x: 0, z: halfD - 1.4, rotY: Math.PI },
    exit: { x: -halfW + TILE * (midCol + 0.5), z: -halfD },
    spawns,
    chest,
    sealedDoor: null,
  };
}

/**
 * Floor 100: the chamber of the sealed door (canon: "a single sealed door,
 * impossibly large, bearing no handle, no lock, and no visible mechanism").
 * A long, quiet hall of columns leading north to the door. No monsters, no
 * way on. What lies behind it is the owner's to decide.
 */
function sealedChamber(): Arena {
  const [cols, rows] = sizeFor(SEALED_FLOOR);
  const halfW = (cols * TILE) / 2;
  const halfD = (rows * TILE) / 2;
  const tiles: Placement[] = [];
  const walls: WallPlacement[] = [];
  const props: Placement[] = [];
  const solids: Circle[] = [];
  const midCol = Math.floor(cols / 2);
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const x = -halfW + TILE * (c + 0.5);
      const z = -halfD + TILE * (r + 0.5);
      // A clean lane up the middle; old rubble only here and there along the walls.
      const rubble = Math.abs(c - midCol) > 3 && (c + r) % 3 === 0;
      tiles.push({ model: rubble ? "floor_tile_large_rocks" : "floor_tile_large", x, z, rotY: 0 });
    }
  }
  for (let c = 0; c < cols; c++) {
    const x = -halfW + TILE * (c + 0.5);
    // The middle of the north wall is the door itself (drawn by the client).
    if (Math.abs(c - midCol) > 1) walls.push({ model: "wall", x, z: -halfD - WALL_T / 2, rotY: 0, side: "n" });
    walls.push({ model: c === midCol ? "wall_arched" : "wall", x, z: halfD + WALL_T / 2, rotY: Math.PI, side: "s" });
  }
  for (let r = 0; r < rows; r++) {
    const z = -halfD + TILE * (r + 0.5);
    walls.push({ model: "wall", x: -halfW - WALL_T / 2, z, rotY: Math.PI / 2, side: "w" });
    walls.push({ model: "wall", x: halfW + WALL_T / 2, z, rotY: -Math.PI / 2, side: "e" });
  }
  for (const [sx, sz, side] of [
    [-1, -1, "n"],
    [1, -1, "n"],
    [-1, 1, "s"],
    [1, 1, "s"],
  ] as const) {
    walls.push({ model: "pillar", x: sx * (halfW + WALL_T / 2), z: sz * (halfD + WALL_T / 2), rotY: 0, side });
  }
  // Two rows of columns line the way to the door, with candles at their feet.
  for (let r = 1; r < rows - 1; r += 2) {
    const z = -halfD + TILE * (r + 0.5);
    for (const sx of [-1, 1]) {
      const x = sx * TILE * 2.5;
      props.push({ model: "pillar_decorated", x, z, rotY: 0 });
      solids.push({ x, z, r: 0.75 });
      props.push({ model: "candle_lit", x: x - sx * 0.9, z: z + 0.4, rotY: 0 });
    }
  }
  for (let r = 1; r < rows; r += 3) {
    const z = -halfD + TILE * (r + 0.5);
    props.push({ model: "torch_mounted", x: -halfW, z, y: 2.4 * DUNGEON_SCALE, rotY: Math.PI / 2 });
    props.push({ model: "torch_mounted", x: halfW, z, y: 2.4 * DUNGEON_SCALE, rotY: -Math.PI / 2 });
  }
  const doorW = TILE * 3;
  return {
    floor: SEALED_FLOOR,
    layout: "sealed",
    halfW,
    halfD,
    tiles,
    walls,
    props,
    solids,
    boxes: [],
    spikes: [],
    start: { x: 0, z: halfD - 1.4, rotY: Math.PI },
    // There is no way on: the "exit" is the door, which never opens.
    exit: { x: 0, z: -halfD },
    spawns: [],
    chest: { x: 0, z: halfD - 4 },
    sealedDoor: { x: 0, z: -halfD - WALL_T / 2, w: doorW, h: TILE * 2.2 },
  };
}

const inBox = (b: Box, x: number, z: number, radius: number) => Math.abs(x - b.x) < b.hw + radius && Math.abs(z - b.z) < b.hd + radius;

/** Legends and monsters stay inside the walls and out of pillars, clutter and half-walls. */
export function arenaWalkable(arena: Arena, x: number, z: number, radius: number): boolean {
  if (Math.abs(x) > arena.halfW - radius || Math.abs(z) > arena.halfD - radius) return false;
  for (const s of arena.solids) {
    const dx = x - s.x;
    const dz = z - s.z;
    if (dx * dx + dz * dz < (s.r + radius) * (s.r + radius)) return false;
  }
  for (const b of arena.boxes) if (inBox(b, x, z, radius)) return false;
  return true;
}

/** Pushes a circle back inside the hall and out of solids (used for monsters, knockback and projectiles). */
export function clampToArena(arena: Arena, p: { x: number; z: number }, radius: number) {
  for (const s of arena.solids) {
    const dx = p.x - s.x;
    const dz = p.z - s.z;
    const d = Math.hypot(dx, dz);
    const min = s.r + radius;
    if (d < min && d > 1e-4) {
      p.x = s.x + (dx / d) * min;
      p.z = s.z + (dz / d) * min;
    }
  }
  for (const b of arena.boxes) {
    if (!inBox(b, p.x, p.z, radius)) continue;
    // Out through the nearest face.
    const px = b.hw + radius - Math.abs(p.x - b.x);
    const pz = b.hd + radius - Math.abs(p.z - b.z);
    if (px < pz) p.x += Math.sign(p.x - b.x || 1) * px;
    else p.z += Math.sign(p.z - b.z || 1) * pz;
  }
  p.x = Math.max(-arena.halfW + radius, Math.min(arena.halfW - radius, p.x));
  p.z = Math.max(-arena.halfD + radius, Math.min(arena.halfD - radius, p.z));
}

/** True if a projectile at (x, z) has hit a wall, pillar or half-wall. */
export function blocksShot(arena: Arena, x: number, z: number, radius: number): boolean {
  if (Math.abs(x) > arena.halfW - radius || Math.abs(z) > arena.halfD - radius) return true;
  if (arena.boxes.some((b) => inBox(b, x, z, radius * 0.5))) return true;
  return arena.solids.some((s) => Math.hypot(x - s.x, z - s.z) < s.r + radius * 0.5);
}

/** Close enough to the open exit to leave the floor. */
export function atExit(arena: Arena, x: number, z: number): boolean {
  if (arena.sealedDoor) return false;
  return Math.abs(x - arena.exit.x) < TILE * 0.7 && z < arena.exit.z + 1.6;
}

/** Close enough to the sealed door to read it (floor 100). */
export function atSealedDoor(arena: Arena, x: number, z: number): boolean {
  const d = arena.sealedDoor;
  return Boolean(d && Math.abs(x - d.x) < d.w * 0.6 && z < -arena.halfD + 3.2);
}
