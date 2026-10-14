// Interior decorating: the one file to edit. Every piece of furniture a Legend
// can buy for their house, its price in Nexium, how much comfort it adds,
// its size, the models it's drawn with, and what it does (its uses). Below
// the items: room purposes and what furnishes them, the benefits they
// unlock, the bookcase entries, and the rules (sell-back share, limits,
// the well-rested bonus).
//
// Add an item: copy a line in its section, give it a new id, a name, a price
// and at least one use. Add a use to an item: append it to `uses` (the kinds
// are listed at DecorUse). Prices, comfort and every number here are
// placeholders to tune (docs/decisions.md → "Interior decorating").
//
// Sizes come from the KayKit Furniture Bits and Dungeon models (measured in
// the packs' units, drawn at FURNITURE_SCALE). Front is +z: a chair faces +z,
// a bed's head is at -z, a wall item's back is against the wall.

import { FURNITURE_SCALE } from "./interiors";

/* ---------- What items do ---------- */

/** Records a trophy shows (the owner's, read from their progress). */
export type TrophyRecord = "deepest" | "bosses" | "kills" | "dragons" | "bounties" | "rank";

/** A place on an item, in the item's own frame (metres; front is +z). */
export interface DecorSpot {
  x: number;
  z: number;
}

/**
 * What an item does when a Legend walks up and uses it (or what it gives the
 * house). An item may have several.
 */
export type DecorUse =
  /** Sit down (chairs, sofas, benches): one Legend per seat, facing the item's front. `height`: seat height, metres. */
  | { kind: "sit"; seats: DecorSpot[]; height: number }
  /** Beds: sit on the edge, lie down, or sleep. One Legend per sleeping place (`spots`, the middle of each). */
  | { kind: "bed"; spots: DecorSpot[]; height: number }
  /** A light that can be switched on and off (`radius` metres it reaches, `y` height of the flame or bulb). */
  | { kind: "light"; radius: number; color: string; y: number; intensity: number }
  /** A window with curtains to open and close (open lets daylight in by day). */
  | { kind: "curtain" }
  /** The owner stores and takes bag items here; `slots` add to the house chest. */
  | { kind: "chest"; slots: number }
  /** Shelves, barrels and crates: `slots` add to the house chest's space (the chest itself is opened at a chest). */
  | { kind: "storage"; slots: number }
  /** Opens the wardrobe (change outfit and look). */
  | { kind: "wardrobe" }
  /** Opens Change look. */
  | { kind: "mirror" }
  /** Read a short entry from the house library (BOOK_ENTRIES). */
  | { kind: "read" }
  /** Practise skills and see damage numbers (needs a furnished training room). `armour` cuts the numbers like an armoured foe. */
  | { kind: "train"; armour: number }
  /** Shows something the owner earned. */
  | { kind: "trophy"; record: TrophyRecord }
  /** A meal (a laid table, a plate): in a furnished kitchen, eating gives "well fed" once a game day. */
  | { kind: "meal" }
  /** A drink (kegs, bottles): a moment's refreshment, and a toast others see. */
  | { kind: "drink" }
  /** A plant: watered, it counts double comfort for the rest of the game day. */
  | { kind: "water" }
  /** Look at it closely (paintings, banners, pillars): a line of text. */
  | { kind: "admire"; text: string }
  /** Small items can stand on top (`height`: the top, metres). */
  | { kind: "surface"; height: number }
  /** Sit on the floor here (rugs). */
  | { kind: "floorSit" };

export type DecorUseKind = DecorUse["kind"];

/* ---------- Items ---------- */

export type DecorCategory =
  | "beds"
  | "chairs"
  | "sofas"
  | "tables"
  | "shelves"
  | "bookcases"
  | "wardrobes"
  | "chests"
  | "lamps"
  | "candles"
  | "fireplaces"
  | "rugs"
  | "plants"
  | "curtains"
  | "trophies"
  | "banners"
  | "pictures"
  | "mirrors"
  | "dummies"
  | "pantry";

export const DECOR_CATEGORIES: ReadonlyArray<{ id: DecorCategory; name: string }> = [
  { id: "beds", name: "Beds" },
  { id: "chairs", name: "Chairs" },
  { id: "sofas", name: "Sofas & benches" },
  { id: "tables", name: "Tables" },
  { id: "shelves", name: "Shelves" },
  { id: "bookcases", name: "Bookcases" },
  { id: "wardrobes", name: "Wardrobes" },
  { id: "chests", name: "Chests" },
  { id: "lamps", name: "Lamps" },
  { id: "candles", name: "Candles" },
  { id: "fireplaces", name: "Fireplaces" },
  { id: "rugs", name: "Rugs" },
  { id: "plants", name: "Plants" },
  { id: "curtains", name: "Curtains" },
  { id: "trophies", name: "Trophies" },
  { id: "banners", name: "Banners" },
  { id: "pictures", name: "Pictures" },
  { id: "mirrors", name: "Mirrors" },
  { id: "dummies", name: "Training dummies" },
  { id: "pantry", name: "Pantry & storage" },
];

/**
 * Where an item goes:
 *  floor  stands on the floor (solid ones block the way and can't overlap);
 *  rug    lies flat on the floor (walked over; rugs don't overlap each other);
 *  wall   hangs on a wall, back to it, facing into the room (`mount`: height);
 *  top    small things that stand on a table, shelf top or nightstand (any
 *         item with a "surface" use), or on the floor.
 */
export type DecorPlace = "floor" | "rug" | "wall" | "top";

/** One model an item is drawn with (offsets in metres, in the item's frame; `scale` on top of FURNITURE_SCALE). */
export interface DecorPart {
  model: string;
  x?: number;
  y?: number;
  z?: number;
  rotY?: number;
  scale?: number;
}

/** Items drawn from simple shapes (no model in the packs). */
export type DecorProc = "hearth" | "grand-hearth" | "window" | "mirror" | "wall-mirror" | "dummy" | "heavy-dummy" | "bench" | "wardrobe";

export interface DecorDef {
  id: string;
  name: string;
  category: DecorCategory;
  /** Nexium in the catalogue (null: not sold, only comes with houses). */
  price: number | null;
  /** Comfort it adds to the house (housing/decor.ts comfortOf). */
  comfort: number;
  place: DecorPlace;
  /** Blocks the way (and other solid items). */
  solid: boolean;
  /** Footprint, metres, in the item's frame: w across (x), d deep (z), centred at (ox, oz). Wall items: from the wall (z 0) out to d. */
  w: number;
  d: number;
  ox: number;
  oz: number;
  /** Height, metres. */
  h: number;
  /** Wall items: height of the item's origin above the floor. */
  mount?: number;
  parts?: DecorPart[];
  proc?: DecorProc;
  /** Colour for drawn shapes and the 2D view. */
  color: string;
  uses: DecorUse[];
  blurb: string;
}

const S = FURNITURE_SCALE;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** A footprint from a model's bounds in pack units (x0..x1 across, z0..z1 deep). */
function box(x0: number, x1: number, z0: number, z1: number): Pick<DecorDef, "w" | "d" | "ox" | "oz"> {
  return { w: r2((x1 - x0) * S), d: r2((z1 - z0) * S), ox: r2(((x0 + x1) / 2) * S), oz: r2(((z0 + z1) / 2) * S) };
}

type Shape = Pick<DecorDef, "place" | "solid" | "w" | "d" | "ox" | "oz" | "h" | "mount" | "parts" | "proc">;

/** A floor item drawn with one model (bounds in pack units, height in pack units). */
const floor = (model: string, b: [number, number, number, number], h: number, solid = true): Shape => ({ place: "floor", solid, ...box(...b), h: r2(h * S), parts: [{ model }] });
const rug = (model: string): Shape => ({ place: "rug", solid: false, ...box(-1.5, 1.5, -1, 1), h: 0.07, parts: [{ model }] });
/** A small thing on a surface or the floor (`lift`: raise the model, pack units, for models whose origin is their middle). */
const top = (model: string, b: [number, number, number, number], h: number, lift = 0): Shape => ({
  place: "top",
  solid: false,
  ...box(...b),
  h: r2(h * S),
  parts: [{ model, ...(lift ? { y: r2(lift * S) } : {}) }],
});
/**
 * A wall item: `mount` metres up, sticking out `z1` pack units from its
 * origin (shifted by `back` pack units so the back touches the wall), `y0..y1`
 * its height around the origin (pack units).
 */
const wall = (model: string, x: [number, number], y: [number, number], z: [number, number], mount: number): Shape => ({
  place: "wall",
  solid: false,
  w: r2((x[1] - x[0]) * S),
  d: r2(Math.max(0.05, (z[1] - z[0]) * S)),
  ox: r2(((x[0] + x[1]) / 2) * S),
  oz: r2(Math.max(0.05, (z[1] - z[0]) * S) / 2),
  h: r2((y[1] - y[0]) * S),
  mount: r2(mount + y[0] * S),
  parts: [{ model, y: r2(-y[0] * S), z: r2(-z[0] * S) }],
});
const procShape = (proc: DecorProc, place: DecorPlace, solid: boolean, w: number, d: number, h: number, mount?: number): Shape => ({
  place,
  solid,
  w,
  d,
  ox: 0,
  oz: place === "wall" ? d / 2 : 0,
  h,
  proc,
  ...(mount !== undefined ? { mount } : {}),
});

/* Uses, with the numbers in one place. */
const CHAIR_SEAT = 0.36;
const chair = (): DecorUse => ({ kind: "sit", seats: [{ x: 0, z: 0.02 }], height: CHAIR_SEAT });
const seats = (xs: number[], height = CHAIR_SEAT, z = 0.08): DecorUse => ({ kind: "sit", seats: xs.map((x) => ({ x, z })), height });
const bed = (xs: number[], height = 0.42): DecorUse => ({ kind: "bed", spots: xs.map((x) => ({ x, z: 0 })), height });
const WARM = "#FFB46B";
const FLAME = "#FF9A4A";
const light = (radius: number, y: number, intensity = 1, color = WARM): DecorUse => ({ kind: "light", radius, color, y, intensity });
const surface = (height: number): DecorUse => ({ kind: "surface", height });
const admire = (text: string): DecorUse => ({ kind: "admire", text });

type Row = [id: string, name: string, category: DecorCategory, price: number | null, comfort: number, shape: Shape, uses: DecorUse[], color: string, blurb: string];

const ROWS: Row[] = [
  /* Beds */
  ["bed_floor", "Straw Pallet", "beds", 120, 4, floor("bed_floor", [-0.75, 0.75, -1.5, 1.5], 0.56), [bed([0], 0.3)], "#B08A5A", "A lumpy pallet. Better than the floor of Terra."],
  ["bed_frame", "Plain Bed", "beds", 260, 7, floor("bed_frame", [-0.75, 0.75, -1.5, 1.5], 1.06), [bed([0])], "#8A6A48", "A wooden frame and a thin mattress."],
  ["bed_single_A", "Single Bed", "beds", 380, 10, floor("bed_single_A", [-0.8, 0.8, -1.5, 1.5], 1), [bed([0])], "#6E8FB5", "A neat single bed with a warm blanket."],
  ["bed_single_B", "Quilted Single Bed", "beds", 420, 11, floor("bed_single_B", [-0.8, 0.8, -1.5, 1.5], 1), [bed([0])], "#B56E6E", "A single bed under a patchwork quilt."],
  ["bed_double_A", "Double Bed", "beds", 900, 20, floor("bed_double_A", [-1.55, 1.55, -1.5, 1.5], 1), [bed([-0.48, 0.48])], "#6E8FB5", "Room for two Legends, or one who sprawls."],
  ["bed_double_B", "Feather Double Bed", "beds", 1000, 22, floor("bed_double_B", [-1.55, 1.55, -1.5, 1.5], 1), [bed([-0.48, 0.48])], "#B56E6E", "Feather pillows and a thick quilt."],
  ["bed_decorated", "Canopy Bed", "beds", 1800, 30, floor("bed_decorated", [-0.75, 1.86, -1.56, 1.5], 1.7), [bed([0])], "#7A4FA0", "A grand bed with its own little table and candle."],

  /* Chairs */
  ["stool", "Tavern Stool", "chairs", 40, 1, floor("stool", [-0.37, 0.38, -0.38, 0.38], 0.5), [chair()], "#8A6A48", "Three legs, one seat, no back."],
  ["chair_stool_wood", "Wooden Stool", "chairs", 50, 1, floor("chair_stool_wood", [-0.37, 0.38, -0.38, 0.37], 0.5), [chair()], "#9A7A55", "A sturdy little stool."],
  ["chair_stool", "Cushioned Stool", "chairs", 70, 2, floor("chair_stool", [-0.37, 0.38, -0.38, 0.37], 0.5), [chair()], "#6E8FB5", "A stool with a soft cushion."],
  ["chair_A_wood", "Wooden Chair", "chairs", 90, 3, floor("chair_A_wood", [-0.38, 0.38, -0.47, 0.37], 1.26), [chair()], "#9A7A55", "A plain wooden chair."],
  ["chair_B_wood", "Ladder-back Chair", "chairs", 100, 3, floor("chair_B_wood", [-0.37, 0.38, -0.47, 0.37], 1.26), [chair()], "#9A7A55", "A chair with a slatted back."],
  ["chair", "Hall Chair", "chairs", 110, 3, floor("chair", [-0.37, 0.38, -0.38, 0.38], 1.23), [chair()], "#7A5A3A", "A heavy chair from a great hall."],
  ["chair_A", "Padded Chair", "chairs", 150, 4, floor("chair_A", [-0.38, 0.38, -0.47, 0.37], 1.26), [chair()], "#6E8FB5", "A chair with a padded seat."],
  ["chair_B", "Upholstered Chair", "chairs", 160, 4, floor("chair_B", [-0.37, 0.38, -0.47, 0.37], 1.26), [chair()], "#B56E6E", "A chair covered in good cloth."],
  ["chair_C", "Reading Chair", "chairs", 180, 5, floor("chair_C", [-0.38, 0.37, -0.56, 0.38], 1.2), [chair()], "#7A8F6E", "Made for long evenings with a book."],
  ["armchair", "Armchair", "chairs", 380, 9, floor("armchair", [-0.9, 0.9, -0.75, 0.85], 1.22), [chair()], "#8F7AB5", "Wide arms, deep seat."],
  ["armchair_pillows", "Cushioned Armchair", "chairs", 450, 11, floor("armchair_pillows", [-0.9, 0.9, -0.75, 0.85], 1.22), [chair()], "#B58FB5", "An armchair heaped with cushions."],

  /* Sofas and benches */
  ["bench", "Oak Bench", "sofas", 140, 3, procShape("bench", "floor", true, 1.6, 0.45, 0.45), [seats([-0.4, 0.4], 0.4, 0)], "#8A6A48", "A long bench for two."],
  ["couch", "Couch", "sofas", 650, 14, floor("couch", [-1.5, 1.5, -0.75, 0.85], 1.22), [seats([-0.62, 0, 0.62], 0.37, -0.09)], "#8F7AB5", "Seats three Legends side by side."],
  ["couch_pillows", "Cushioned Couch", "sofas", 760, 17, floor("couch_pillows", [-1.5, 1.5, -0.75, 0.85], 1.22), [seats([-0.62, 0, 0.62], 0.38, -0.09)], "#B58FB5", "A couch buried in cushions."],

  /* Tables */
  ["table_small", "Side Table", "tables", 90, 2, floor("table_small", [-0.5, 0.5, -0.5, 0.5], 1), [surface(0.7)], "#9A7A55", "Small enough for a lamp and a book."],
  ["table_low", "Low Table", "tables", 180, 3, floor("table_low", [-1.2, 1.2, -0.75, 0.75], 0.5), [surface(0.35)], "#9A7A55", "A low table for the sitting room."],
  ["table_medium", "Square Table", "tables", 220, 3, floor("table_medium", [-1, 1, -1, 1], 1), [surface(0.7)], "#9A7A55", "A table for four."],
  ["table_medium_long", "Long Table", "tables", 320, 4, floor("table_medium_long", [-1.5, 1.5, -1, 1], 1), [surface(0.7)], "#9A7A55", "A long table for company."],
  ["table_medium_tablecloth", "Clothed Table", "tables", 260, 4, floor("table_medium_tablecloth", [-1, 1, -1, 1], 1), [surface(0.7)], "#C9C2B0", "A square table under a clean cloth."],
  ["table_long", "Trestle Table", "tables", 300, 3, floor("table_long", [-1, 1, -2, 2], 1), [surface(0.7)], "#7A5A3A", "A long trestle table from a guard hall."],
  ["table_long_tablecloth", "Banquet Table", "tables", 420, 5, floor("table_long_tablecloth", [-1, 1, -2, 2], 1), [surface(0.7)], "#C9C2B0", "Long enough for a feast."],
  ["table_medium_decorated_A", "Laid Table", "tables", 360, 5, floor("table_medium_decorated_A", [-1, 1, -1, 1], 1), [{ kind: "meal" }], "#9A7A55", "A table already laid with food."],
  ["table_medium_tablecloth_decorated_B", "Laid Clothed Table", "tables", 400, 6, floor("table_medium_tablecloth_decorated_B", [-1, 1, -1, 1], 1), [{ kind: "meal" }], "#C9C2B0", "A clothed table set for supper."],
  ["table_long_decorated_A", "Feast Table", "tables", 560, 7, floor("table_long_decorated_A", [-1.03, 1.03, -2, 2], 1), [{ kind: "meal" }], "#7A5A3A", "A long table spread with a feast."],
  ["table_long_tablecloth_decorated_A", "Laid Banquet Table", "tables", 640, 8, floor("table_long_tablecloth_decorated_A", [-1.03, 1.03, -2, 2], 1), [{ kind: "meal" }], "#C9C2B0", "A banquet, laid and waiting."],

  /* Shelves (wall): space for the house chest */
  ["shelf_small", "Plank Shelf", "shelves", 50, 1, wall("shelf_small", [-0.5, 0.5], [-0.3, 0.1], [0, 0.5], 1.5), [{ kind: "storage", slots: 4 }], "#8A6A48", "A plank on two brackets."],
  ["shelf_A_small", "Small Wall Shelf", "shelves", 60, 1, wall("shelf_A_small", [-0.5, 0.5], [-0.3, 0.1], [0, 0.5], 1.5), [{ kind: "storage", slots: 4 }], "#9A7A55", "A small shelf for small things."],
  ["shelf_B_small", "Small Bracket Shelf", "shelves", 60, 1, wall("shelf_B_small", [-0.5, 0.5], [-0.1, 0.3], [0, 0.5], 1.5), [{ kind: "storage", slots: 4 }], "#9A7A55", "A short shelf on iron brackets."],
  ["shelf_large", "Long Plank Shelf", "shelves", 90, 2, wall("shelf_large", [-1, 1], [-0.35, 0.1], [0, 0.5], 1.5), [{ kind: "storage", slots: 8 }], "#8A6A48", "A long plank shelf."],
  ["shelf_A_big", "Wall Shelf", "shelves", 100, 2, wall("shelf_A_big", [-1, 1], [-0.3, 0.1], [0, 0.5], 1.5), [{ kind: "storage", slots: 8 }], "#9A7A55", "A long shelf for jars and keepsakes."],
  ["shelf_B_large", "Bracket Shelf", "shelves", 100, 2, wall("shelf_B_large", [-1, 1], [-0.1, 0.3], [0, 0.5], 1.5), [{ kind: "storage", slots: 8 }], "#9A7A55", "A long shelf on iron brackets."],
  ["shelf_B_small_decorated", "Keepsake Shelf", "shelves", 140, 3, wall("shelf_B_small_decorated", [-0.5, 0.5], [-0.1, 0.91], [0, 0.57], 1.4), [{ kind: "storage", slots: 4 }, admire("Little things from a long road.")], "#B08A5A", "A shelf of trinkets and keepsakes."],
  ["shelf_small_candles", "Candle Shelf", "shelves", 120, 2, wall("shelf_small_candles", [-0.5, 0.5], [-0.3, 0.69], [0, 0.5], 1.4), [{ kind: "storage", slots: 2 }, light(3, 0.35, 0.6, FLAME)], "#B08A5A", "A shelf with candles along it."],
  ["shelves", "Pantry Shelves", "shelves", 180, 2, wall("shelves", [-1, 1], [0.75, 2.7], [0.25, 0.75], 0), [{ kind: "storage", slots: 12 }], "#7A5A3A", "Tall shelves for a pantry or a store room."],

  /* Bookcases */
  ["shelf_B_large_decorated", "Bookshelf", "bookcases", 220, 4, wall("shelf_B_large_decorated", [-1, 1], [-0.1, 0.72], [0, 0.5], 1.3), [{ kind: "read" }], "#7A5A3A", "A shelf of well-thumbed books."],
  [
    "bookcase_tall",
    "Tall Bookcase",
    "bookcases",
    560,
    8,
    {
      place: "wall",
      solid: false,
      w: 1.4,
      d: 0.35,
      ox: 0,
      oz: 0.18,
      h: 1.77,
      mount: 0.38,
      parts: [
        { model: "shelf_B_large_decorated", y: 0.07 },
        { model: "shelf_B_large_decorated", y: 0.67 },
        { model: "shelf_B_large_decorated", y: 1.27 },
      ],
    },
    [{ kind: "read" }],
    "#7A5A3A",
    "Three rows of books, floor to head height.",
  ],
  ["book_set", "Stack of Books", "bookcases", 60, 1, top("book_set", [-0.39, 0.39, -0.18, 0.19], 0.5, 0.25), [{ kind: "read" }], "#8F4F4F", "A few books to read at the table."],
  ["book_single", "Old Tome", "bookcases", 35, 1, top("book_single", [-0.13, 0.13, -0.18, 0.19], 0.5, 0.25), [{ kind: "read" }], "#5A4F8F", "One old book, worn at the corners."],

  /* Wardrobes */
  ["wardrobe", "Oak Wardrobe", "wardrobes", 520, 6, procShape("wardrobe", "floor", true, 1.3, 0.65, 2.1), [{ kind: "wardrobe" }], "#7A5A3A", "Hang your outfits; change your look."],
  ["cabinet_medium", "Chest of Drawers", "wardrobes", 300, 4, floor("cabinet_medium", [-1, 1, -0.5, 0.5], 1), [{ kind: "wardrobe" }, surface(0.7)], "#9A7A55", "Drawers for clothes, a top for a lamp."],
  ["cabinet_medium_decorated", "Dresser", "wardrobes", 420, 6, floor("cabinet_medium_decorated", [-1, 1.04, -0.5, 0.5], 1.83), [{ kind: "wardrobe" }], "#9A7A55", "A dresser with a few things on top."],
  ["cabinet_small", "Nightstand", "wardrobes", 120, 2, floor("cabinet_small", [-0.5, 0.5, -0.5, 0.5], 1), [surface(0.7), { kind: "storage", slots: 4 }], "#9A7A55", "A bedside cabinet."],
  ["cabinet_small_decorated", "Decorated Nightstand", "wardrobes", 170, 3, floor("cabinet_small_decorated", [-0.54, 0.5, -0.5, 0.6], 1.62), [{ kind: "storage", slots: 4 }, admire("A few small treasures, arranged just so.")], "#9A7A55", "A bedside cabinet with ornaments."],

  /* Chests: the house chest (owner only) */
  ["trunk_small_A", "Small Trunk", "chests", 80, 1, floor("trunk_small_A", [-0.34, 0.34, -0.29, 0.29], 0.48), [{ kind: "chest", slots: 6 }], "#8A6A48", "A small trunk with a latch."],
  ["trunk_medium_A", "Trunk", "chests", 150, 1, floor("trunk_medium_A", [-0.48, 0.48, -0.44, 0.44], 0.73), [{ kind: "chest", slots: 10 }], "#8A6A48", "A travelling trunk."],
  ["trunk_large_A", "Large Trunk", "chests", 240, 2, floor("trunk_large_A", [-0.75, 0.75, -0.65, 0.65], 1), [{ kind: "chest", slots: 16 }], "#8A6A48", "A big trunk, iron at the corners."],
  ["trunk_large_B", "Iron-bound Trunk", "chests", 280, 2, floor("trunk_large_B", [-0.75, 0.75, -0.65, 0.65], 1), [{ kind: "chest", slots: 18 }], "#6A6A72", "A heavy trunk bound in iron."],
  ["chest", "Treasure Chest", "chests", 360, 2, floor("chest", [-0.85, 0.85, -0.7, 0.75], 1.3), [{ kind: "chest", slots: 24 }], "#8A6A48", "A proper treasure chest."],
  ["chest_gold", "Gilded Chest", "chests", 900, 5, floor("chest_gold", [-0.85, 0.85, -0.7, 0.75], 1.3), [{ kind: "chest", slots: 30 }], "#E8C46A", "Gold leaf on oak. It shows."],

  /* Lamps */
  ["lamp_standing", "Standing Lamp", "lamps", 160, 3, floor("lamp_standing", [-0.5, 0.5, -0.5, 0.5], 2.52), [light(6.5, 1.6)], "#E8C46A", "A tall lamp to light a room."],
  ["lamp_table", "Table Lamp", "lamps", 90, 2, top("lamp_table", [-0.5, 0.5, -0.5, 0.5], 1.02), [light(4.5, 0.55, 0.8)], "#E8C46A", "A small lamp for a table or nightstand."],
  ["torch_mounted", "Wall Torch", "lamps", 70, 1, wall("torch_mounted", [-0.28, 0.28], [-0.38, 0.68], [0, 0.62], 1.6), [light(6.5, 0.55, 1, FLAME)], "#FF8A3D", "A torch in an iron bracket."],

  /* Candles */
  ["candle_lit", "Candle", "candles", 20, 1, top("candle_lit", [-0.17, 0.17, -0.17, 0.16], 1.05), [light(2.6, 0.62, 0.5, FLAME)], "#EDE6D6", "One candle. Enough to read by."],
  ["candle_thin_lit", "Taper Candle", "candles", 25, 1, top("candle_thin_lit", [-0.1, 0.1, -0.1, 0.09], 1.05), [light(2.6, 0.62, 0.5, FLAME)], "#EDE6D6", "A thin taper in a holder."],
  ["candle_triple", "Candelabra", "candles", 70, 2, top("candle_triple", [-0.17, 0.33, -0.16, 0.23], 0.87), [light(4, 0.6, 0.8, FLAME)], "#E8C46A", "Three candles on one stand."],

  /* Fireplaces (stand against a wall) */
  ["hearth", "Stone Hearth", "fireplaces", 1200, 25, procShape("hearth", "wall", true, 2, 0.8, 2.2, 0), [light(9, 0.5, 1.6, FLAME)], "#8C8682", "A stone fireplace. The heart of a home."],
  ["grand_hearth", "Grand Fireplace", "fireplaces", 2600, 40, procShape("grand-hearth", "wall", true, 3, 1, 3, 0), [light(12, 0.6, 2, FLAME)], "#6E6862", "A great carved fireplace for a great hall."],

  /* Rugs */
  ["rug_oval_A", "Oval Rug", "rugs", 120, 3, rug("rug_oval_A"), [{ kind: "floorSit" }], "#B56E6E", "A soft oval rug."],
  ["rug_oval_B", "Blue Oval Rug", "rugs", 120, 3, rug("rug_oval_B"), [{ kind: "floorSit" }], "#6E8FB5", "A soft oval rug in blue."],
  ["rug_rectangle_A", "Woven Rug", "rugs", 150, 3, rug("rug_rectangle_A"), [{ kind: "floorSit" }], "#B5956E", "A woven rug."],
  ["rug_rectangle_B", "Patterned Rug", "rugs", 150, 3, rug("rug_rectangle_B"), [{ kind: "floorSit" }], "#8F6EB5", "A rug with a bold pattern."],
  ["rug_rectangle_stripes_A", "Striped Rug", "rugs", 170, 4, rug("rug_rectangle_stripes_A"), [{ kind: "floorSit" }], "#B56E6E", "A long striped runner."],
  ["rug_rectangle_stripes_B", "Banded Rug", "rugs", 170, 4, rug("rug_rectangle_stripes_B"), [{ kind: "floorSit" }], "#6EB58F", "A rug with broad bands."],

  /* Plants */
  ["cactus_small_A", "Small Cactus", "plants", 40, 2, top("cactus_small_A", [-0.25, 0.25, -0.25, 0.25], 0.55), [{ kind: "water" }], "#7CB56E", "Forgiving, if you forget to water it."],
  ["cactus_small_B", "Flowering Cactus", "plants", 50, 2, top("cactus_small_B", [-0.25, 0.25, -0.25, 0.25], 0.55), [{ kind: "water" }], "#B5E06E", "A small cactus with a flower."],
  ["cactus_medium_A", "Potted Cactus", "plants", 90, 4, top("cactus_medium_A", [-0.44, 0.44, -0.42, 0.42], 0.83), [{ kind: "water" }], "#7CB56E", "A cactus in a clay pot."],
  ["cactus_medium_B", "Tall Cactus", "plants", 100, 4, top("cactus_medium_B", [-0.44, 0.44, -0.42, 0.42], 0.83), [{ kind: "water" }], "#6EA05A", "A tall, proud cactus."],

  /* Curtains (windows with curtains, on a wall) */
  ["window_red", "Window with Red Curtains", "curtains", 260, 5, procShape("window", "wall", false, 1.6, 0.18, 1.6, 1.0), [{ kind: "curtain" }], "#B5484D", "A window with heavy red curtains."],
  ["window_blue", "Window with Blue Curtains", "curtains", 260, 5, procShape("window", "wall", false, 1.6, 0.18, 1.6, 1.0), [{ kind: "curtain" }], "#4D6EB5", "A window with blue curtains."],
  ["window_gold", "Window with Gold Curtains", "curtains", 320, 6, procShape("window", "wall", false, 1.6, 0.18, 1.6, 1.0), [{ kind: "curtain" }], "#E8C46A", "A window hung with golden curtains."],

  /* Trophies: show what the owner earned */
  ["sword_shield", "Delver's Crest", "trophies", 400, 4, wall("sword_shield", [-1.12, 1.12], [-0.82, 0.85], [-0.08, 0.25], 1.7), [{ kind: "trophy", record: "deepest" }], "#A0A4AE", "Crossed swords that remember your deepest floor."],
  ["sword_shield_gold", "Gilded Crest", "trophies", 1500, 8, wall("sword_shield_gold", [-1.12, 1.12], [-0.82, 0.85], [-0.08, 0.25], 1.7), [{ kind: "trophy", record: "bosses" }], "#E8C46A", "A golden crest for every boss behind you."],
  ["coin_stack_large", "Hoard of Coins", "trophies", 1000, 6, floor("coin_stack_large", [-0.72, 0.72, -0.82, 0.84], 1.16), [{ kind: "trophy", record: "rank" }], "#E8C46A", "A pile that tells of your rank and level."],
  ["pictureframe_standing_A", "Hunter's Tally", "trophies", 150, 2, top("pictureframe_standing_A", [-0.25, 0.25, -0.21, 0.17], 0.62), [{ kind: "trophy", record: "kills" }], "#B08A5A", "A framed tally of monsters slain."],
  ["pictureframe_standing_B", "Bounty Ledger", "trophies", 150, 2, top("pictureframe_standing_B", [-0.35, 0.35, -0.19, 0.17], 0.47), [{ kind: "trophy", record: "bounties" }], "#B08A5A", "A framed record of bounties collected."],
  ["banner_dragonslayer", "Dragonslayer's Pennant", "trophies", 800, 5, wall("banner_thin_red", [-0.55, 0.55], [0.56, 3.73], [0.35, 0.72], 0), [{ kind: "trophy", record: "dragons" }], "#E5484D", "A red pennant for each dragon you stood against."],

  /* Banners */
  ["banner_patternA_red", "Crimson Banner", "banners", 140, 3, wall("banner_patternA_red", [-0.75, 0.75], [0.53, 3.73], [0.38, 0.69], 0), [admire("Crimson for courage, so the old banner-makers say.")], "#B5484D", "A tall crimson banner."],
  ["banner_patternA_blue", "Tide Banner", "banners", 140, 3, wall("banner_patternA_blue", [-0.75, 0.75], [0.53, 3.73], [0.38, 0.69], 0), [admire("Blue as deep water, calm as a held breath.")], "#4D6EB5", "A tall blue banner."],
  ["banner_patternB_green", "Forest Banner", "banners", 140, 3, wall("banner_patternB_green", [-0.75, 0.75], [0.53, 3.73], [0.38, 0.69], 0), [admire("Green for the Old Forest, which was here first.")], "#5A8F4F", "A banner the green of the Old Forest."],
  ["banner_patternC_yellow", "Sun Banner", "banners", 140, 3, wall("banner_patternC_yellow", [-0.75, 0.75], [0.53, 3.73], [0.38, 0.69], 0), [admire("Gold for the dawn over Aetheria.")], "#E8C46A", "A golden banner."],
  ["banner_shield_red", "Shield Banner", "banners", 180, 4, wall("banner_shield_red", [-1.12, 1.12], [0.53, 3.73], [0.32, 0.69], 0), [admire("A shield sewn in thread: a promise to stand firm.")], "#B5484D", "A broad banner with a shield on it."],
  ["banner_triple_blue", "Triple Banner", "banners", 260, 5, wall("banner_triple_blue", [-1.85, 1.85], [0.53, 3.73], [0.35, 0.72], 0), [admire("Three banners, one house.")], "#4D6EB5", "Three banners hung side by side."],

  /* Pictures */
  ["pictureframe_small_A", "Small Painting", "pictures", 60, 1, wall("pictureframe_small_A", [-0.25, 0.25], [-0.3, 0.3], [0, 0.2], 1.6), [admire("A little painting of a quiet street. [Placeholder]")], "#B08A5A", "A small painting in a plain frame."],
  ["pictureframe_small_B", "Small Landscape", "pictures", 60, 1, wall("pictureframe_small_B", [-0.35, 0.35], [-0.22, 0.22], [0, 0.2], 1.6), [admire("Hills under a wide sky. [Placeholder]")], "#B08A5A", "A small landscape."],
  ["pictureframe_small_C", "Small Still Life", "pictures", 60, 1, wall("pictureframe_small_C", [-0.25, 0.25], [-0.25, 0.25], [0, 0.2], 1.6), [admire("A bowl of fruit, painted with care. [Placeholder]")], "#B08A5A", "A small still life."],
  ["pictureframe_medium", "Framed Sketch", "pictures", 120, 2, wall("pictureframe_medium", [-0.35, 0.35], [-0.45, 0.45], [0, 0.2], 1.8), [admire("A charcoal sketch of the Portal Gate. [Placeholder]")], "#B08A5A", "A sketch in a wooden frame."],
  ["pictureframe_large_A", "Portrait", "pictures", 200, 3, wall("pictureframe_large_A", [-0.5, 0.51], [-0.6, 0.6], [0, 0.2], 1.9), [admire("A stern ancestor, or someone's. [Placeholder]")], "#B08A5A", "A tall portrait."],
  ["pictureframe_large_B", "Landscape Painting", "pictures", 280, 4, wall("pictureframe_large_B", [-1, 1], [-0.6, 0.6], [0, 0.2], 1.9), [admire("Aetheria's towers at dusk. [Placeholder]")], "#B08A5A", "A wide painting of the capital."],
  ["pillar_decorated", "Carved Pillar", "pictures", 450, 5, floor("pillar_decorated", [-1.12, 1.12, -0.75, 0.96], 4), [admire("Old stone, carved by patient hands.")], "#8C8682", "A carved stone pillar."],

  /* Mirrors */
  ["mirror_standing", "Standing Mirror", "mirrors", 350, 3, procShape("mirror", "floor", true, 0.8, 0.4, 1.9), [{ kind: "mirror" }], "#A0B4C8", "A full-length mirror on a stand."],
  ["mirror_wall", "Wall Mirror", "mirrors", 260, 2, procShape("wall-mirror", "wall", false, 0.8, 0.08, 1.2, 1.0), [{ kind: "mirror" }], "#A0B4C8", "An oval mirror for the wall."],

  /* Training dummies (used in a furnished training room) */
  ["dummy", "Training Dummy", "dummies", 300, 1, procShape("dummy", "floor", true, 0.8, 0.8, 1.8), [{ kind: "train", armour: 0 }], "#B08A5A", "Straw and sacking. It never hits back."],
  ["dummy_heavy", "Armoured Dummy", "dummies", 700, 2, procShape("heavy-dummy", "floor", true, 0.9, 0.9, 1.9), [{ kind: "train", armour: 0.3 }], "#8C8682", "Plate on a post: see what armour does to your blows."],

  /* Pantry and storage */
  ["barrel_small", "Small Barrel", "pantry", 60, 1, floor("barrel_small", [-0.5, 0.5, -0.5, 0.5], 1.02), [{ kind: "storage", slots: 5 }], "#8A6A48", "A small barrel for dry goods."],
  ["barrel_large", "Large Barrel", "pantry", 120, 1, floor("barrel_large", [-0.9, 0.9, -0.9, 0.9], 2), [{ kind: "storage", slots: 10 }], "#8A6A48", "A big barrel."],
  ["barrel_small_stack", "Barrel Stack", "pantry", 140, 1, floor("barrel_small_stack", [-0.93, 0.93, -0.5, 0.5], 1.77), [{ kind: "storage", slots: 12 }], "#8A6A48", "Three small barrels, stacked."],
  ["box_small", "Crate", "pantry", 50, 0, floor("box_small", [-0.5, 0.5, -0.5, 0.5], 1), [{ kind: "storage", slots: 5 }, surface(0.7)], "#9A7A55", "A wooden crate."],
  ["box_large", "Large Crate", "pantry", 90, 0, floor("box_large", [-0.75, 0.75, -0.75, 0.75], 1.5), [{ kind: "storage", slots: 8 }], "#9A7A55", "A big wooden crate."],
  ["crates_stacked", "Crate Stack", "pantry", 160, 0, floor("crates_stacked", [-1.09, 1, -1.16, 1.09], 2.14), [{ kind: "storage", slots: 14 }], "#9A7A55", "Crates stacked to the shoulder."],
  ["keg", "Ale Keg", "pantry", 220, 3, floor("keg", [-0.9, 0.9, -0.98, 1.02], 2.05), [{ kind: "drink" }], "#7A5A3A", "A keg of good ale on a stand."],
  ["plate_food_A", "Hearty Meal", "pantry", 60, 1, top("plate_food_A", [-0.54, 0.49, -0.49, 0.48], 0.79), [{ kind: "meal" }], "#C98A4A", "Roast and bread on a plate."],
  ["plate_food_B", "Bread and Cheese", "pantry", 40, 1, top("plate_food_B", [-0.49, 0.49, -0.49, 0.48], 0.24), [{ kind: "meal" }], "#E0C070", "A simple plate."],
  ["bottle_A_labeled_brown", "Bottle of Ale", "pantry", 25, 0, top("bottle_A_labeled_brown", [-0.18, 0.18, -0.18, 0.18], 0.89), [{ kind: "drink" }], "#7A5A3A", "A brown bottle with a label."],
  ["bottle_A_labeled_green", "Bottle of Wine", "pantry", 30, 0, top("bottle_A_labeled_green", [-0.18, 0.18, -0.18, 0.18], 0.89), [{ kind: "drink" }], "#4F8F5A", "A green bottle of something red."],
];

function build(rows: Row[]): Record<string, DecorDef> {
  const out: Record<string, DecorDef> = {};
  for (const [id, name, category, price, comfort, shape, uses, color, blurb] of rows) {
    if (out[id]) throw new Error(`decor ${id} listed twice`);
    out[id] = { id, name, category, price, comfort, ...shape, uses, color, blurb };
  }
  return out;
}

/** Every decor item by id. */
export const DECOR: Readonly<Record<string, DecorDef>> = build(ROWS);
export const DECOR_LIST: readonly DecorDef[] = Object.values(DECOR);
export const isDecorId = (v: unknown): v is string => typeof v === "string" && Object.prototype.hasOwnProperty.call(DECOR, v);

/** A use of an item (the first of that kind), or undefined. */
export function useOf<K extends DecorUseKind>(def: DecorDef, kind: K): Extract<DecorUse, { kind: K }> | undefined {
  return def.uses.find((u) => u.kind === kind) as Extract<DecorUse, { kind: K }> | undefined;
}
export const hasUse = (def: DecorDef, kind: DecorUseKind) => def.uses.some((u) => u.kind === kind);

/** Every model the catalogue draws (interiors.glb must hold them; a server test checks). */
export const DECOR_MODELS: readonly string[] = [...new Set(DECOR_LIST.flatMap((d) => (d.parts ?? []).map((p) => p.model)))];

/* ---------- Room purposes ---------- */

export type RoomPurpose = "bedroom" | "living" | "kitchen" | "study" | "storage" | "trophy" | "training";
export const ROOM_PURPOSE_IDS: readonly RoomPurpose[] = ["bedroom", "living", "kitchen", "study", "storage", "trophy", "training"];
export const isRoomPurpose = (v: unknown): v is RoomPurpose => typeof v === "string" && (ROOM_PURPOSE_IDS as readonly string[]).includes(v);

/** One thing a room needs to count as furnished: `count` items with any of these uses, or in any of these categories. */
export interface PurposeNeed {
  uses?: DecorUseKind[];
  categories?: DecorCategory[];
  count: number;
  label: string;
}

/** Does an item count towards a need? */
export const meetsNeed = (def: DecorDef, need: PurposeNeed) => (need.uses ?? []).some((u) => hasUse(def, u)) || (need.categories ?? []).includes(def.category);

export interface PurposeDef {
  id: RoomPurpose;
  name: string;
  /** What it's for, in a line. */
  blurb: string;
  needs: PurposeNeed[];
  /** What a furnished room of this purpose gives (placeholder numbers: DECOR_RULES). */
  benefit: string;
  /** Catalogue sections the room suggests. */
  suggests: DecorCategory[];
}

/**
 * Room purposes. A room set to a purpose suggests matching items, and once
 * it has everything in `needs` it's furnished and its benefit applies (one
 * furnished room of a purpose is enough; more don't stack). Benefits are
 * placeholders (docs/decisions.md).
 */
export const ROOM_PURPOSES: Readonly<Record<RoomPurpose, PurposeDef>> = {
  bedroom: {
    id: "bedroom",
    name: "Bedroom",
    blurb: "Somewhere to sleep well.",
    needs: [
      { uses: ["bed"], count: 1, label: "a bed" },
      { uses: ["light"], count: 1, label: "a lamp or candle" },
      { categories: ["rugs"], count: 1, label: "a rug" },
    ],
    benefit: "Sleeping here makes the well-rested bonus 25% stronger.",
    suggests: ["beds", "wardrobes", "lamps", "candles", "rugs", "mirrors", "curtains"],
  },
  living: {
    id: "living",
    name: "Living room",
    blurb: "Where guests sit and talk.",
    needs: [
      { uses: ["sit"], count: 2, label: "two seats" },
      { uses: ["surface", "meal"], count: 1, label: "a table" },
      { uses: ["light"], count: 1, label: "a light" },
    ],
    benefit: "The whole house's comfort score is 20% higher.",
    suggests: ["sofas", "chairs", "tables", "rugs", "fireplaces", "pictures", "lamps", "plants"],
  },
  kitchen: {
    id: "kitchen",
    name: "Kitchen",
    blurb: "Food, drink and a table to share them.",
    needs: [
      { uses: ["meal"], count: 1, label: "a meal (a laid table or a plate)" },
      { uses: ["sit"], count: 1, label: "a seat" },
      { categories: ["pantry"], uses: ["drink"], count: 1, label: "something from the pantry" },
    ],
    benefit: "Eating here makes you well fed (mana returns 15% faster for an hour), once a game day.",
    suggests: ["tables", "chairs", "pantry", "candles", "shelves"],
  },
  study: {
    id: "study",
    name: "Study",
    blurb: "Books, a desk and a good light.",
    needs: [
      { uses: ["read"], count: 1, label: "a bookcase or books" },
      { uses: ["surface", "meal"], count: 1, label: "a desk or table" },
      { uses: ["sit"], count: 1, label: "a chair" },
      { uses: ["light"], count: 1, label: "a light" },
    ],
    benefit: "Your elemental mastery grows 5% faster.",
    suggests: ["bookcases", "tables", "chairs", "lamps", "candles", "rugs"],
  },
  storage: {
    id: "storage",
    name: "Storage room",
    blurb: "Chests, crates and shelves.",
    needs: [
      { uses: ["chest"], count: 1, label: "a chest" },
      { uses: ["storage"], count: 2, label: "two shelves, barrels or crates" },
    ],
    benefit: "Your house chest holds 20 more.",
    suggests: ["chests", "pantry", "shelves"],
  },
  trophy: {
    id: "trophy",
    name: "Trophy room",
    blurb: "Show off what you've done.",
    needs: [
      { uses: ["trophy"], count: 2, label: "two trophies" },
      { categories: ["banners", "pictures"], count: 1, label: "a banner or a painting" },
    ],
    benefit: "Pride: 3% more Nexium found in Terra and the wilds.",
    suggests: ["trophies", "banners", "pictures", "lamps"],
  },
  training: {
    id: "training",
    name: "Training room",
    blurb: "Room to practise.",
    needs: [
      { uses: ["train"], count: 1, label: "a training dummy" },
      { uses: ["light"], count: 1, label: "a light" },
    ],
    benefit: "Training dummies can be used: practise your skills and see the numbers.",
    suggests: ["dummies", "lamps", "banners", "rugs", "mirrors"],
  },
};

/* ---------- The house library ---------- */

/**
 * What bookcases hold. PLACEHOLDER TEXT (docs/decisions.md): short, general
 * entries in the spirit of canon, to be replaced by the owner's own. They
 * never touch the Architect's secrets or what lies behind the sealed door.
 */
export const BOOK_ENTRIES: ReadonlyArray<{ id: string; title: string; text: string }> = [
  {
    id: "first-steps",
    title: "A Legend's First Steps [Placeholder]",
    text: "Every Legend begins as a human on Aetheria. What you become after that is a matter of training, rank and choice. Begin with the guilds of the capital, and listen to your trainer.",
  },
  {
    id: "on-nexium",
    title: "On Nexium [Placeholder]",
    text: "Nexium pays for training, potions, gear and rank trials. It is found in Terra, won from bosses and earned in honest work. Spend it on what makes you stronger; the best gear is never sold.",
  },
  {
    id: "the-warden",
    title: "Notes on the Warden of the First Gate [Placeholder]",
    text: "The guardian of Terra's tenth floor. Those who have faced it say: watch the ground before it leaps, and never stand where the circle shows.",
  },
  {
    id: "terra-depths",
    title: "A Delver's Rule [Placeholder]",
    text: "What you carry in Terra is not yours until you bank it. Reach a checkpoint floor or leave by the gate. Fall, and the floor keeps what you found.",
  },
  {
    id: "martial-ranks",
    title: "The Martial Arts Ranks [Placeholder]",
    text: "Levels come from experience; ranks are earned. A trial, a fee and a trainer's word stand between one rank and the next.",
  },
  {
    id: "constructs",
    title: "A Field Guide to Constructs [Placeholder]",
    text: "Made things do not tire and do not fear. Find the joint, the seam, the rune that binds them, and strike there.",
  },
  {
    id: "the-capital",
    title: "A Walk Through Aetheria [Placeholder]",
    text: "The Swordmaster's Guild, the Mage Tower, the Grand Library, the Church, the market and the Portal Gate: a Legend can spend a lifetime in the capital and still find new streets.",
  },
  {
    id: "hearth-and-home",
    title: "Hearth and Home [Placeholder]",
    text: "A Legend who sleeps well fights well. A warm house, a soft bed and a lamp in the window are worth more than they cost.",
  },
];

/* ---------- Rules (placeholder numbers) ---------- */

export const DECOR_RULES = {
  /** Positions snap to this grid (metres); items turn in quarter turns. */
  grid: 0.25,
  /** Selling an item back gives this share of its catalogue price (gifted and starter items sell for nothing). */
  sellBack: 0.5,
  /** Items placed in one room, at most. */
  maxPerRoom: 40,
  /** Items in house storage, at most. */
  maxStored: 150,
  /** Legends who may decorate a house besides its owner. */
  maxEditors: 10,
  /** Decor gifts one Legend may send in a game day. */
  giftsPerDay: 10,
  /** How close (metres, from the item's edge) a Legend must stand to use an item. */
  reach: 1.6,
  /** Seconds of sleep before resting takes effect. */
  sleepSeconds: 5,
  /** The well-rested bonus: extra XP from monsters, floors and bosses for this long (real minutes). */
  restedMinutes: 60,
  /** Its size: base + comfort × perComfort, at most max (then × bedroom perk). */
  restedBase: 0.05,
  restedPerComfort: 0.0005,
  restedMax: 0.25,
  /** A bed checkpoint counts as recent for this long (canon: "a recent checkpoint"), real hours. */
  checkpointHours: 24,
  /** Copies of the same item: each further copy adds this share of the one before's comfort (1, 0.5, 0.25 …). */
  copyFalloff: 0.5,
  /** Watered plants count this many times their comfort for the rest of the game day. */
  wateredComfort: 2,
  /** Room benefits. */
  bedroomRested: 1.25,
  livingComfort: 1.2,
  fedMinutes: 60,
  fedManaRegen: 0.15,
  studyMastery: 0.05,
  storageSlots: 20,
  trophyNexium: 0.03,
  /** The house chest's own space before chests and storage add to it. */
  baseChestSlots: 0,
  /** Edits are saved this long after the last one (and when the house comes down), ms. */
  saveDelayMs: 2500,
  /** Interactions (sitting, switching, practising) per Legend per second, at most. */
  usesPerSecond: 4,
} as const;
