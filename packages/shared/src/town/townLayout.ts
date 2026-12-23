// Aetheria's capital laid out on the KayKit Medieval Hexagon grid.
// Pure data (no three.js): the 3D town, collisions and labels all read this.
//
// Grid: pointy-top hexes in axial coordinates (q, r). North is -Z.
// Edge/neighbour directions, counter-clockwise from east:
//   0 E (1,0)   1 NE (1,-1)   2 NW (0,-1)   3 W (-1,0)   4 SW (-1,1)   5 SE (0,1)
//
// Canon placements (docs/canon.md → Notable Places on Aetheria):
//   Central District  → Swordmaster's Guild (Zodiac Paragon Kaelan)
//   Southern District → Archer's Lodge (Elemental Sovereign Seraphina)
//   Eastern District  → Mage Tower (Astral Transmuter Thalorin)
//   Northern District → Grand Library of Knowledge
// Canon gives no location for the Church (High Priestess Lyanna), the Combat
// Training Ground (Commander Rorik), the Transformation Sage or the market;
// their spots here are layout choices (docs/decisions.md). The Red Room is
// "not openly advertised": its marker shows only to Legends allowed in.

import { WORLD_BOARDS, type BoardId } from "../leaderboards";
import { INTERACT_RADIUS, type NpcId } from "../economy";
import { makePlot, type Plot } from "../housing/plots";
import roadTiles from "./roadTiles.json";

/** Pack units → metres. The pack is miniature; ×4.5 makes doors fit the Legends. */
export const TOWN_SCALE = 4.5;
/** Hex width across flat sides, in metres. */
export const HEX_W = 2 * TOWN_SCALE;
const ROW = HEX_W * (Math.sqrt(3) / 2);

/** Hex rings: 0–5 is the walkable town, 6 is hills and woods, 7 is the mountain border. */
export const TOWN_RADIUS = 7;
export const WALK_RADIUS = 5;

export type Axial = readonly [q: number, r: number];
export const DIRS: readonly Axial[] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

export const hexKey = ([q, r]: Axial) => `${q},${r}`;
export const hexDistance = ([q, r]: Axial) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
export const neighbour = ([q, r]: Axial, dir: number): Axial => [q + DIRS[dir]![0], r + DIRS[dir]![1]];

export function hexToWorld([q, r]: Axial): [x: number, z: number] {
  return [HEX_W * (q + r / 2), ROW * r];
}

export function worldToHex(x: number, z: number): Axial {
  const r = z / ROW;
  const q = x / HEX_W - r / 2;
  // Cube rounding.
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return [rq, rr];
}

function directionTo(from: Axial, to: Axial): number {
  const dir = DIRS.findIndex(([dq, dr]) => from[0] + dq === to[0] && from[1] + dr === to[1]);
  if (dir < 0) throw new Error(`${hexKey(from)} and ${hexKey(to)} are not neighbours`);
  return dir;
}

/** Y rotation that turns a pack model (front = +Z) to face hex edge `dir`. */
function faceEdge(dir: number): number {
  const a = (dir * Math.PI) / 3;
  return Math.atan2(Math.cos(a), -Math.sin(a));
}

function ring(radius: number): Axial[] {
  if (radius === 0) return [[0, 0]];
  const out: Axial[] = [];
  let h: Axial = [DIRS[4]![0] * radius, DIRS[4]![1] * radius];
  for (let side = 0; side < 6; side++) {
    for (let step = 0; step < radius; step++) {
      out.push(h);
      h = neighbour(h, side);
    }
  }
  return out;
}

/* ---------- Output types ---------- */

export interface Placement {
  /** Root node name in town.glb. */
  model: string;
  x: number;
  z: number;
  rotY: number;
  y?: number;
  /** Extra uniform scale on top of TOWN_SCALE. */
  scale?: number;
}

export interface Landmark {
  id: string;
  name: string;
  subtitle?: string;
  x: number;
  z: number;
  /** Label height above the ground, metres. */
  labelY: number;
  /** Shown only to Legends allowed in (the Red Room, redRoom.ts). */
  secret?: true;
}

/** A solid circle on the ground: Legends can't walk (or jump) through it. */
export interface Blocker {
  x: number;
  z: number;
  r: number;
  /** Height in metres, for the camera (it stops short of anything taller than its line of sight). 0 = ignored by the camera. */
  h: number;
}

/** Where a Denizen (economy.ts NPCS) stands, facing rotY. */
export interface NpcStand {
  id: NpcId;
  x: number;
  z: number;
  rotY: number;
}

export interface TownLayout {
  /** The residential district's thirty house plots (housing/plots.ts). */
  plots: Plot[];
  /** Walkable hexes beyond the town's rings: the road out to the district, and the district itself. */
  walkHexes: ReadonlySet<string>;
  tiles: Placement[];
  objects: Placement[];
  landmarks: Landmark[];
  blockers: Blocker[];
  npcs: NpcStand[];
  spawn: { x: number; z: number; rotY: number };
  /** The Portal Gate to Planet Terra (canon: travel between planets is by Portal Gate). */
  portal: PortalGate;
  /** The capital's south-east gate, out to the Old Forest (the wilds: a PvP zone). */
  forestGate: PortalGate;
  /** The Enforcers' Bureau post by the Forest Gate: the bounty board, and where a Redemption Fee is paid (canon). */
  bureau: PortalGate;
  /** The Guild Hall's registry desk: charters are opened and registered here (guilds.ts). */
  guildHall: PortalGate;
  /** Street lanterns and wall torches: lit from dusk to dawn. */
  lamps: Lamp[];
  /** Benches along the roads and around the plaza (two seats each). */
  benches: Bench[];
  /** Every place a Legend can sit, by id. */
  seats: Seat[];
}

/** A wooden bench: its middle, and the way its seats face. */
export interface Bench {
  id: string;
  x: number;
  z: number;
  rotY: number;
}

/**
 * A place to sit. (x, z) is where the Legend's feet go while seated (the
 * seat itself is a little behind them), facing `rotY`; (standX, standZ) is a
 * clear spot just in front, where they stand up to.
 */
export interface Seat {
  id: string;
  benchId: string;
  x: number;
  z: number;
  rotY: number;
  standX: number;
  standZ: number;
}

/**
 * Bench size in metres. The seat height matches the pack's sitting clip
 * (Sit_Chair_Idle) at the Legends' scale; a seated Legend's feet are
 * `feetAhead` in front of the seat's middle.
 */
export const BENCH = { length: 1.5, depth: 0.38, seatHeight: 0.28, seatOffset: 0.38, feetAhead: 0.27, standAhead: 0.5 } as const;

/** A light in the capital. Lanterns stand on posts by the roads; torches hang on walls at height `y`. */
export interface Lamp {
  kind: "lantern" | "torch";
  x: number;
  z: number;
  /** Torches: height of the flame. */
  y?: number;
  /** Torches: the way the wall faces. */
  rotY?: number;
}

/** A lantern post's footprint (solid, like a small post). */
export const LAMP_RADIUS = 0.18;

export interface PortalGate {
  /** Centre of the gate, and the way its face points. */
  x: number;
  z: number;
  rotY: number;
  /** Where Legends stand to use it, and where they arrive back from Terra (facing away from the gate). */
  stand: { x: number; z: number; rotY: number };
}

/* ---------- Roads ---------- */

const ROAD_EDGES = Object.fromEntries(Object.entries(roadTiles).filter(([k]) => k.startsWith("hex_road_"))) as Record<string, number[]>;

/** Picks the road tile + rotation (in 60° steps) whose edges match `mask` exactly. */
export function roadTileFor(mask: ReadonlySet<number>): { model: string; steps: number } | null {
  for (const [model, edges] of Object.entries(ROAD_EDGES)) {
    if (edges.length !== mask.size) continue;
    for (let k = 0; k < 6; k++) {
      if (edges.every((e) => mask.has((e + k) % 6))) return { model, steps: k };
    }
  }
  return null;
}

/* ---------- The capital ---------- */

/** Seeded random so the town is the same for everyone. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface Site {
  hex: Axial;
  model: string;
  /** Neighbour hex the front door faces (usually a road). */
  faces: Axial;
  /** Collision radius in pack units (scaled by TOWN_SCALE). */
  footprint: number;
  /** Roof height in pack units, for camera collision (landmarks use their label height). */
  height?: number;
  landmark?: Omit<Landmark, "x" | "z" | "labelY"> & { height: number };
  /** Extra models around the building: [model, offset along front (pack units), offset sideways, turn]. */
  dressing?: Array<[model: string, forward: number, side: number, turn?: number]>;
  /** A Denizen standing in front of the door, `forward` pack units out. */
  npc?: { id: NpcId; forward: number };
}

export function buildTown(): TownLayout {
  const S = TOWN_SCALE;
  const tiles: Placement[] = [];
  const objects: Placement[] = [];
  const landmarks: Landmark[] = [];
  const blockers: Blocker[] = [];
  const npcs: NpcStand[] = [];
  const used = new Set<string>();
  /** NPCs are solid, like a small post. */
  const NPC_RADIUS = 0.4;

  /* Roads: avenues from the plaza to each district, plus a ring road. */
  const connections = new Map<string, Set<number>>();
  const link = (a: Axial, b: Axial) => {
    const d = directionTo(a, b);
    if (!connections.has(hexKey(a))) connections.set(hexKey(a), new Set());
    if (!connections.has(hexKey(b))) connections.set(hexKey(b), new Set());
    connections.get(hexKey(a))!.add(d);
    connections.get(hexKey(b))!.add((d + 3) % 6);
  };
  const path = (hexes: Axial[]) => hexes.slice(1).forEach((h, i) => link(hexes[i]!, h));

  const PLAZA: Axial = [0, 0];
  const PORTAL_HEX: Axial = [-3, 1];
  const NORTH: Axial = [2, -4]; // Grand Library
  const EAST: Axial = [4, 0]; // Mage Tower
  const SOUTH: Axial = [-2, 4]; // Archer's Lodge
  const WEST: Axial = [-4, 0]; // Market
  /** The capital's south-east gate, where the road leaves for the Old Forest (the wilds). */
  const FOREST_GATE_HEX: Axial = [0, 5];
  // Avenues run from the plaza and stop one hex short of each landmark, which sits at the road's end.
  // North and south zigzag (NW/NE, SE/SW) because pointy-top hexes have no due-north edge.
  path([PLAZA, [0, -1], [1, -2], [1, -3]]); // → Grand Library
  path([PLAZA, [1, 0], [2, 0], [3, 0]]); // → Mage Tower
  path([PLAZA, [0, 1], [-1, 2], [-1, 3]]); // → Archer's Lodge
  path([PLAZA, [-1, 0], [-2, 0], [-3, 0]]); // → Market
  const ringRoad = ring(2);
  path([...ringRoad, ringRoad[0]!]);
  // Out of town: from the ring road through the south-east gate, on through the hills.
  path([[0, 2], [0, 3], [0, 4], FOREST_GATE_HEX, [0, 6], [0, 7]]);
  // The residential district (housing): beyond the eastern hills, through a road cut past the Mage Tower.
  // Two streets run east, joined at the west end; the corridor meets them there.
  path([[3, 0], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1]]);
  const STREET_1: Axial[] = Array.from({ length: 9 }, (_, i) => [8 + i, 0] as const);
  const STREET_2: Axial[] = Array.from({ length: 9 }, (_, i) => [7 + i, 3] as const);
  path([[7, 1], ...STREET_1]);
  path([[7, 1], [7, 2], ...STREET_2]);

  const roadHexes = new Set(connections.keys());
  // The district's plots: each faces the street beside it (row above street 1 faces down, below it faces up; the same for street 2).
  const PLOT_ROWS: Array<{ r: number; q0: number; q1: number; face: number }> = [
    { r: -1, q0: 9, q1: 16, face: 5 },
    { r: 1, q0: 8, q1: 15, face: 2 },
    { r: 2, q0: 8, q1: 14, face: 5 },
    { r: 4, q0: 7, q1: 13, face: 2 },
  ];
  const plotHexes: Array<{ hex: Axial; face: number }> = [];
  for (const row of PLOT_ROWS) for (let q = row.q0; q <= row.q1; q++) plotHexes.push({ hex: [q, row.r], face: row.face });
  const districtHexes = new Set<string>([...plotHexes.map((p) => hexKey(p.hex)), ...[...roadHexes].filter((k) => {
    const [q, r] = k.split(",").map(Number) as [number, number];
    return q >= 5 && r >= 0 && r <= 3 && hexDistance([q, r]) > WALK_RADIUS;
  })]);
  const isFree = (h: Axial) => !roadHexes.has(hexKey(h)) && !used.has(hexKey(h)) && hexDistance(h) <= WALK_RADIUS;

  /* Landmarks and buildings. Each faces the road beside it. */
  const sites: Site[] = [
    {
      hex: NORTH,
      model: "building_castle_yellow",
      faces: [1, -3],
      footprint: 1.0,
      landmark: { id: "library", name: "Grand Library of Knowledge", subtitle: "Stat Reallocation · Northern District", height: 4.3 },
      npc: { id: "reallocator", forward: 1.25 },
      dressing: [
        ["flag_yellow", 1.05, 0.55],
        ["flag_yellow", 1.05, -0.55],
      ],
    },
    {
      hex: EAST,
      model: "building_tower_A_blue",
      faces: [3, 0],
      footprint: 0.55,
      landmark: { id: "mage-tower", name: "The Mage Tower", subtitle: "Astral Transmuter Thalorin · Eastern District", height: 2.5 },
      npc: { id: "thalorin", forward: 0.95 },
      dressing: [
        ["flag_blue", 0.7, 0.45],
        ["crate_B_small", 0.55, -0.45, 0.4],
      ],
    },
    {
      hex: SOUTH,
      model: "building_archeryrange_green",
      faces: [-1, 3],
      footprint: 0.85,
      landmark: {
        id: "archers-lodge",
        name: "The Archer's Lodge",
        subtitle: "Elemental Sovereign Seraphina · Southern District",
        height: 2.1,
      },
      npc: { id: "seraphina", forward: 1.05 },
      dressing: [
        ["target", 0.95, 0.55, Math.PI],
        ["target", 0.95, -0.55, Math.PI],
        ["bucket_arrows", 0.85, 0],
        ["flag_green", 0.75, 0.8],
      ],
    },
    {
      hex: WEST,
      model: "building_market_red",
      faces: [-3, 0],
      footprint: 0.9,
      landmark: { id: "market", name: "Market", subtitle: "Trade, potions & gear", height: 1.5 },
      npc: { id: "market-trader", forward: 1.2 },
      dressing: [
        ["sack", 0.85, 0.5],
        ["barrel", 0.85, -0.55],
        ["crate_A_big", 0.95, -0.25, 0.3],
        ["flag_red", 0.8, 0.85],
      ],
    },
    {
      hex: [1, -1],
      model: "building_barracks_blue",
      faces: [0, 0],
      footprint: 0.75,
      landmark: {
        id: "swordmasters-guild",
        name: "The Swordmaster's Guild",
        subtitle: "Zodiac Paragon Kaelan · Central District",
        height: 2.1,
      },
      npc: { id: "kaelan", forward: 1.05 },
      dressing: [
        ["weaponrack", 0.85, 0.45],
        ["flag_blue", 0.75, -0.6],
        // Kaelan's sparring dummy.
        ["target", 1.2, -0.42, Math.PI / 2],
      ],
    },
    {
      hex: [-1, 1],
      model: "building_tavern_blue",
      faces: [0, 0],
      footprint: 0.65,
      landmark: { id: "inn", name: "The Inn", subtitle: "Rest here to set your checkpoint", height: 1.8 },
      dressing: [
        ["barrel", 0.75, 0.5],
        ["barrel", 0.8, 0.62],
      ],
    },
    {
      hex: [-1, -2],
      model: "building_church_yellow",
      faces: [-1, -1],
      footprint: 0.6,
      landmark: { id: "church", name: "The Church", subtitle: "High Priestess Lyanna", height: 2.1 },
      npc: { id: "lyanna", forward: 1.0 },
    },
    {
      hex: [4, -1],
      model: "building_tower_B_red",
      faces: [3, 0],
      footprint: 0.6,
      landmark: {
        id: "transformation-sage",
        name: "The Transformation Sage",
        subtitle: "Race-switching, late in a Legend's path",
        height: 2.8,
      },
    },
    {
      hex: [3, -2],
      model: "building_blacksmith_red",
      faces: [2, -1],
      footprint: 0.65,
      landmark: { id: "smithy", name: "The Smithy", subtitle: "Blacksmith · gear upgrades", height: 1.6 },
      npc: { id: "blacksmith", forward: 0.95 },
      dressing: [
        ["resource_lumber", 0.7, 0.55],
        ["barrel", 0.7, -0.5],
      ],
    },
    {
      hex: [-3, 2],
      model: "building_stage_A",
      faces: [-2, 2],
      footprint: 0.5,
      height: 0.8,
      dressing: [
        ["flag_yellow", 0.4, 0.55],
        ["flag_blue", 0.4, -0.55],
      ],
    },
    {
      // Canon: Legends travel between planets through Portal Gates. Terra's gate stands by the market road.
      hex: PORTAL_HEX,
      model: "wall_straight_gate",
      faces: [-3, 0],
      footprint: 0.55,
      landmark: { id: "portal-gate", name: "Portal Gate", subtitle: "To Terra · Arcadia", height: 1.5 },
    },
    { hex: [-5, 4], model: "building_windmill_yellow", faces: [-4, 4], footprint: 0.6, height: 2.4 },
    { hex: [0, -3], model: "building_home_A_blue", faces: [0, -2], footprint: 0.45, dressing: [["bucket_water", 0.5, 0.4]] },
    { hex: [-2, -1], model: "building_home_B_blue", faces: [-2, 0], footprint: 0.5 },
    { hex: [1, 2], model: "building_home_A_blue", faces: [1, 1], footprint: 0.45 },
    // The Red Room: an ordinary house past the stage, no sign on it (canon: "not openly advertised").
    // Its name and Tyrian show only to Legends with access (redRoom.ts).
    {
      hex: [-3, 3],
      model: "building_home_B_blue",
      faces: [-2, 2],
      footprint: 0.5,
      landmark: { id: "red-room", name: "The Red Room", subtitle: "Zodiac Paragon Tyrian", height: 1.4, secret: true },
      npc: { id: "tyrian", forward: 0.95 },
    },
    { hex: [2, -3], model: "building_home_A_blue", faces: [1, -2], footprint: 0.45 },
  ];

  for (const site of sites) {
    if (roadHexes.has(hexKey(site.hex))) throw new Error(`Building ${site.model} placed on a road at ${hexKey(site.hex)}`);
    if (used.has(hexKey(site.hex))) throw new Error(`Two buildings on ${hexKey(site.hex)}`);
    used.add(hexKey(site.hex));
    const [x, z] = hexToWorld(site.hex);
    const dir = directionTo(site.hex, site.faces);
    const rotY = faceEdge(dir);
    objects.push({ model: site.model, x, z, rotY });
    blockers.push({ x, z, r: site.footprint * S, h: (site.height ?? site.landmark?.height ?? 1.4) * S });
    // Front (+Z) and right (+X) of the building after rotation.
    const fx = Math.sin(rotY);
    const fz = Math.cos(rotY);
    for (const [model, forward, side, turn = 0] of site.dressing ?? []) {
      objects.push({ model, x: x + (fx * forward + fz * side) * S, z: z + (fz * forward - fx * side) * S, rotY: rotY + turn });
    }
    if (site.npc) {
      const d = site.npc.forward * S;
      npcs.push({ id: site.npc.id, x: x + fx * d, z: z + fz * d, rotY });
      // A hidden Denizen (Tyrian) mustn't be an invisible wall to those who can't see him.
      if (!site.landmark?.secret) blockers.push({ x: x + fx * d, z: z + fz * d, r: NPC_RADIUS, h: 0 });
    }
    if (site.landmark) {
      landmarks.push({
        id: site.landmark.id,
        name: site.landmark.name,
        subtitle: site.landmark.subtitle,
        x,
        z,
        labelY: site.landmark.height * S + 1.6,
        ...(site.landmark.secret ? { secret: true as const } : {}),
      });
    }
  }

  /* Combat Training Ground (Commander Rorik): an open yard, walkable. */
  {
    const yard: Axial = [2, 1];
    used.add(hexKey(yard));
    const [x, z] = hexToWorld(yard);
    const toRoad = directionTo(yard, [1, 1]);
    // Fence the five edges away from the road; a gate faces the road.
    for (let e = 0; e < 6; e++) {
      const model = e === toRoad ? "fence_wood_straight_gate" : "fence_wood_straight";
      // The fence model sits on the west edge (edge 3); rotate it onto edge e.
      objects.push({ model, x, z, rotY: ((e - 3) * Math.PI) / 3 });
    }
    const rotY = faceEdge(toRoad);
    objects.push({ model: "target", x: x - 0.35 * S * Math.sin(rotY), z: z - 0.35 * S * Math.cos(rotY), rotY });
    objects.push({ model: "weaponrack", x: x + 0.4 * S, z: z + 0.15 * S, rotY: rotY + Math.PI / 2 });
    objects.push({ model: "tent", x: x - 0.25 * S, z: z + 0.3 * S, rotY: rotY + 0.5 });
    blockers.push({ x: x - 0.25 * S, z: z + 0.3 * S, r: 0.3 * S, h: 0.55 * S });
    // Commander Rorik stands in the middle of the yard, facing the gate.
    const rx = x + 0.12 * S * Math.sin(rotY);
    const rz = z + 0.12 * S * Math.cos(rotY);
    npcs.push({ id: "rorik", x: rx, z: rz, rotY });
    blockers.push({ x: rx, z: rz, r: NPC_RADIUS, h: 0 });
    landmarks.push({ id: "combat-training", name: "Combat Training Ground", subtitle: "Commander Rorik", x, z, labelY: 1.2 * S + 1.6 });
  }

  /* The plaza: the well at the heart of the capital, where Legends arrive. */
  {
    const [x, z] = hexToWorld(PLAZA);
    objects.push({ model: "building_well_blue", x, z: z - 0.15 * S, rotY: Math.PI });
    blockers.push({ x, z: z - 0.15 * S, r: 0.36 * S, h: 0.75 * S });
  }

  /* The Enforcers' Bureau post: a tent and a board beside the road to the Forest Gate (canon: bounties, the Redemption Fee). */
  const bureau = (() => {
    const hex: Axial = [1, 3];
    if (!isFree(hex)) throw new Error("The Enforcers' Bureau's hex is taken");
    used.add(hexKey(hex));
    const [x, z] = hexToWorld(hex);
    const rotY = faceEdge(directionTo(hex, [0, 4]));
    const fx = Math.sin(rotY);
    const fz = Math.cos(rotY);
    const cx = x - fx * 0.15 * S;
    const cz = z - fz * 0.15 * S;
    objects.push({ model: "tent", x: cx, z: cz, rotY });
    blockers.push({ x: cx, z: cz, r: 0.32 * S, h: 0.6 * S });
    // The desk and the board, at the front of the tent.
    const dx = x + fx * 0.22 * S;
    const dz = z + fz * 0.22 * S;
    objects.push({ model: "crate_A_big", x: dx, z: dz, rotY });
    blockers.push({ x: dx, z: dz, r: 0.12 * S, h: 0.25 * S });
    for (const side of [-0.38, 0.38]) {
      objects.push({ model: "flag_red", x: x + Math.cos(rotY) * side * S + fx * 0.1 * S, z: z - Math.sin(rotY) * side * S + fz * 0.1 * S, rotY });
    }
    landmarks.push({ id: "enforcers-bureau", name: "Enforcers' Bureau", subtitle: "Bounty board · Redemption Fee", x, z, labelY: 0.9 * S + 1.6 });
    const d = 0.5 * S;
    return { x: dx, z: dz, rotY, stand: { x: dx + fx * d, z: dz + fz * d, rotY: rotY + Math.PI } };
  })();

  /* The Guild Hall: a registry pavilion beside a road (canon: guilds register at a Guild Hall). */
  const guildHall = (() => {
    const plotKeys = new Set(plotHexes.map((p) => hexKey(p.hex)));
    const candidates: Axial[] = [[-1, 3], [-2, 3], [2, 2], [3, 1], [-3, 2], [-1, -3], [1, -3], [2, -3], [-2, -2], [3, -2]];
    let pick: { hex: Axial; face: number } | null = null;
    for (const hex of candidates) {
      if (!isFree(hex) || plotKeys.has(hexKey(hex))) continue;
      const face = [0, 1, 2, 3, 4, 5].find((f) => roadHexes.has(hexKey(neighbour(hex, f))));
      if (face !== undefined) {
        pick = { hex, face };
        break;
      }
    }
    if (!pick) throw new Error("No free hex beside a road for the Guild Hall");
    used.add(hexKey(pick.hex));
    const [x, z] = hexToWorld(pick.hex);
    const rotY = faceEdge(pick.face);
    const fx = Math.sin(rotY);
    const fz = Math.cos(rotY);
    objects.push({ model: "tent", x: x - fx * 0.15 * S, z: z - fz * 0.15 * S, rotY });
    blockers.push({ x: x - fx * 0.15 * S, z: z - fz * 0.15 * S, r: 0.32 * S, h: 0.6 * S });
    const dx = x + fx * 0.22 * S;
    const dz = z + fz * 0.22 * S;
    objects.push({ model: "crate_A_big", x: dx, z: dz, rotY });
    blockers.push({ x: dx, z: dz, r: 0.12 * S, h: 0.25 * S });
    for (const [model, side] of [["flag_blue", -0.4], ["flag_yellow", 0.4]] as const)
      objects.push({ model, x: x + Math.cos(rotY) * side * S + fx * 0.1 * S, z: z - Math.sin(rotY) * side * S + fz * 0.1 * S, rotY });
    landmarks.push({ id: "guild-hall", name: "Guild Hall", subtitle: "Found a guild · the registry", x, z, labelY: 0.9 * S + 1.6 });
    const d = 0.5 * S;
    return { x: dx, z: dz, rotY, stand: { x: dx + fx * d, z: dz + fz * d, rotY: rotY + Math.PI } };
  })();

  /* The district's plots: empty lots until a Legend loads a house there (housing). */
  const plots: Plot[] = plotHexes.map(({ hex, face }, i) => {
    if (!roadHexes.has(hexKey(neighbour(hex, face)))) throw new Error(`Plot at ${hexKey(hex)} doesn't face a road`);
    used.add(hexKey(hex));
    const [x, z] = hexToWorld(hex);
    return makePlot("aetheria", i, x, z, faceEdge(face));
  });
  {
    const [x, z] = hexToWorld([7, 1]);
    landmarks.push({ id: "hearthward", name: "The Hearthward", subtitle: "Residential district · 30 plots", x, z, labelY: 2.2 });
  }
  // The district's rim: wooded hills next to it, mountains beyond (the same as the town's edge).
  const rim = new Map<string, number>();
  for (const key of districtHexes) {
    const [q, r] = key.split(",").map(Number) as [number, number];
    for (let dq = -2; dq <= 2; dq++)
      for (let dr = -2; dr <= 2; dr++) {
        const h: Axial = [q + dq, r + dr];
        const d = hexDistance([dq, dr]);
        const k = hexKey(h);
        if (d === 0 || d > 2 || districtHexes.has(k) || roadHexes.has(k) || hexDistance(h) <= TOWN_RADIUS) continue;
        rim.set(k, Math.min(rim.get(k) ?? 9, d));
      }
  }

  /* Ground tiles: roads where connected, grass elsewhere. */
  for (let radius = 0; radius <= TOWN_RADIUS; radius++) {
    for (const h of ring(radius)) {
      const [x, z] = hexToWorld(h);
      const mask = connections.get(hexKey(h));
      if (mask) {
        const tile = roadTileFor(mask);
        if (!tile) throw new Error(`No road tile for edges ${[...mask]} at ${hexKey(h)}`);
        tiles.push({ model: tile.model, x, z, rotY: (tile.steps * Math.PI) / 3 });
      } else {
        tiles.push({ model: "hex_grass", x, z, rotY: 0 });
      }
    }
  }

  for (const key of [...districtHexes, ...rim.keys()]) {
    const [q, r] = key.split(",").map(Number) as [number, number];
    if (hexDistance([q, r]) <= TOWN_RADIUS) continue;
    const [x, z] = hexToWorld([q, r]);
    const mask = connections.get(key);
    const tile = mask ? roadTileFor(mask) : null;
    if (mask && !tile) throw new Error(`No road tile for edges ${[...mask]} at ${key}`);
    tiles.push(tile ? { model: tile.model, x, z, rotY: (tile.steps * Math.PI) / 3 } : { model: "hex_grass", x, z, rotY: 0 });
  }

  /* Nature: trees inside the town, woods and hills beyond, mountains at the rim. */
  const rand = rng(7);
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)]!;
  const turn = () => Math.floor(rand() * 6) * (Math.PI / 3);
  for (let radius = 1; radius <= TOWN_RADIUS; radius++) {
    for (const h of ring(radius)) {
      const key = hexKey(h);
      if (roadHexes.has(key) || used.has(key)) continue;
      const [x, z] = hexToWorld(h);
      if (radius === TOWN_RADIUS) {
        objects.push({ model: pick(["mountain_A_grass_trees", "mountain_B_grass_trees", "mountain_C_grass_trees"]), x, z, rotY: turn() });
        blockers.push({ x, z, r: 0.9 * S, h: 2.2 * S });
      } else if (radius === TOWN_RADIUS - 1) {
        blockers.push({ x, z, r: 0.85 * S, h: 1.0 * S });
        objects.push({
          model: pick(["hills_A_trees", "hills_B_trees", "hills_C_trees", "trees_A_large", "trees_B_large"]),
          x,
          z,
          rotY: turn(),
        });
      } else if (radius >= 4) {
        // Outer town: copses, with clearings left walkable.
        if (rand() < 0.7) {
          objects.push({ model: pick(["trees_A_medium", "trees_B_medium", "trees_A_large", "trees_B_large"]), x, z, rotY: turn() });
          blockers.push({ x, z, r: 0.8 * S, h: 1.3 * S });
        } else if (rand() < 0.5) {
          objects.push({ model: pick(["rock_single_A", "rock_single_C", "rock_single_E"]), x: x + 0.2 * S, z, rotY: turn() });
        }
      } else {
        // Inner town: a few trees between buildings.
        objects.push({ model: pick(["tree_single_A", "tree_single_B"]), x: x + 0.25 * S, z: z - 0.2 * S, rotY: turn() });
        blockers.push({ x: x + 0.25 * S, z: z - 0.2 * S, r: 0.22 * S, h: 1.0 * S });
        objects.push({ model: pick(["trees_A_small", "trees_B_small"]), x: x - 0.3 * S, z: z + 0.25 * S, rotY: turn() });
        blockers.push({ x: x - 0.3 * S, z: z + 0.25 * S, r: 0.35 * S, h: 0.7 * S });
      }
    }
  }

  for (const [key, d] of rim) {
    const [q, r] = key.split(",").map(Number) as [number, number];
    const [x, z] = hexToWorld([q, r]);
    if (d === 2) {
      objects.push({ model: pick(["mountain_A_grass_trees", "mountain_B_grass_trees", "mountain_C_grass_trees"]), x, z, rotY: turn() });
      blockers.push({ x, z, r: 0.9 * S, h: 2.2 * S });
    } else {
      objects.push({ model: pick(["hills_A_trees", "hills_B_trees", "hills_C_trees", "trees_A_large", "trees_B_large"]), x, z, rotY: turn() });
      blockers.push({ x, z, r: 0.85 * S, h: 1.0 * S });
    }
  }

  /* The Portal Gate: a stand in front of it, on the road side. */
  const portal = (() => {
    const [x, z] = hexToWorld(PORTAL_HEX);
    const rotY = faceEdge(directionTo(PORTAL_HEX, [-3, 0]));
    const d = 0.95 * S;
    // The gate is two pack units wide: solid wings either side of the door.
    for (const side of [-0.7, 0.7]) {
      blockers.push({ x: x + Math.cos(rotY) * side * S, z: z - Math.sin(rotY) * side * S, r: 0.3 * S, h: 1.36 * S });
    }
    return { x, z, rotY, stand: { x: x + Math.sin(rotY) * d, z: z + Math.cos(rotY) * d, rotY } };
  })();

  /* The gate to the Old Forest: on the town's edge, facing in, a stand on the town side. */
  const forestGate = (() => {
    const [x, z] = hexToWorld(FOREST_GATE_HEX);
    const rotY = faceEdge(directionTo(FOREST_GATE_HEX, [0, 4]));
    objects.push({ model: "wall_straight_gate", x, z, rotY });
    for (const side of [-0.7, 0.7]) {
      blockers.push({ x: x + Math.cos(rotY) * side * S, z: z - Math.sin(rotY) * side * S, r: 0.3 * S, h: 1.36 * S });
    }
    // Beyond the gate isn't walkable (the town's edge), so the road out is only seen.
    landmarks.push({ id: "forest-gate", name: "Forest Gate", subtitle: "The Old Forest · PvP Zone", x, z, labelY: 1.5 * S + 1.6 });
    const d = 0.95 * S;
    return { x, z, rotY, stand: { x: x + Math.sin(rotY) * d, z: z + Math.cos(rotY) * d, rotY } };
  })();

  /* Lamps: a lantern on the verge of every other road tile (on a side with no road), two by the well, torches on the gate. */
  const lamps: Lamp[] = [];
  const clearOf = (x: number, z: number, gap: number) =>
    blockers.every((b) => Math.hypot(b.x - x, b.z - z) > b.r + gap) && lamps.every((l) => Math.hypot(l.x - x, l.z - z) > 3 * S * 0.6);
  for (const [key, mask] of connections) {
    const [q, r] = key.split(",").map(Number) as [number, number];
    const h: Axial = [q, r];
    const plaza = q === 0 && r === 0;
    if (!plaza && ((q - r) % 2 === 0 || (hexDistance(h) > WALK_RADIUS && !districtHexes.has(key)))) continue;
    const [x, z] = hexToWorld(h);
    for (let e = 0; e < 6; e++) {
      if (mask.has(e)) continue;
      const [nx, nz] = hexToWorld(neighbour(h, e));
      const len = Math.hypot(nx - x, nz - z);
      // On the verge: out from the road, short of the next tile.
      const out = (plaza ? 0.44 : 0.3) * S;
      const lx = x + ((nx - x) / len) * out;
      const lz = z + ((nz - z) / len) * out;
      if (!clearOf(lx, lz, 0.8)) continue;
      lamps.push({ kind: "lantern", x: lx, z: lz });
      blockers.push({ x: lx, z: lz, r: LAMP_RADIUS, h: 0 });
      if (!plaza) break;
    }
  }
  for (const gate of [portal, forestGate]) {
    // Torches either side of each gate's doorway, on the face towards the road.
    const fx = Math.sin(gate.rotY);
    const fz = Math.cos(gate.rotY);
    for (const side of [-0.52, 0.52]) {
      lamps.push({
        kind: "torch",
        x: gate.x + Math.cos(gate.rotY) * side * S + fx * 0.16 * S,
        z: gate.z - Math.sin(gate.rotY) * side * S + fz * 0.16 * S,
        y: 0.62 * S,
        rotY: gate.rotY,
      });
    }
  }

  /* Benches: on road verges (sides with no road) and around the plaza, facing the road, clear of everything. */
  const benches: Bench[] = [];
  const seats: Seat[] = [];
  {
    const MAX_BENCHES = 12;
    const homes = [...connections.keys()]
      .map((key) => key.split(",").map(Number) as [number, number])
      .filter((h) => hexDistance(h) <= WALK_RADIUS - 1)
      .sort((a, b) => hexDistance(a) - hexDistance(b) || a[0] - b[0] || a[1] - b[1]);
    for (const h of homes) {
      if (benches.length >= MAX_BENCHES) break;
      const mask = connections.get(hexKey(h))!;
      const plaza = h[0] === 0 && h[1] === 0;
      const [x, z] = hexToWorld(h);
      for (let e = 0; e < 6; e++) {
        if (mask.has(e) || benches.length >= MAX_BENCHES) continue;
        const [nx, nz] = hexToWorld(neighbour(h, e));
        const len = Math.hypot(nx - x, nz - z);
        const out = (plaza ? 0.5 : 0.34) * S;
        const bx = x + ((nx - x) / len) * out;
        const bz = z + ((nz - z) / len) * out;
        // Facing back across the road (towards the hex's middle).
        const rotY = Math.atan2(x - bx, z - bz);
        const fx = Math.sin(rotY);
        const fz = Math.cos(rotY);
        const ax = Math.cos(rotY); // along the bench
        const az = -Math.sin(rotY);
        const ends = [-1, 1].map((k) => ({ x: bx + ax * k * BENCH.seatOffset, z: bz + az * k * BENCH.seatOffset }));
        const clear =
          blockers.every((b) => Math.hypot(b.x - bx, b.z - bz) > b.r + BENCH.length / 2 + 0.6) &&
          npcs.every((n) => Math.hypot(n.x - bx, n.z - bz) > 4) &&
          Math.hypot(portal.x - bx, portal.z - bz) > 2.2 * S &&
          Math.hypot(forestGate.x - bx, forestGate.z - bz) > 2.2 * S &&
          benches.every((b) => Math.hypot(b.x - bx, b.z - bz) > (plaza ? 3 : 7)) &&
          ends.every((p) => hexDistance(worldToHex(p.x + fx * BENCH.standAhead, p.z + fz * BENCH.standAhead)) <= WALK_RADIUS);
        if (!clear) continue;
        const id = `bench-${benches.length + 1}`;
        benches.push({ id, x: bx, z: bz, rotY });
        // Solid: two posts' worth of circle along its length (low, so the camera ignores it).
        for (const p of ends) blockers.push({ x: p.x, z: p.z, r: 0.34, h: 0 });
        ends.forEach((p, i) => {
          const sx = p.x + fx * BENCH.feetAhead;
          const sz = p.z + fz * BENCH.feetAhead;
          seats.push({
            id: `${id}-${i === 0 ? "a" : "b"}`,
            benchId: id,
            x: sx,
            z: sz,
            rotY,
            standX: p.x + fx * (BENCH.feetAhead + BENCH.standAhead),
            standZ: p.z + fz * (BENCH.feetAhead + BENCH.standAhead),
          });
        });
      }
    }
  }

  const [sx, sz] = hexToWorld(PLAZA);
  const walkHexes = new Set([...districtHexes, ...[...roadHexes].filter((k) => {
    const [q, r] = k.split(",").map(Number) as [number, number];
    // The road out to the district (the forest road beyond its gate stays out of bounds).
    return r === 1 && q >= 3 && q <= 7;
  })]);
  return {
    plots,
    walkHexes,
    tiles,
    objects,
    landmarks,
    blockers,
    npcs,
    spawn: { x: sx, z: sz + 0.45 * S, rotY: Math.PI },
    portal,
    forestGate,
    bureau,
    guildHall,
    lamps,
    benches,
    seats,
  };
}

let shared: TownLayout | null = null;
/** The capital, built once and shared (the layout is the same for everyone). */
export function aetheriaTown(): TownLayout {
  return (shared ??= buildTown());
}

/** True if a Legend can stand at (x, z): inside the walkable rings and clear of buildings and woods. */
export function isWalkable(layout: TownLayout, x: number, z: number, radius = 0.35): boolean {
  const h = worldToHex(x, z);
  if (hexDistance(h) > WALK_RADIUS && !layout.walkHexes.has(hexKey(h))) return false;
  for (const b of layout.blockers) {
    const dx = x - b.x;
    const dz = z - b.z;
    if (dx * dx + dz * dz < (b.r + radius) * (b.r + radius)) return false;
  }
  return true;
}

/**
 * Where a Legend lands when they travel to a Denizen: a clear spot in front of
 * them (or a little to either side), facing them. Null if none (a layout bug).
 */
export function visitSpot(layout: TownLayout, id: NpcId): { x: number; z: number; rotY: number } | null {
  const stand = layout.npcs.find((n) => n.id === id);
  if (!stand) return null;
  for (const dist of [2, 2.6, 1.6, 3.2]) {
    for (const turn of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
      const a = stand.rotY + turn;
      const x = stand.x + Math.sin(a) * dist;
      const z = stand.z + Math.cos(a) * dist;
      // A little wider than a Legend, so they can walk off again in any direction.
      if (isWalkable(layout, x, z, 0.45)) return { x, z, rotY: Math.atan2(stand.x - x, stand.z - z) };
    }
  }
  return null;
}

/**
 * How far the camera can sit from `from` along the unit direction `dir`
 * before something solid (a building, tree or hill, treated as an upright
 * cylinder of its height) is in the way. Returns `max` when the view is clear.
 */
export function clearDistance(
  layout: TownLayout,
  from: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
  max: number,
): number {
  let best = max;
  const a = dir.x * dir.x + dir.z * dir.z;
  if (a < 1e-9) return max;
  for (const b of layout.blockers) {
    if (b.h <= 0) continue;
    // Solve |(from + t·dir) - centre|² = r² in the ground plane.
    const ox = from.x - b.x;
    const oz = from.z - b.z;
    const bq = 2 * (ox * dir.x + oz * dir.z);
    const c = ox * ox + oz * oz - b.r * b.r;
    const disc = bq * bq - 4 * a * c;
    if (disc < 0) continue;
    const t = (-bq - Math.sqrt(disc)) / (2 * a);
    if (t <= 0 || t >= best) continue;
    // Only a hit if the line of sight is still below the top at that point.
    if (from.y + dir.y * t < b.h) best = t;
  }
  return best;
}

/* ---------- Leaderboards standing in the capital (leaderboards.ts WORLD_BOARDS) ---------- */

/** A leaderboard standing in the world: where, which way it faces, and where a Legend reads it from. */
export interface BoardSpot {
  id: string;
  board: BoardId;
  title: string;
  x: number;
  z: number;
  rotY: number;
  /** In front of its face. */
  read: { x: number; z: number };
}

/** How close (m) a Legend stands to a board to read it with the interact key. */
export const BOARD_READ_RADIUS = 2.6;

const boardsCache = new WeakMap<TownLayout, BoardSpot[]>();

/**
 * Where the boards stand: beside the Portal Gate and each trainer, on open
 * ground, far enough from the Denizen that the interact key reads the board
 * rather than starting a conversation. Boards aren't solid (signboards).
 */
export function worldBoards(layout: TownLayout): BoardSpot[] {
  const hit = boardsCache.get(layout);
  if (hit) return hit;
  const out: BoardSpot[] = [];
  const clear = (x: number, z: number, strict: boolean) =>
    isWalkable(layout, x, z, 1.1) &&
    isWalkable(layout, x + 0.8, z, 0.6) &&
    isWalkable(layout, x - 0.8, z, 0.6) &&
    (!strict || layout.npcs.every((n) => Math.hypot(n.x - x, n.z - z) > INTERACT_RADIUS + BOARD_READ_RADIUS + 0.4)) &&
    Math.hypot(layout.portal.stand.x - x, layout.portal.stand.z - z) > 5 &&
    Math.hypot(layout.forestGate.stand.x - x, layout.forestGate.stand.z - z) > 6 &&
    Math.hypot(layout.bureau.stand.x - x, layout.bureau.stand.z - z) > 6 &&
    Math.hypot(layout.guildHall.stand.x - x, layout.guildHall.stand.z - z) > 6 &&
    layout.seats.every((s) => Math.hypot(s.x - x, s.z - z) > 2.5) &&
    out.every((b) => Math.hypot(b.x - x, b.z - z) > 5);
  for (const def of WORLD_BOARDS) {
    const anchor = def.npc ? layout.npcs.find((n) => n.id === def.npc) : { x: layout.portal.stand.x, z: layout.portal.stand.z, rotY: layout.portal.stand.rotY };
    if (!anchor) continue;
    let spot: BoardSpot | null = null;
    for (const strict of [true, false]) {
      for (const dist of [7.5, 8.5, 9.5, 6.8, 10.5]) {
        for (const turn of [1.2, -1.2, 0.8, -0.8, 1.6, -1.6, 0.4, -0.4, 2.2, -2.2, 0, Math.PI]) {
          const a = anchor.rotY + turn;
          const x = anchor.x + Math.sin(a) * dist;
          const z = anchor.z + Math.cos(a) * dist;
          if (!clear(x, z, strict)) continue;
          // Face back towards where Legends come from (the anchor's front), readable from there.
          const fx = anchor.x + Math.sin(anchor.rotY) * 3;
          const fz = anchor.z + Math.cos(anchor.rotY) * 3;
          const rotY = Math.atan2(fx - x, fz - z);
          spot = { id: def.id, board: def.board, title: def.title, x, z, rotY, read: { x: x + Math.sin(rotY) * 1.6, z: z + Math.cos(rotY) * 1.6 } };
          break;
        }
        if (spot) break;
      }
      if (spot) break;
    }
    if (spot) out.push(spot);
  }
  boardsCache.set(layout, out);
  return out;
}
