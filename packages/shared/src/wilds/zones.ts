// The wilds beyond Aetheria's capital: the Old Forest and the Open Plains.
// Pure data (no three.js): the game server (walking, monsters, fire) and the
// client (3D and 2D) build the same layout from the same seed.
//
// Canon (docs/canon.md): Beasts roam "forests, plains, and wilderness
// areas"; Undead lurk in "dark and desolate places"; the wilderness and open
// fields are Contested Zones (PvP without consent, partial loot on death,
// karma in full). The names, sizes, levels and layout here are placeholders
// (docs/decisions.md → "The wilds").
//
// Frames: each zone has its own coordinates. x runs along the zone, away from
// the capital (the capital's gate is at the west end, -x); z across it. The
// ground is flat (y = 0). North is -z, as in the capital.
//
// Models: KayKit Forest Nature Pack (trees, bushes, rocks, grass) and the
// KayKit Medieval Hexagon pack's tiles and terrain, both in wilds.glb
// (tools/models/build-wilds.mjs).

import type { Blocker, Placement } from "../town/townLayout";
import { TOWN_SCALE } from "../town/townLayout";
import { PLOT_RADIUS, makePlot, type Plot } from "../housing/plots";

export type WildsZoneId = "forest" | "plains" | "arcadia";
export const WILDS_ZONES: readonly WildsZoneId[] = ["forest", "plains", "arcadia"];
export const isWildsZone = (v: unknown): v is WildsZoneId => v === "forest" || v === "plains" || v === "arcadia";
/** Zones on another planet (reached by the capital's Portal Gate, not by walking). */
export const PLANET_ZONES: readonly WildsZoneId[] = ["arcadia"];

/** Forest pack units → metres (its trees are 4–5 units tall: 7–9 m beside a 1.8 m Legend). */
export const FOREST_SCALE = 1.8;
/** The hexagon pack uses the capital's scale. */
export const HEX_SCALE = TOWN_SCALE;
/** Fire works on a grid of this many metres (wilds/fire.ts). */
export const FIRE_CELL = 4;

/** Where a gate leads. */
export type GateTarget = "aetheria" | WildsZoneId;

export interface WildsGate {
  id: string;
  to: GateTarget;
  /** The gate itself, and the way its face points (into the zone). */
  x: number;
  z: number;
  rotY: number;
  /** Where Legends arrive through it (facing into the zone), and stand to use it. */
  stand: { x: number; z: number; rotY: number };
  /** Within this distance of `stand`, the gate can be used (metres). */
  reach: number;
  label: string;
}

/** A place monsters live: a few spawn slots that come back on a timer. */
export interface SpawnCamp {
  id: string;
  x: number;
  z: number;
  /** Monsters spawn and wander within this radius. */
  r: number;
  /** Monster level (wilds/levels.ts scales them by it). */
  level: number;
  /** What lives here: monster kind and weight. */
  kinds: ReadonlyArray<readonly [kind: string, weight: number]>;
  /** How many at once. */
  count: number;
  /** Seconds before a fallen one is replaced. */
  respawn: number;
}

export interface WildsLayout {
  zone: WildsZoneId;
  name: string;
  /** Short line for the transition screen and the zone banner. */
  tagline: string;
  /** x ∈ [-halfW, halfW], z ∈ [-halfD, halfD] (the walkable rectangle; scenery runs beyond it). */
  halfW: number;
  halfD: number;
  /** Ground tiles (hexagon pack, HEX_SCALE). */
  ground: Placement[];
  /** Everything else: `model` names a node in wilds.glb; `scale` is the full scale to apply. */
  objects: Placement[];
  blockers: Blocker[];
  gates: WildsGate[];
  camps: SpawnCamp[];
  /** The trail through the zone (polyline), for the client's paths and the darkness. */
  trail: Array<{ x: number; z: number }>;
  /** The open ground where the dragon lands (plains only). */
  landing: { x: number; z: number; r: number } | null;
  /** Fire: what each cell of the grid would burn (FUEL), row by row from (-halfW, -halfD). */
  fuel: Uint8Array;
  cols: number;
  rows: number;
  /** Monster levels across the zone (for the HUD). */
  levels: readonly [min: number, max: number];
  /** Fast lookup of blockers by 8 m cell. */
  grid: Map<string, Blocker[]>;
  /** House plots beside the trail (housing/plots.ts). */
  plots: Plot[];
}

/** What a fire cell holds (wilds/fire.ts). */
export const FUEL = { none: 0, grass: 1, brush: 2, trees: 3, structure: 4 } as const;
export type FuelKind = (typeof FUEL)[keyof typeof FUEL];

/* ---------- Helpers ---------- */

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const ROW = HEX_SCALE * 2 * (Math.sqrt(3) / 2);

/** Ground hexes covering the rectangle (and a margin, for the scenery beyond the edge). */
function hexGround(halfW: number, halfD: number, margin: number, rand: () => number): Placement[] {
  const out: Placement[] = [];
  const w = HEX_SCALE * 2;
  for (let r = Math.floor((-halfD - margin) / ROW); r <= Math.ceil((halfD + margin) / ROW); r++) {
    const z = r * ROW;
    const shift = (((r % 2) + 2) % 2) * (w / 2);
    for (let x = -halfW - margin + shift; x <= halfW + margin; x += w) {
      out.push({ model: "hex_grass", x, z, rotY: Math.floor(rand() * 6) * (Math.PI / 3), scale: HEX_SCALE });
    }
  }
  return out;
}

/** Distance from (x, z) to the polyline. */
export function distanceToTrail(trail: ReadonlyArray<{ x: number; z: number }>, x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1]!;
    const b = trail[i]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2));
    best = Math.min(best, Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)));
  }
  return best;
}

function finish(
  base: Omit<WildsLayout, "grid" | "fuel" | "cols" | "rows">,
  fuelAt: (x: number, z: number) => FuelKind,
): WildsLayout {
  const cols = Math.ceil((base.halfW * 2) / FIRE_CELL);
  const rows = Math.ceil((base.halfD * 2) / FIRE_CELL);
  const fuel = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) fuel[r * cols + c] = fuelAt(-base.halfW + (c + 0.5) * FIRE_CELL, -base.halfD + (r + 0.5) * FIRE_CELL);
  // Structures burn longest, whatever their ground.
  for (const o of base.objects) {
    if (!STRUCTURES.has(o.model)) continue;
    const c = Math.floor((o.x + base.halfW) / FIRE_CELL);
    const r = Math.floor((o.z + base.halfD) / FIRE_CELL);
    if (c >= 0 && r >= 0 && c < cols && r < rows) fuel[r * cols + c] = FUEL.structure;
  }
  const grid = new Map<string, Blocker[]>();
  for (const b of base.blockers) {
    const reach = b.r + 1;
    for (let cx = Math.floor((b.x - reach) / 8); cx <= Math.floor((b.x + reach) / 8); cx++)
      for (let cz = Math.floor((b.z - reach) / 8); cz <= Math.floor((b.z + reach) / 8); cz++) {
        const key = `${cx},${cz}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key)!.push(b);
      }
  }
  return { ...base, fuel, cols, rows, grid };
}

/** Wooden things that catch fire and burn for a long time. */
const STRUCTURES = new Set(["tent", "wheelbarrow", "resource_lumber", "crate_A_big", "barrel", "sack", "fence_stone_straight_gate"]);

/** A gate on the zone's edge: at (x, 0) on the west (-1) or east (+1) end, facing in. */
function edgeGate(id: string, to: GateTarget, side: -1 | 1, halfW: number, z: number, label: string): WildsGate {
  const x = side * (halfW - 1.5);
  const rotY = side < 0 ? Math.PI / 2 : -Math.PI / 2;
  const inward = -side;
  return { id, to, x, z, rotY, stand: { x: x + inward * 4, z, rotY }, reach: 3.2, label };
}

/** The gate's frame: stone walls either side and solid wings. */
function gateDressing(g: WildsGate, objects: Placement[], blockers: Blocker[], halfD: number) {
  objects.push({ model: "wall_straight_gate", x: g.x, z: g.z, rotY: g.rotY, scale: HEX_SCALE });
  const along = { x: Math.cos(g.rotY), z: -Math.sin(g.rotY) };
  for (const side of [-1, 1]) {
    blockers.push({ x: g.x + along.x * side * 0.7 * HEX_SCALE, z: g.z + along.z * side * 0.7 * HEX_SCALE, r: 0.3 * HEX_SCALE, h: 1.36 * HEX_SCALE });
    // A low stone wall runs from the gate along the zone's edge.
    for (let k = 1.6; k * 2 * HEX_SCALE < halfD + 20; k += 1) {
      objects.push({
        model: "fence_stone_straight",
        x: g.x + along.x * side * k * 2 * HEX_SCALE * 0.5,
        z: g.z + along.z * side * k * 2 * HEX_SCALE * 0.5,
        rotY: g.rotY,
        scale: HEX_SCALE,
      });
    }
  }
}

/** How many house plots each wilds zone has. */
export const WILDS_PLOTS_PER_ZONE = 15;

/**
 * House plots along the trail, on alternating sides, facing it: clear of
 * monster camps, gates and anything else in `avoid` (and of each other).
 */
function trailPlots(
  zone: "forest" | "plains",
  trailZ: (x: number) => number,
  x0: number,
  x1: number,
  avoid: ReadonlyArray<{ x: number; z: number; r: number }>,
  maxZ: number,
): Plot[] {
  const out: Plot[] = [];
  const off = 3.6 + PLOT_RADIUS + 2.4;
  let side = -1;
  for (let x = x0; x <= x1 && out.length < WILDS_PLOTS_PER_ZONE; x += 2) {
    // This side of the trail first (they alternate), else the other.
    for (const [s, d] of [[side, off], [-side, off], [side, off + 11], [-side, off + 11]] as const) {
      const z = trailZ(x) + s * d;
      if (Math.abs(z) > maxZ - PLOT_RADIUS - 2) continue;
      const clear =
        avoid.every((a) => Math.hypot(x - a.x, z - a.z) > a.r + PLOT_RADIUS + 1.5) &&
        out.every((p) => Math.hypot(x - p.x, z - p.z) > PLOT_RADIUS * 2 + 3);
      if (!clear) continue;
      // Facing the trail: north of it faces south (+z), south of it faces north.
      out.push(makePlot(zone, out.length, x, z, s < 0 ? 0 : Math.PI));
      side = -s;
      break;
    }
  }
  if (out.length < WILDS_PLOTS_PER_ZONE) throw new Error(`Only ${out.length} plots fit in the ${zone}`);
  return out;
}

const inPlot = (plots: readonly Plot[], x: number, z: number, pad: number) => plots.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + pad);

/* ---------- The Old Forest ---------- */

const TREES_LIGHT = ["Tree_1_A", "Tree_1_B", "Tree_1_C", "Tree_2_A", "Tree_2_B", "Tree_2_C", "Tree_2_D", "Tree_2_E", "Tree_3_A", "Tree_3_B", "Tree_3_C"];
const TREES_DARK = ["Tree_4_A", "Tree_4_B", "Tree_4_C", "Tree_2_D", "Tree_2_E"];
const TREES_DEAD = ["Tree_Bare_1_A", "Tree_Bare_1_B", "Tree_Bare_1_C", "Tree_Bare_2_A", "Tree_Bare_2_B", "Tree_Bare_2_C"];
const BUSHES = ["Bush_1_A", "Bush_1_B", "Bush_1_C", "Bush_1_D", "Bush_2_A", "Bush_2_B", "Bush_2_C", "Bush_4_A", "Bush_4_B", "Bush_4_C"];
const ROCKS = ["Rock_1_A", "Rock_1_B", "Rock_1_C", "Rock_1_D", "Rock_1_E", "Rock_2_A", "Rock_2_B", "Rock_2_C", "Rock_3_A", "Rock_3_B", "Rock_3_C", "Rock_3_D"];
const GRASS = ["Grass_1_A", "Grass_1_B", "Grass_1_C", "Grass_1_D", "Grass_2_A", "Grass_2_B", "Grass_2_C", "Grass_2_D"];

const FOREST_W = 110;
const FOREST_D = 46;

/** The Hollow: the darkest corner of the forest, where the dead walk (north-east, far from the capital). */
export const HOLLOW = { x: 62, z: -24, r: 30 } as const;

/**
 * How dark the forest is at (x, z): 0 at the capital's edge on the trail, 1
 * in the Hollow. Deeper (further east) and further from the trail is darker.
 */
export function forestDarkness(layout: Pick<WildsLayout, "trail" | "halfW">, x: number, z: number): number {
  const depth = Math.max(0, Math.min(1, (x + layout.halfW) / (layout.halfW * 2)));
  const off = Math.min(1, Math.max(0, distanceToTrail(layout.trail, x, z) - 4) / 26);
  const hollow = Math.max(0, 1 - Math.hypot(x - HOLLOW.x, z - HOLLOW.z) / HOLLOW.r);
  return Math.min(1, depth * 0.45 + off * 0.3 + hollow * 0.9);
}

function buildForest(): WildsLayout {
  const rand = rng(31);
  const halfW = FOREST_W;
  const halfD = FOREST_D;
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)]!;
  const objects: Placement[] = [];
  const blockers: Blocker[] = [];

  // The trail: from the capital's gate (west) to the plains' gate (east), winding.
  const trail: Array<{ x: number; z: number }> = [];
  for (let x = -halfW; x <= halfW + 0.1; x += 10) {
    const k = (x + halfW) / (halfW * 2);
    trail.push({ x, z: Math.sin(x / 31) * 9 * Math.sin(Math.PI * k) + Math.sin(x / 13) * 2 * k });
  }
  const trailZ = (x: number) => {
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1]!;
      const b = trail[i]!;
      if (x <= b.x) return a.z + ((x - a.x) / (b.x - a.x)) * (b.z - a.z);
    }
    return trail[trail.length - 1]!.z;
  };

  const gates = [
    edgeGate("to-aetheria", "aetheria", -1, halfW, trailZ(-halfW), "Back to the capital · Safe Zone"),
    edgeGate("to-plains", "plains", 1, halfW, trailZ(halfW), "The Open Plains · PvP Zone"),
  ];
  for (const g of gates) gateDressing(g, objects, blockers, halfD);

  // Clearings: where monsters gather (and Legends can fight in the open).
  const clearings: Array<{ x: number; z: number; r: number }> = [];
  const camps: SpawnCamp[] = [];
  const camp = (id: string, x: number, z: number, r: number, level: number, kinds: SpawnCamp["kinds"], count: number, respawn = 40) => {
    clearings.push({ x, z, r: r + 2 });
    camps.push({ id, x, z, r, level, kinds, count, respawn });
  };
  // Near the capital: slimes and small creatures.
  camp("f-glade-1", -86, trailZ(-86) + 12, 7, 1, [["moss-slime", 1]], 4, 30);
  camp("f-glade-2", -70, trailZ(-70) - 13, 7, 2, [["moss-slime", 2], ["sporeling", 1]], 4, 30);
  camp("f-glade-3", -52, trailZ(-52) + 15, 8, 3, [["sporeling", 2], ["thicket-fox", 1]], 4, 35);
  camp("f-glade-4", -34, trailZ(-34) - 16, 8, 4, [["thicket-fox", 2], ["moss-slime", 1]], 4, 35);
  // Deeper: wolves and beasts.
  camp("f-den-1", -14, trailZ(-14) + 18, 9, 5, [["timber-wolf", 2], ["thicket-fox", 1]], 4, 40);
  camp("f-den-2", 4, trailZ(4) - 20, 9, 6, [["timber-wolf", 1]], 4, 40);
  camp("f-den-3", 22, trailZ(22) + 21, 9, 7, [["thornback-stag", 1], ["timber-wolf", 2]], 4, 45);
  camp("f-den-4", 40, trailZ(40) + 8, 8, 8, [["timber-wolf", 2], ["thornback-stag", 1]], 4, 45);
  camp("f-den-5", 86, trailZ(86) + 17, 9, 10, [["thornback-stag", 1], ["timber-wolf", 1]], 4, 50);
  // The Hollow: the darkest part, where the dead walk.
  camp("f-hollow-1", HOLLOW.x - 14, HOLLOW.z + 4, 8, 10, [["barrow-thrall", 2], ["duskwing", 1]], 4, 50);
  camp("f-hollow-2", HOLLOW.x + 6, HOLLOW.z - 6, 9, 11, [["barrow-thrall", 1], ["barrow-archer", 1], ["hollow-wraith", 1]], 5, 55);
  camp("f-hollow-3", HOLLOW.x + 22, HOLLOW.z + 12, 8, 12, [["barrow-knight", 1], ["hollow-wraith", 1], ["barrow-archer", 1]], 4, 60);
  // House plots: along the trail, out of the camps and away from the gates and the hunters' camp.
  const plots = trailPlots("forest", trailZ, -halfW + 14, halfW - 14, [
    ...clearings,
    ...gates.map((g) => ({ x: g.stand.x, z: g.stand.z, r: 8 })),
    { x: -6, z: trailZ(-6) + 7, r: 5 },
    { x: HOLLOW.x, z: HOLLOW.z, r: HOLLOW.r * 0.6 },
  ], halfD);
  for (const p of plots) clearings.push({ x: p.x, z: p.z, r: p.r + 2 });

  const open = (x: number, z: number, pad: number) =>
    distanceToTrail(trail, x, z) > 3.6 + pad &&
    clearings.every((c) => Math.hypot(x - c.x, z - c.z) > c.r + pad) &&
    gates.every((g) => Math.hypot(x - g.stand.x, z - g.stand.z) > 9 + pad);

  // Trees: denser deeper in, dead ones in the Hollow. Solid trunks.
  const layout0 = { trail, halfW };
  const placed: Array<{ x: number; z: number }> = [];
  const spaced = (x: number, z: number, gap: number) => placed.every((p) => (p.x - x) ** 2 + (p.z - z) ** 2 > gap * gap);
  for (let i = 0; i < 9000 && placed.length < 760; i++) {
    const x = -halfW - 6 + rand() * (halfW * 2 + 12);
    const z = -halfD - 6 + rand() * (halfD * 2 + 12);
    const dark = forestDarkness(layout0, x, z);
    const gap = 5.4 - dark * 2.2;
    if (!open(x, z, 1) || !spaced(x, z, gap)) continue;
    placed.push({ x, z });
    const hollow = Math.hypot(x - HOLLOW.x, z - HOLLOW.z) < HOLLOW.r * 0.85;
    const model = hollow && rand() < 0.7 ? pick(TREES_DEAD) : dark > 0.45 && rand() < 0.65 ? pick(TREES_DARK) : pick(TREES_LIGHT);
    const s = FOREST_SCALE * (0.85 + rand() * 0.4) * (model.startsWith("Tree_Bare") ? 1.5 : 1);
    objects.push({ model, x, z, rotY: rand() * Math.PI * 2, scale: s });
    blockers.push({ x, z, r: model.startsWith("Tree_Bare") ? 0.45 : 0.62, h: 6 });
  }
  // Undergrowth: bushes and rocks (big rocks are solid), grass tufts.
  for (let i = 0; i < 520; i++) {
    const x = -halfW + rand() * halfW * 2;
    const z = -halfD + rand() * halfD * 2;
    if (distanceToTrail(trail, x, z) < 2.6) continue;
    const roll = rand();
    if (inPlot(plots, x, z, 1)) continue;
    if (roll < 0.45) objects.push({ model: pick(BUSHES), x, z, rotY: rand() * 6.28, scale: FOREST_SCALE * (2.2 + rand() * 1.4) });
    else if (roll < 0.62) {
      if (!open(x, z, 0)) continue;
      const s = FOREST_SCALE * (0.8 + rand() * 1.4);
      objects.push({ model: pick(ROCKS), x, z, rotY: rand() * 6.28, scale: s });
      if (s > FOREST_SCALE * 1.4) blockers.push({ x, z, r: 0.42 * s, h: 0.5 * s });
    } else objects.push({ model: pick(GRASS), x, z, rotY: rand() * 6.28, scale: FOREST_SCALE * (1 + rand() * 0.6) });
  }
  // A hunters' camp at the forest's heart: tents and lumber (they burn).
  {
    const cx = -6;
    const cz = trailZ(-6) + 7;
    objects.push({ model: "tent", x: cx, z: cz + 2, rotY: Math.PI, scale: HEX_SCALE });
    objects.push({ model: "resource_lumber", x: cx + 4, z: cz, rotY: 0.6, scale: HEX_SCALE });
    objects.push({ model: "barrel", x: cx - 3.5, z: cz + 0.5, rotY: 0, scale: HEX_SCALE });
    blockers.push({ x: cx, z: cz + 2, r: 1.4, h: 2.4 }, { x: cx + 4, z: cz, r: 1, h: 1 }, { x: cx - 3.5, z: cz + 0.5, r: 0.45, h: 1 });
  }
  // The rim: a wall of old trees and hills beyond the walkable edge.
  for (let x = -halfW - 12; x <= halfW + 12; x += 7) {
    for (const side of [-1, 1]) {
      const z = side * (halfD + 5 + rand() * 6);
      objects.push({ model: pick(rand() < 0.5 ? TREES_DARK : TREES_LIGHT), x: x + rand() * 3, z, rotY: rand() * 6.28, scale: FOREST_SCALE * 1.2 });
      if (rand() < 0.4) objects.push({ model: pick(["hills_A_trees", "hills_B_trees", "mountain_A_grass_trees"]), x, z: side * (halfD + 18), rotY: rand() * 6.28, scale: HEX_SCALE });
    }
  }
  for (const side of [-1, 1]) {
    for (let z = -halfD - 10; z <= halfD + 10; z += 8) {
      if (gates.some((g) => Math.sign(g.x) === side && Math.abs(z - g.z) < 9)) continue;
      objects.push({ model: pick(TREES_DARK), x: side * (halfW + 5 + rand() * 4), z, rotY: rand() * 6.28, scale: FOREST_SCALE * 1.2 });
    }
  }
  const ground = hexGround(halfW, halfD, 30, rand);
  return finish(
    {
      zone: "forest",
      name: "The Old Forest",
      tagline: "Beyond the capital's south-east gate · PvP Zone · deeper is darker",
      halfW,
      halfD,
      ground,
      objects,
      blockers,
      gates,
      camps,
      trail,
      landing: null,
      levels: [1, 12],
      plots,
    },
    (x, z) => (distanceToTrail(trail, x, z) < 2.4 ? FUEL.none : forestDarkness(layout0, x, z) > 0.25 ? FUEL.trees : FUEL.brush),
  );
}

/* ---------- The Open Plains ---------- */

const PLAINS_W = 180;
const PLAINS_D = 62;
/** The Old Battlefield: ruins at the far end, where the dead of a forgotten war rise. */
export const BATTLEFIELD = { x: 142, z: 6, r: 32 } as const;
/** The Scorched Rise: open ground where the dragon lands. */
export const DRAGON_LANDING = { x: 70, z: -4, r: 26 } as const;

function buildPlains(): WildsLayout {
  const rand = rng(53);
  const halfW = PLAINS_W;
  const halfD = PLAINS_D;
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)]!;
  const objects: Placement[] = [];
  const blockers: Blocker[] = [];
  const trail: Array<{ x: number; z: number }> = [];
  for (let x = -halfW; x <= halfW + 0.1; x += 15) trail.push({ x, z: Math.sin(x / 47) * 14 });
  const gates = [edgeGate("to-forest", "forest", -1, halfW, trail[0]!.z, "The Old Forest · PvP Zone")];
  for (const g of gates) gateDressing(g, objects, blockers, halfD);

  const camps: SpawnCamp[] = [];
  const keepClear: Array<{ x: number; z: number; r: number }> = [{ ...DRAGON_LANDING }];
  const camp = (id: string, x: number, z: number, r: number, level: number, kinds: SpawnCamp["kinds"], count: number, respawn = 45) => {
    keepClear.push({ x, z, r: r + 1 });
    camps.push({ id, x, z, r, level, kinds, count, respawn });
  };
  camp("p-meadow-1", -150, 26, 10, 12, [["meadow-slime", 2], ["stingwing", 1]], 5);
  camp("p-meadow-2", -128, -30, 10, 13, [["stingwing", 2], ["meadow-slime", 1]], 5);
  camp("p-marsh-1", -96, 34, 10, 14, [["marsh-toad", 2], ["stingwing", 1]], 4);
  camp("p-herd-1", -70, -24, 12, 15, [["plains-aurochs", 1], ["stingwing", 1]], 4);
  camp("p-herd-2", -40, 30, 12, 16, [["plains-aurochs", 1]], 3, 55);
  camp("p-pack-1", -14, -34, 11, 17, [["grass-raptor", 2], ["dusk-wolf", 1]], 4);
  camp("p-marsh-2", 6, 36, 10, 18, [["marsh-toad", 2], ["grass-raptor", 1]], 4);
  camp("p-pack-2", 30, -40, 11, 19, [["dusk-wolf", 2], ["grass-raptor", 1]], 5);
  camp("p-herd-3", 104, 40, 12, 21, [["plains-aurochs", 1], ["grass-raptor", 1]], 4, 55);
  camp("p-pack-3", 106, -40, 11, 22, [["grass-raptor", 2], ["dusk-wolf", 2]], 5);
  // The Old Battlefield.
  camp("p-battle-1", BATTLEFIELD.x - 16, BATTLEFIELD.z - 10, 9, 23, [["barrow-thrall", 2], ["barrow-archer", 1]], 5, 50);
  camp("p-battle-2", BATTLEFIELD.x + 4, BATTLEFIELD.z + 12, 9, 24, [["barrow-knight", 1], ["battlefield-shade", 1], ["barrow-archer", 1]], 5, 55);
  camp("p-battle-3", BATTLEFIELD.x + 22, BATTLEFIELD.z - 8, 8, 26, [["barrow-knight", 1], ["battlefield-shade", 2]], 4, 60);
  const trailZ = (x: number) => Math.sin(x / 47) * 14;
  const oldCamps = [
    { x: -110, z: trail[5]!.z - 9, r: 6 },
    { x: -20, z: -10, r: 6 },
    { x: 42, z: 20, r: 6 },
  ];
  const plots = trailPlots("plains", trailZ, -halfW + 16, BATTLEFIELD.x - BATTLEFIELD.r - 8, [
    ...keepClear,
    ...oldCamps,
    ...gates.map((g) => ({ x: g.stand.x, z: g.stand.z, r: 9 })),
  ], halfD);
  for (const p of plots) keepClear.push({ x: p.x, z: p.z, r: p.r + 2 });

  const free = (x: number, z: number, pad: number) =>
    distanceToTrail(trail, x, z) > 3 + pad &&
    keepClear.every((c) => Math.hypot(x - c.x, z - c.z) > c.r + pad) &&
    gates.every((g) => Math.hypot(x - g.stand.x, z - g.stand.z) > 10 + pad);

  // Wide and open: lone trees and copses, rocks, a few hills, field walls, grass everywhere.
  for (let i = 0; i < 200; i++) {
    const x = -halfW + rand() * halfW * 2;
    const z = -halfD + rand() * halfD * 2;
    if (!free(x, z, 2)) continue;
    const roll = rand();
    if (roll < 0.34) {
      objects.push({ model: pick(["tree_single_A", "tree_single_B"]), x, z, rotY: rand() * 6.28, scale: HEX_SCALE });
      blockers.push({ x, z, r: 0.22 * HEX_SCALE, h: 1.0 * HEX_SCALE });
    } else if (roll < 0.52) {
      objects.push({ model: pick(TREES_LIGHT), x, z, rotY: rand() * 6.28, scale: FOREST_SCALE * (0.9 + rand() * 0.3) });
      blockers.push({ x, z, r: 0.62, h: 6 });
    } else if (roll < 0.7) {
      const model = pick(["rock_single_A", "rock_single_B", "rock_single_C", "rock_single_D", "rock_single_E"]);
      objects.push({ model, x, z, rotY: rand() * 6.28, scale: HEX_SCALE });
      blockers.push({ x, z, r: 0.25 * HEX_SCALE, h: 0.3 * HEX_SCALE });
    } else if (roll < 0.78) {
      objects.push({ model: pick(["hill_single_A", "hill_single_B", "hill_single_C"]), x, z, rotY: rand() * 6.28, scale: HEX_SCALE });
      blockers.push({ x, z, r: 0.55 * HEX_SCALE, h: 0.5 * HEX_SCALE });
    } else {
      // A run of old field wall.
      const a = rand() * Math.PI;
      for (let k = 0; k < 3 + Math.floor(rand() * 4); k++) {
        const fx = x + Math.cos(a) * k * HEX_SCALE * 1.0;
        const fz = z - Math.sin(a) * k * HEX_SCALE * 1.0;
        if (!free(fx, fz, 0)) break;
        objects.push({ model: "fence_stone_straight", x: fx, z: fz, rotY: a, scale: HEX_SCALE });
        blockers.push({ x: fx, z: fz, r: 0.6, h: 0.6 });
      }
    }
  }
  for (let i = 0; i < 700; i++) {
    const x = -halfW + rand() * halfW * 2;
    const z = -halfD + rand() * halfD * 2;
    if (distanceToTrail(trail, x, z) < 2) continue;
    objects.push({ model: pick(GRASS), x, z, rotY: rand() * 6.28, scale: FOREST_SCALE * (1.1 + rand() * 0.8) });
    if (rand() < 0.08 && !inPlot(plots, x + 1, z, 1)) objects.push({ model: pick(BUSHES), x: x + 1, z, rotY: rand() * 6.28, scale: FOREST_SCALE * 2.6 });
  }
  // Abandoned camps along the trail: tents, carts and stores (they burn).
  for (const [cx, cz] of [
    [-110, trail[5]!.z - 9],
    [-20, -10],
    [42, 20],
  ] as const) {
    objects.push({ model: "tent", x: cx, z: cz, rotY: rand() * 6.28, scale: HEX_SCALE });
    objects.push({ model: "wheelbarrow", x: cx + 4, z: cz + 2, rotY: rand() * 6.28, scale: HEX_SCALE });
    objects.push({ model: "sack", x: cx - 3, z: cz + 1.5, rotY: 0, scale: HEX_SCALE });
    objects.push({ model: "crate_A_big", x: cx - 2, z: cz - 3, rotY: 0.3, scale: HEX_SCALE });
    objects.push({ model: "flag_red", x: cx + 2.5, z: cz - 2.5, rotY: 0, scale: HEX_SCALE });
    blockers.push({ x: cx, z: cz, r: 1.4, h: 2.4 }, { x: cx + 4, z: cz + 2, r: 0.8, h: 1 }, { x: cx - 2, z: cz - 3, r: 0.8, h: 1.2 });
  }
  // The Old Battlefield: broken walls and a ruined gate.
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rand() * 0.3;
    const d = BATTLEFIELD.r * (0.75 + rand() * 0.35);
    const x = BATTLEFIELD.x + Math.cos(a) * d;
    const z = BATTLEFIELD.z + Math.sin(a) * d * 0.7;
    if (Math.abs(z) > halfD - 3 || x > halfW - 3) continue;
    if (rand() < 0.35) continue; // gaps in the old walls
    const model = rand() < 0.25 ? "wall_corner_A_outside" : "wall_straight";
    objects.push({ model, x, z, rotY: a + Math.PI / 2, scale: HEX_SCALE * 0.8 });
    blockers.push({ x, z, r: 0.75 * HEX_SCALE * 0.8, h: 1.2 * HEX_SCALE * 0.8 });
  }
  objects.push({ model: "wall_straight_gate", x: BATTLEFIELD.x - BATTLEFIELD.r * 0.8, z: BATTLEFIELD.z, rotY: Math.PI / 2, scale: HEX_SCALE * 0.8 });
  // The rim: hills and mountains around the plains.
  for (let x = -halfW - 20; x <= halfW + 20; x += 2 * HEX_SCALE) {
    for (const side of [-1, 1]) {
      objects.push({ model: pick(["hills_A", "hills_B", "hills_C", "hills_A_trees", "hills_B_trees"]), x: x + rand() * 3, z: side * (halfD + 6), rotY: Math.floor(rand() * 6) * (Math.PI / 3), scale: HEX_SCALE });
      objects.push({ model: pick(["mountain_A_grass", "mountain_B_grass", "mountain_C_grass", "mountain_A_grass_trees", "mountain_B_grass_trees"]), x, z: side * (halfD + 6 + ROW * 1.6), rotY: Math.floor(rand() * 6) * (Math.PI / 3), scale: HEX_SCALE });
    }
  }
  for (const side of [-1, 1]) {
    for (let z = -halfD - 8; z <= halfD + 8; z += 2 * HEX_SCALE) {
      if (side < 0 && Math.abs(z - gates[0]!.z) < 10) continue;
      objects.push({ model: pick(["hills_A_trees", "hills_B_trees", "mountain_A_grass_trees"]), x: side * (halfW + 7), z, rotY: Math.floor(rand() * 6) * (Math.PI / 3), scale: HEX_SCALE });
    }
  }
  const ground = hexGround(halfW, halfD, 36, rand);
  return finish(
    {
      zone: "plains",
      name: "The Open Plains",
      tagline: "Beyond the Old Forest · PvP Zone · wide skies, the Old Battlefield at the far end",
      halfW,
      halfD,
      ground,
      objects,
      blockers,
      gates,
      camps,
      trail,
      landing: { ...DRAGON_LANDING },
      levels: [12, 26],
      plots,
    },
    (x, z) => (distanceToTrail(trail, x, z) < 2 ? FUEL.none : Math.hypot(x - BATTLEFIELD.x, z - BATTLEFIELD.z) < BATTLEFIELD.r * 0.5 ? FUEL.none : FUEL.grass),
  );
}

/* ---------- Planet Arcadia (canon "Galactic Map") ---------- */
//
// Canon: "Arcadia, the fairy kingdom, houses fairytale races like elves,
// fairies, and giants. The planet has great mana aptitude but it is evenly
// diffused, allowing other races to survive in it. Just do not get close to
// the world trees if you are not of their race or strong enough." Reached by
// the capital's Portal Gate. The glade, camps, levels and the World Tree's
// warden are placeholders (docs/decisions.md → "Planet Arcadia").

const ARCADIA_W = 150;
const ARCADIA_D = 56;
/** The World Tree, near the far end: its wardens punish the unready. */
export const WORLD_TREE = { x: 104, z: 0, r: 16 } as const;

function buildArcadia(): WildsLayout {
  const rand = rng(97);
  const halfW = ARCADIA_W;
  const halfD = ARCADIA_D;
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)]!;
  const objects: Placement[] = [];
  const blockers: Blocker[] = [];
  const trailZ = (x: number) => Math.sin(x / 31) * 16 + Math.sin(x / 13) * 3;
  const trail: Array<{ x: number; z: number }> = [];
  for (let x = -halfW; x <= WORLD_TREE.x - WORLD_TREE.r - 4; x += 10) trail.push({ x, z: trailZ(x) });
  trail.push({ x: WORLD_TREE.x - WORLD_TREE.r - 2, z: 0 });
  const gates = [edgeGate("to-aetheria", "aetheria", -1, halfW, trailZ(-halfW), "Portal Gate · back to Aetheria")];
  for (const g of gates) gateDressing(g, objects, blockers, halfD);

  const camps: SpawnCamp[] = [];
  const keepClear: Array<{ x: number; z: number; r: number }> = [{ x: WORLD_TREE.x, z: WORLD_TREE.z, r: WORLD_TREE.r }];
  const camp = (id: string, x: number, z: number, r: number, level: number, kinds: SpawnCamp["kinds"], count: number, respawn = 45) => {
    keepClear.push({ x, z, r: r + 1 });
    camps.push({ id, x, z, r, level, kinds, count, respawn });
  };
  camp("a-glade-1", -110, 28, 10, 20, [["glimmer-wisp", 2], ["bloom-sprite", 1]], 5);
  camp("a-glade-2", -84, -30, 11, 22, [["thornback-stag", 1], ["glimmer-wisp", 1]], 4);
  camp("a-ring-1", -40, 32, 10, 24, [["bloom-sprite", 2], ["glimmer-wisp", 1]], 5);
  camp("a-pack-1", -6, -34, 11, 27, [["moonhound", 2], ["thornback-stag", 1]], 5);
  camp("a-stones-1", 36, 34, 11, 30, [["grove-golem", 1], ["bloom-sprite", 2]], 4, 55);
  camp("a-pack-2", 56, -36, 11, 33, [["moonhound", 3]], 5);
  camp("a-stones-2", 76, 30, 10, 36, [["grove-golem", 1], ["moonhound", 1]], 4, 60);
  // Canon: don't go near the world trees unless strong enough.
  camp("a-world-tree", WORLD_TREE.x, WORLD_TREE.z, WORLD_TREE.r - 3, 42, [["tree-warden", 1], ["glimmer-wisp", 2]], 4, 90);

  const free = (x: number, z: number, pad: number) =>
    distanceToTrail(trail, x, z) > 3 + pad &&
    keepClear.every((c) => Math.hypot(x - c.x, z - c.z) > c.r + pad) &&
    gates.every((g) => Math.hypot(x - g.stand.x, z - g.stand.z) > 10 + pad);

  // A fairy-tale glade: blossoming copses, mossy stones, standing-stone rings.
  for (let i = 0; i < 260; i++) {
    const x = -halfW + rand() * halfW * 2;
    const z = -halfD + rand() * halfD * 2;
    if (!free(x, z, 2)) continue;
    const roll = rand();
    if (roll < 0.55) {
      objects.push({ model: pick(TREES_LIGHT), x, z, rotY: rand() * 6.28, scale: FOREST_SCALE * (1.05 + rand() * 0.45) });
      blockers.push({ x, z, r: 0.65, h: 7 });
    } else if (roll < 0.75) {
      objects.push({ model: pick(BUSHES), x, z, rotY: rand() * 6.28, scale: FOREST_SCALE * (2.2 + rand()) });
    } else if (roll < 0.9) {
      const model = pick(["rock_single_A", "rock_single_B", "rock_single_C", "rock_single_D", "rock_single_E"]);
      objects.push({ model, x, z, rotY: rand() * 6.28, scale: HEX_SCALE * (0.9 + rand() * 0.5) });
      blockers.push({ x, z, r: 0.3 * HEX_SCALE, h: 0.4 * HEX_SCALE });
    } else {
      // A ring of standing stones.
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const sx = x + Math.cos(a) * 3.2;
        const sz = z + Math.sin(a) * 3.2;
        if (!free(sx, sz, 0)) continue;
        objects.push({ model: "rock_single_E", x: sx, z: sz, rotY: a, scale: HEX_SCALE * 1.3 });
        blockers.push({ x: sx, z: sz, r: 0.35 * HEX_SCALE, h: 0.8 * HEX_SCALE });
      }
    }
  }
  for (let i = 0; i < 900; i++) {
    const x = -halfW + rand() * halfW * 2;
    const z = -halfD + rand() * halfD * 2;
    if (distanceToTrail(trail, x, z) < 2) continue;
    objects.push({ model: pick(GRASS), x, z, rotY: rand() * 6.28, scale: FOREST_SCALE * (1.3 + rand() * 0.9) });
  }
  // The World Tree: one vast tree, its crown far above the glade, and a ring of old trees around it.
  objects.push({ model: "Tree_1_A", x: WORLD_TREE.x, z: WORLD_TREE.z, rotY: 0.6, scale: FOREST_SCALE * 6.5 });
  blockers.push({ x: WORLD_TREE.x, z: WORLD_TREE.z, r: 3.6, h: 40 });
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const x = WORLD_TREE.x + Math.cos(a) * (WORLD_TREE.r + 2);
    const z = WORLD_TREE.z + Math.sin(a) * (WORLD_TREE.r + 2) * 0.85;
    if (Math.abs(z) > halfD - 3 || x > halfW - 3 || (Math.abs(a - Math.PI) < 0.45)) continue; // the way in faces the trail
    objects.push({ model: pick(TREES_LIGHT), x, z, rotY: a, scale: FOREST_SCALE * 1.9 });
    blockers.push({ x, z, r: 0.9, h: 10 });
  }
  // The rim: tall old trees all round.
  for (let x = -halfW - 12; x <= halfW + 12; x += 6) {
    for (const side of [-1, 1]) {
      objects.push({ model: pick(TREES_LIGHT), x: x + rand() * 3, z: side * (halfD + 4 + rand() * 4), rotY: rand() * 6.28, scale: FOREST_SCALE * 1.5 });
    }
  }
  for (const side of [-1, 1]) {
    for (let z = -halfD - 6; z <= halfD + 6; z += 6) {
      if (side < 0 && Math.abs(z - gates[0]!.z) < 10) continue;
      objects.push({ model: pick(TREES_LIGHT), x: side * (halfW + 5 + rand() * 3), z, rotY: rand() * 6.28, scale: FOREST_SCALE * 1.5 });
    }
  }
  const ground = hexGround(halfW, halfD, 30, rand);
  return finish(
    {
      zone: "arcadia",
      name: "Planet Arcadia · the Fairy Glades",
      tagline: "The fairy kingdom · mana everywhere, evenly spread · stay away from the World Tree unless you are strong enough",
      halfW,
      halfD,
      ground,
      objects,
      blockers,
      gates,
      camps,
      trail,
      landing: null,
      levels: [20, 42],
      plots: [],
    },
    (x, z) => (distanceToTrail(trail, x, z) < 2 || Math.hypot(x - WORLD_TREE.x, z - WORLD_TREE.z) < WORLD_TREE.r + 4 ? FUEL.none : FUEL.grass),
  );
}

/* ---------- Shared access ---------- */

const built = new Map<WildsZoneId, WildsLayout>();
/** A zone's layout, built once (the same for everyone). */
export function wildsLayout(zone: WildsZoneId): WildsLayout {
  let l = built.get(zone);
  if (!l) built.set(zone, (l = zone === "forest" ? buildForest() : zone === "plains" ? buildPlains() : buildArcadia()));
  return l;
}

/** True if a Legend (or monster) of `radius` can stand at (x, z). */
export function wildsWalkable(layout: WildsLayout, x: number, z: number, radius = 0.35): boolean {
  if (Math.abs(x) > layout.halfW - radius || Math.abs(z) > layout.halfD - radius) return false;
  const list = layout.grid.get(`${Math.floor(x / 8)},${Math.floor(z / 8)}`);
  if (!list) return true;
  for (const b of list) {
    const dx = x - b.x;
    const dz = z - b.z;
    if (dx * dx + dz * dz < (b.r + radius) * (b.r + radius)) return false;
  }
  return true;
}

/** The gate a Legend standing at (x, z) can use, if any. */
export function gateAt(layout: WildsLayout, x: number, z: number): WildsGate | null {
  return layout.gates.find((g) => Math.hypot(x - g.stand.x, z - g.stand.z) <= g.reach) ?? null;
}

/** The arrival spot when coming through the gate that leads back to `from`. */
export function arrivalFrom(layout: WildsLayout, from: GateTarget): { x: number; z: number; rotY: number } {
  const g = layout.gates.find((x) => x.to === from) ?? layout.gates[0]!;
  return { ...g.stand };
}

/** Fire grid cell index at (x, z), or -1 outside the grid. */
export function fireCellAt(layout: WildsLayout, x: number, z: number): number {
  const c = Math.floor((x + layout.halfW) / FIRE_CELL);
  const r = Math.floor((z + layout.halfD) / FIRE_CELL);
  return c < 0 || r < 0 || c >= layout.cols || r >= layout.rows ? -1 : r * layout.cols + c;
}

/** Centre of a fire cell. */
export function fireCellCentre(layout: WildsLayout, i: number): { x: number; z: number } {
  const c = i % layout.cols;
  const r = Math.floor(i / layout.cols);
  return { x: -layout.halfW + (c + 0.5) * FIRE_CELL, z: -layout.halfD + (r + 0.5) * FIRE_CELL };
}

/** The capital's gate to the Old Forest (townLayout.ts places it). */
export const CAPITAL_FOREST_GATE_LABEL = "The Old Forest · PvP Zone";
