// Maps an appearance recipe onto the KayKit Adventurers parts (no three.js
// here, so the 2D fallback can share it).
//
// Files come from tools/models/build.mjs; keep the mesh names in sync with it.

import type { MoveName } from "./moves";
import {
  colorOf,
  HAIR_COLORS,
  OUTFIT_COLORS,
  SKIN_TONES,
  RARITY,
  type AppearanceRecipe,
  type ClassId,
  type GearLookRecipe,
  type MonsterLook,
  type SkeletonBody,
  type SkeletonGear,
} from "@eternal-nexus/shared";

/** The Adventurers pack's five costumes, and the Skeletons pack (Terra's monsters). */
export type BundleId = "knight" | "mage" | "rogue" | "ranger" | "barbarian" | "skeleton" | "arms";

export const BUNDLE_URL: Record<BundleId, string> = {
  knight: "/models/legend-knight.glb",
  mage: "/models/legend-mage.glb",
  rogue: "/models/legend-rogue.glb",
  ranger: "/models/legend-ranger.glb",
  barbarian: "/models/legend-barbarian.glb",
  skeleton: "/models/legend-skeleton.glb",
  arms: "/models/legend-arms.glb",
};
/** Skeleton + animation clips; every Legend is built on this rig. */
export const ANIMS_URL = "/models/legend-anims.glb";

/**
 * What the Legend is doing; "air" plays the pack's jump start, air loop and
 * landing; "dead" falls and stays down; "spawn" rises from the ground (monsters).
 */
export type AnimationName = "idle" | "walk" | "run" | "air" | "dead" | "spawn";
/** Short actions played over the current state, then back to it (combat, Denizens' routines): moves.ts. */
export type OneShotName = MoveName;
/** Every clip the avatar uses, by internal name. */
export type ClipName =
  | "idle"
  | "idleB"
  | "walk"
  | "run"
  | "jumpStart"
  | "jumpAir"
  | "jumpLand"
  | "attack"
  | "cast"
  | "hit"
  | "hitB"
  | "dead"
  | "deadB"
  | "spawn"
  | "interact"
  | "pickUp";
export const CLIP_NAMES: Record<ClipName, string> = {
  idle: "Idle_A",
  idleB: "Idle_B",
  walk: "Walking_A",
  run: "Running_A",
  jumpStart: "Jump_Start",
  jumpAir: "Jump_Idle",
  jumpLand: "Jump_Land",
  // The free pack has no weapon swings: Throw reads as a strike or a shot, Use_Item as casting.
  attack: "Throw",
  cast: "Use_Item",
  hit: "Hit_A",
  hitB: "Hit_B",
  dead: "Death_A",
  deadB: "Death_B",
  spawn: "Spawn_Ground",
  interact: "Interact",
  pickUp: "PickUp",
};

/**
 * How a part's texture is recoloured:
 *  head   → skin + hair (and dye, for the hood)
 *  outfit → skin (hands, bare arms) + dye
 *  hat    → dye only
 *  gear   → untouched
 *  glow   → a flat glowing colour (a skeleton's eyes), untouched by tints
 */
export type PartRole = "head" | "outfit" | "hat" | "gear" | "glow";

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
  arms: [], // weapons keep their colours
  barbarian: [
    [6, 0], // belt, bracers
    [7, 1], // trousers
  ],
  skeleton: [], // monsters are tinted whole instead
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
  /** A Rare-or-better weapon glows in its rarity's colour. */
  weaponGlow?: string;
  /** The weapon carries a glowing orb (the finest staffs). */
  weaponOrb?: boolean;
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

/** Weapons by model name (growth/gear.ts weaponModel): the starter weapons, and the bigger ones in legend-arms.glb. */
const WEAPONS: Record<string, GearPart[]> = {
  sword_1handed: GEAR.swordsman,
  sword_2handed: [{ bundle: "arms", node: "sword_2handed", slot: "handslot.r", pose: [0.3, 0, 0.25] }],
  sword_2handed_color: [{ bundle: "arms", node: "sword_2handed_color", slot: "handslot.r", pose: [0.3, 0, 0.25] }],
  staff: GEAR.mage,
  "staff+book": [...GEAR.mage, { bundle: "arms", node: "spellbook_open", slot: "handslot.l", pose: [-0.6, 0, 0] }],
  "staff+orb": [...GEAR.mage, { bundle: "arms", node: "spellbook_open", slot: "handslot.l", pose: [-0.6, 0, 0] }],
  crossbow_1handed: GEAR.merchant,
  crossbow_2handed: [
    { bundle: "arms", node: "crossbow_2handed", slot: "handslot.r", pose: [0, 0, 0] },
    { bundle: "rogue", node: "smokebomb", slot: "handslot.l", pose: [0, 0, 0] },
  ],
};

/** Headgear styles (gear.ts GearLook head): which pack head and headwear show. Index into HEADS. */
const HEADGEAR: Record<NonNullable<GearLookRecipe["h"]>, number> = { hood: 5, hat: 6, helm: 7 };

/**
 * `unarmed`: no weapon in hand (Commander Rorik teaches unarmed combat).
 * `gear`: equipped gear's look; it replaces the class's starter weapon, the
 * headwear and the outfit where the pack has a matching part (hair colour,
 * skin and dye stay the Legend's own).
 */
export function layoutFor(recipe: AppearanceRecipe, classId: ClassId, unarmed = false, gear: GearLookRecipe = {}): LegendLayout {
  const head = HEADS[gear.h ? HEADGEAR[gear.h] : recipe.hs] ?? HEADS[0]!;
  const outfit = OUTFITS[gear.b ?? recipe.of] ?? OUTFITS[0]!;
  const outfitParts: MeshPart[] = ["Body", "ArmLeft", "ArmRight", "LegLeft", "LegRight", ...(outfit.cape ? ["Cape"] : [])].map((p) => ({
    bundle: outfit.bundle,
    mesh: `${outfit.prefix}_${p}`,
    role: "outfit" as const,
  }));
  const parts = [head.head, ...(head.hat ? [head.hat] : []), ...outfitParts];
  const weapon = unarmed ? [] : (gear.w && WEAPONS[gear.w]) || GEAR[classId];
  // A weapon of another class's kind (a stale look) falls back to the class's own.
  const fits = weapon.length === 0 || unarmed || weaponFitsClass(gear.w, classId);
  const arms = fits ? weapon : GEAR[classId];
  const bundles = [...new Set([...parts.map((p) => p.bundle), ...arms.map((g) => g.bundle)])];
  const rarity = gear.r && gear.r !== "common" && fits && !unarmed ? RARITY[gear.r].color : undefined;
  return {
    weaponGlow: rarity,
    weaponOrb: gear.w === "staff+orb" && fits && !unarmed,
    parts,
    gear: arms,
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

function weaponFitsClass(model: string | undefined, classId: ClassId): boolean {
  if (!model) return true;
  if (classId === "swordsman") return model.startsWith("sword");
  if (classId === "mage") return model.startsWith("staff");
  return model.startsWith("crossbow");
}

/* ---------- Terra's monsters: the KayKit Skeletons pack ---------- */

/** Each skeleton body's meshes (tools/models/build.mjs → legend-skeleton.glb). */
const SKELETON_PARTS: Record<SkeletonBody, string[]> = {
  warrior: ["Body", "ArmLeft", "ArmRight", "LegLeft", "LegRight", "Head", "Jaw", "Helmet", "Cloak"],
  mage: ["Body", "ArmLeft", "ArmRight", "LegLeft", "LegRight", "Skull", "Jaw", "Hat"],
  minion: ["Body", "ArmLeft", "ArmRight", "LegLeft", "LegRight", "Head", "Jaw", "Cloak"],
  rogue: ["Body", "ArmLeft", "ArmRight", "LegLeft", "LegRight", "Head", "Jaw", "Hood", "Cape"],
};

const SKELETON_GEAR: Record<SkeletonGear, { node: string; pose: [number, number, number]; lift?: number; shield?: boolean }> = {
  axe: { node: "Skeleton_Axe", pose: [0.3, 0, 0.25] },
  blade: { node: "Skeleton_Blade", pose: [0.3, 0, 0.25] },
  crossbow: { node: "Skeleton_Crossbow", pose: [0, 0, 0] },
  staff: { node: "Skeleton_Staff", pose: [0, 0, 0], lift: 0.3 },
  shield_large_a: { node: "Skeleton_Shield_Large_A", pose: [0, 0, 0], shield: true },
  shield_large_b: { node: "Skeleton_Shield_Large_B", pose: [0, 0, 0], shield: true },
  shield_small_a: { node: "Skeleton_Shield_Small_A", pose: [0, 0, 0], shield: true },
  shield_small_b: { node: "Skeleton_Shield_Small_B", pose: [0, 0, 0], shield: true },
};

/** A monster's parts on the shared rig: a skeleton body, its eyes glowing, gear in hand (first right, then left). */
export function monsterLayout(look: MonsterLook): LegendLayout {
  const body = look.body === "crystal" ? "minion" : look.body;
  const prefix = `Skeleton_${body[0]!.toUpperCase()}${body.slice(1)}`;
  const parts: MeshPart[] = [
    ...SKELETON_PARTS[body].map((p) => ({ bundle: "skeleton" as const, mesh: `${prefix}_${p}`, role: "gear" as const })),
    { bundle: "skeleton", mesh: `${prefix}_Eyes`, role: "glow" },
  ];
  const gear: GearPart[] = look.gear.slice(0, 2).map((g, i) => {
    const def = SKELETON_GEAR[g];
    // A shield always goes on the left arm; otherwise the first item is in the right hand.
    const slot = def.shield || i === 1 ? "handslot.l" : "handslot.r";
    return { bundle: "skeleton", node: def.node, slot, pose: def.pose, lift: def.lift };
  });
  return {
    parts,
    gear,
    dyeHead: false,
    colors: { skin: look.tint, hair: look.tint, dye: look.glow },
    bundles: ["skeleton"],
    headScale: [1, 1, 1],
    buildScale: [1, 1, 1],
  };
}
