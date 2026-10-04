// Floor arenas for the Terra dungeon, built from the KayKit Dungeon pack
// (tools/models/build-dungeon.mjs → dungeon.glb). Pure data, no three.js: the
// 3D floor, the server's collision checks and the 2D view all read this.
//
// Each floor is a walled hall: Legends enter through the arch in the south
// wall, fight, and leave through the doorway in the north wall once the floor
// is cleared. Layouts are seeded by the floor number, so a floor is always the
// same for everyone.
//
// Axes: x east, z south (the entrance is at +z), y up. One pack tile is 4
// units; the pack shares the Adventurers' scale, so DUNGEON_SCALE matches the
// Legends' 0.68.

import type { Placement } from "../town/townLayout";
import { isBossFloor } from "./floors";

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

export interface Arena {
  floor: number;
  /** Interior half-width (x) and half-depth (z), metres. */
  halfW: number;
  halfD: number;
  tiles: Placement[];
  walls: WallPlacement[];
  /** Props and pillars (drawn), torches and banners (drawn, not solid). */
  props: Placement[];
  /** Solid circles: pillars and props. */
  solids: Circle[];
  /** Where Legends enter, facing north. */
  start: { x: number; z: number; rotY: number };
  /** Centre of the exit doorway in the north wall (opens when the floor is cleared). */
  exit: { x: number; z: number };
  /** Where monsters appear. */
  spawns: Array<{ x: number; z: number }>;
  /** Where the reward chest appears once the floor is cleared. */
  chest: { x: number; z: number };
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
  if (isBossFloor(floor)) return [11, 11];
  if (floor <= 3) return [7, 8];
  if (floor <= 6) return [8, 8];
  return [9, 9];
}

const cache = new Map<number, Arena>();

export function arenaFor(floor: number): Arena {
  const hit = cache.get(floor);
  if (hit) return hit;
  const rand = rng(floor * 97 + 13);
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)]!;
  const [cols, rows] = sizeFor(floor);
  const halfW = (cols * TILE) / 2;
  const halfD = (rows * TILE) / 2;
  const boss = isBossFloor(floor);

  const tiles: Placement[] = [];
  const walls: WallPlacement[] = [];
  const props: Placement[] = [];
  const solids: Circle[] = [];

  /* Floor */
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const x = -halfW + TILE * (c + 0.5);
      const z = -halfD + TILE * (r + 0.5);
      const roll = rand();
      const model = roll < 0.12 ? "floor_tile_large_rocks" : roll < 0.18 ? "floor_tile_big_grate" : "floor_tile_large";
      tiles.push({ model, x, z, rotY: Math.floor(rand() * 4) * (Math.PI / 2) });
    }
  }

  /* Walls: the pack's wall runs along x and faces +z. */
  const midCol = Math.floor(cols / 2);
  for (let c = 0; c < cols; c++) {
    const x = -halfW + TILE * (c + 0.5);
    const north = c === midCol ? "wall_doorway" : rand() < 0.2 ? "wall_cracked" : "wall";
    const south = c === midCol ? "wall_arched" : rand() < 0.15 ? "wall_cracked" : "wall";
    walls.push({ model: north, x, z: -halfD - WALL_T / 2, rotY: 0, side: "n" });
    walls.push({ model: south, x, z: halfD + WALL_T / 2, rotY: Math.PI, side: "s" });
  }
  for (let r = 0; r < rows; r++) {
    const z = -halfD + TILE * (r + 0.5);
    walls.push({ model: rand() < 0.15 ? "wall_cracked" : "wall", x: -halfW - WALL_T / 2, z, rotY: Math.PI / 2, side: "w" });
    walls.push({ model: rand() < 0.15 ? "wall_cracked" : "wall", x: halfW + WALL_T / 2, z, rotY: -Math.PI / 2, side: "e" });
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
    props.push({ model: "banner_patternA_red", x: dx * TILE * 1.1, z: -halfD - WALL_T / 2, rotY: 0 });
  }

  /* Clutter along the walls (solid). */
  const clutter = ["barrel_large", "barrel_small", "box_large", "box_small", "crates_stacked", "keg", "rubble_half"] as const;
  const clutterRadius: Record<(typeof clutter)[number], number> = {
    barrel_large: 0.65,
    barrel_small: 0.45,
    box_large: 0.75,
    box_small: 0.5,
    crates_stacked: 1.15,
    keg: 0.55,
    rubble_half: 0.9,
  };
  const corners: Array<[number, number]> = [
    [-halfW + 1.1, -halfD + 1.1],
    [halfW - 1.1, -halfD + 1.1],
    [-halfW + 1.1, halfD - 1.4],
    [halfW - 1.1, halfD - 1.4],
  ];
  for (const [x, z] of corners) {
    const model = pick(clutter);
    props.push({ model, x, z, rotY: rand() * Math.PI * 2 });
    solids.push({ x, z, r: clutterRadius[model] });
  }
  for (let i = 0; i < 3; i++) {
    const side = rand() < 0.5 ? -1 : 1;
    const x = side * (halfW - 0.9);
    const z = (rand() * 2 - 1) * (halfD - 3.5);
    const model = pick(clutter.filter((m) => clutterRadius[m] < 0.8));
    props.push({ model, x, z, rotY: rand() * Math.PI * 2 });
    solids.push({ x, z, r: clutterRadius[model] });
  }

  /* Pillars inside the hall: cover from ranged attacks. Never on the entry/exit lane or the centre. */
  const pillarCount = boss ? 4 : 2 + Math.floor(rand() * 3);
  const spots: Array<[number, number]> = boss
    ? [
        [-halfW * 0.55, -halfD * 0.55],
        [halfW * 0.55, -halfD * 0.55],
        [-halfW * 0.55, halfD * 0.45],
        [halfW * 0.55, halfD * 0.45],
      ]
    : [];
  for (let tries = 0; spots.length < pillarCount && tries < 60; tries++) {
    const x = (Math.floor(rand() * (cols - 2)) + 1 - cols / 2 + 0.5) * TILE;
    const z = (Math.floor(rand() * (rows - 3)) + 1 - rows / 2 + 0.5) * TILE;
    if (Math.abs(x) < TILE * 1.2) continue; // keep the middle lane open
    if (spots.some(([px, pz]) => Math.hypot(px - x, pz - z) < TILE * 2)) continue;
    spots.push([x, z]);
  }
  for (const [x, z] of spots) {
    props.push({ model: boss ? "pillar_decorated" : rand() < 0.5 ? "pillar" : "pillar_decorated", x, z, rotY: 0 });
    solids.push({ x, z, r: 0.75 });
  }

  /* Spawn points: the northern two-thirds, away from walls and pillars. */
  const spawns: Arena["spawns"] = [];
  for (let gx = -2; gx <= 2; gx++) {
    for (let gz = -3; gz <= 1; gz++) {
      const x = (gx / 2.6) * (halfW - 1.6);
      const z = -halfD * 0.15 + (gz / 3.2) * (halfD - 1.6);
      if (solids.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + 1.2)) continue;
      spawns.push({ x, z });
    }
  }

  const arena: Arena = {
    floor,
    halfW,
    halfD,
    tiles,
    walls,
    props,
    solids,
    start: { x: 0, z: halfD - 1.4, rotY: Math.PI },
    exit: { x: -halfW + TILE * (midCol + 0.5), z: -halfD },
    spawns,
    chest: { x: 0, z: -halfD * 0.35 },
  };
  cache.set(floor, arena);
  return arena;
}

/** Legends and monsters stay inside the walls and out of pillars and clutter. */
export function arenaWalkable(arena: Arena, x: number, z: number, radius: number): boolean {
  if (Math.abs(x) > arena.halfW - radius || Math.abs(z) > arena.halfD - radius) return false;
  for (const s of arena.solids) {
    const dx = x - s.x;
    const dz = z - s.z;
    if (dx * dx + dz * dz < (s.r + radius) * (s.r + radius)) return false;
  }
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
  p.x = Math.max(-arena.halfW + radius, Math.min(arena.halfW - radius, p.x));
  p.z = Math.max(-arena.halfD + radius, Math.min(arena.halfD - radius, p.z));
}

/** True if a projectile at (x, z) has hit a wall or pillar. */
export function blocksShot(arena: Arena, x: number, z: number, radius: number): boolean {
  if (Math.abs(x) > arena.halfW - radius || Math.abs(z) > arena.halfD - radius) return true;
  return arena.solids.some((s) => Math.hypot(x - s.x, z - s.z) < s.r + radius * 0.5);
}

/** Close enough to the open exit to leave the floor. */
export function atExit(arena: Arena, x: number, z: number): boolean {
  return Math.abs(x - arena.exit.x) < TILE * 0.7 && z < arena.exit.z + 1.6;
}
