// Maps an appearance recipe onto the KayKit Adventurers parts (no three.js
// here, so the 2D fallback can share it).
//
// Files come from tools/models/build.mjs; keep the mesh names in sync with it.

import { colorOf, HAIR_COLORS, OUTFIT_COLORS, SKIN_TONES, type AppearanceRecipe, type ClassId } from "@eternal-nexus/shared";

export type BundleId = "knight" | "mage" | "rogue" | "ranger" | "barbarian";

export const BUNDLE_URL: Record<BundleId, string> = {
  knight: "/models/legend-knight.glb",
  mage: "/models/legend-mage.glb",
  rogue: "/models/legend-rogue.glb",
  ranger: "/models/legend-ranger.glb",
  barbarian: "/models/legend-barbarian.glb",
};
/** Skeleton + animation clips; every Legend is built on this rig. */
export const ANIMS_URL = "/models/legend-anims.glb";

/**
 * What the Legend is doing; "air" plays the pack's jump start, air loop and
 * landing; "dead" falls and stays down; "spawn" rises from the ground (monsters).
 */
export type AnimationName = "idle" | "walk" | "run" | "air" | "dead" | "spawn";
/** Short actions played over the current state, then back to it (combat). */
export type OneShotName = "attack" | "cast" | "hit";
/** Every clip the avatar uses, by internal name. */
export type ClipName = "idle" | "walk" | "run" | "jumpStart" | "jumpAir" | "jumpLand" | "attack" | "cast" | "hit" | "dead" | "spawn";
export const CLIP_NAMES: Record<ClipName, string> = {
  idle: "Idle_A",
  walk: "Walking_A",
  run: "Running_A",
  jumpStart: "Jump_Start",
  jumpAir: "Jump_Idle",
  jumpLand: "Jump_Land",
  // The free pack has no weapon swings: Throw reads as a strike or a shot, Use_Item as casting.
  attack: "Throw",
  cast: "Use_Item",
  hit: "Hit_A",
  dead: "Death_A",
  spawn: "Spawn_Ground",
};

/**
 * How a part's texture is recoloured:
 *  head   → skin + hair (and dye, for the hood)
 *  outfit → skin (hands, bare arms) + dye
 *  hat    → dye only
 *  gear   → untouched
 */
export type PartRole = "head" | "outfit" | "hat" | "gear";

export interface MeshPart {
  bundle: BundleId;
  mesh: string;
  role: PartRole;
}

export interface GearPart {
  bundle: BundleId;
  node: string;
  /** Hand slot bone the weapon attaches to. */
  slot: "handslot.r" | "handslot.l";
  /**
   * How the weapon should sit in the idle pose, as an XYZ Euler in character
   * space (Legend faces +Z, up is +Y). The pack's weapons point along +Y; the
   * attach rotation is derived from this so it follows the hand afterwards.
   */
  pose: [number, number, number];
  /** Slide the weapon along its own length (pack units), e.g. so a staff doesn't sink into the floor. */
  lift?: number;
}

/** Hair style index → pack head (+ optional headwear). Face and hair come with the head. */
const HEADS: ReadonlyArray<{ head: MeshPart; hat?: MeshPart; dyeHead?: boolean }> = [
  { head: { bundle: "knight", mesh: "Knight_Head", role: "head" } }, // Short crop
  { head: { bundle: "rogue", mesh: "Rogue_Head", role: "head" } }, // Wavy
  { head: { bundle: "mage", mesh: "Mage_Head", role: "head" } }, // Long
  { head: { bundle: "ranger", mesh: "Ranger_Head", role: "head" } }, // Swept & goatee
  { head: { bundle: "barbarian", mesh: "Barbarian_Head", role: "head" } }, // Bald & bearded
  { head: { bundle: "rogue", mesh: "RogueHooded_Head", role: "head" }, dyeHead: true }, // Hood (takes the outfit colour)
  { head: { bundle: "mage", mesh: "Mage_Head", role: "head" }, hat: { bundle: "mage", mesh: "Mage_Hat", role: "hat" } }, // Wizard hat
  { head: { bundle: "knight", mesh: "Knight_Head", role: "head" }, hat: { bundle: "knight", mesh: "Knight_Helmet", role: "hat" } }, // Knight's helm
];

/** Outfit index → pack costume. */
const OUTFITS: ReadonlyArray<{ bundle: BundleId; prefix: string; cape: boolean }> = [
  { bundle: "ranger", prefix: "Ranger", cape: true }, // Ranger tunic
  { bundle: "mage", prefix: "Mage", cape: true }, // Mage robe
  { bundle: "rogue", prefix: "Rogue", cape: true }, // Rogue leathers
  { bundle: "barbarian", prefix: "Barbarian", cape: false }, // Barbarian furs
  { bundle: "knight", prefix: "Knight", cape: true }, // Knight plate
];

const GEAR: Record<ClassId, GearPart[]> = {
  // Blade up, tilted forward and slightly outward (the Legend's right is -X).
  swordsman: [{ bundle: "knight", node: "sword_1handed", slot: "handslot.r", pose: [0.3, 0, 0.25] }],
  // Upright staff, raised so its foot rests on the ground.
  mage: [{ bundle: "mage", node: "staff", slot: "handslot.r", pose: [0, 0, 0], lift: 0.3 }],
  // Closest gadget-like items in the pack: a hand crossbow (pointing forward) and a smoke bomb.
  merchant: [
    { bundle: "rogue", node: "crossbow_1handed", slot: "handslot.r", pose: [0, 0, 0] },
    { bundle: "rogue", node: "smokebomb", slot: "handslot.l", pose: [0, 0, 0] },
  ],
};

/**
 * Texture swatches. Every pack texture is an 8 × 4 grid of vertical gradients
 * (column, row). Skin and hair sit in the same cells in every texture; the
 * "dye" cells are each costume's main colour (capes, robes, belts).
 */
export const SKIN_CELL: Cell = [0, 0];
export const HAIR_CELL: Cell = [1, 0];
export type Cell = readonly [col: number, row: number];
export const DYE_CELLS: Record<BundleId, readonly Cell[]> = {
  knight: [[0, 1]], // cape, gem
  mage: [
    [0, 1], // robe
    [1, 1], // hat
    [2, 1], // cape
  ],
  rogue: [
    [0, 1], // tunic
    [1, 1], // cape, hood
  ],
  ranger: [[0, 1]], // scarf, cape
  barbarian: [
    [6, 0], // belt, bracers
    [7, 1], // trousers
  ],
};

export interface LegendColors {
  skin: string;
  hair: string;
  dye: string;
}

export interface LegendLayout {
  parts: MeshPart[];
  gear: GearPart[];
  /** The head takes the outfit colour too (the hood). */
  dyeHead: boolean;
  colors: LegendColors;
  /** Files to download for this Legend. */
  bundles: BundleId[];
  headScale: [number, number, number];
  /** Chest scale for the body build (x, y, z). */
  buildScale: [number, number, number];
}

const HEAD_SCALES: ReadonlyArray<[number, number, number]> = [
  [1, 1, 1], // Round
  [0.94, 1.08, 0.96], // Tall
  [1.08, 0.93, 1.02], // Wide
];
const BUILD_SCALES: ReadonlyArray<[number, number, number]> = [
  [0.9, 1, 0.92], // Slim
  [1, 1, 1], // Standard
  [1.14, 1.02, 1.1], // Sturdy
];

export function layoutFor(recipe: AppearanceRecipe, classId: ClassId): LegendLayout {
  const head = HEADS[recipe.hs] ?? HEADS[0]!;
  const outfit = OUTFITS[recipe.of] ?? OUTFITS[0]!;
  const outfitParts: MeshPart[] = ["Body", "ArmLeft", "ArmRight", "LegLeft", "LegRight", ...(outfit.cape ? ["Cape"] : [])].map((p) => ({
    bundle: outfit.bundle,
    mesh: `${outfit.prefix}_${p}`,
    role: "outfit" as const,
  }));
  const parts = [head.head, ...(head.hat ? [head.hat] : []), ...outfitParts];
  const gear = GEAR[classId];
  const bundles = [...new Set([...parts.map((p) => p.bundle), ...gear.map((g) => g.bundle)])];
  return {
    parts,
    gear,
    dyeHead: Boolean(head.dyeHead),
    colors: {
      skin: colorOf(SKIN_TONES, recipe.sk),
      hair: colorOf(HAIR_COLORS, recipe.hc),
      dye: colorOf(OUTFIT_COLORS, recipe.oc),
    },
    bundles,
    headScale: HEAD_SCALES[recipe.hd] ?? HEAD_SCALES[0]!,
    buildScale: BUILD_SCALES[recipe.bd] ?? BUILD_SCALES[1]!,
  };
}
