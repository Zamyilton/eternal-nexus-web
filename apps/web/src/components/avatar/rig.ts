import {
  CLASSES,
  colorOf,
  HAIR_COLORS,
  OUTFIT_COLORS,
  SKIN_TONES,
  type AppearanceRecipe,
  type ClassId,
  type WeaponKind,
} from "@eternal-nexus/shared";
import { shade } from "@/lib/color";

// Chibi proportions. Units are metres-ish; the origin is between the feet and
// the Legend faces +Z. Total height ≈ 1.6 with a head about 45% of that.
//
// Anchor points are fixed so any part — procedural today, a Blender GLB later —
// lines up the same way. A GLB part should be modelled facing +Z with its
// origin at the matching anchor.
export const RIG = {
  hipY: 0.36,
  legX: 0.1,
  torsoY: 0.58,
  torsoRadius: 0.25,
  shoulderY: 0.72,
  armLength: 0.33,
  headY: 1.17,
  headRadius: 0.42,
} as const;

/** Body builds: horizontal scale of torso/limb spacing, and limb thickness. */
export const BUILDS = [
  { sx: 0.86, limb: 0.9 },
  { sx: 1.0, limb: 1.0 },
  { sx: 1.22, limb: 1.15 },
] as const;

export interface AvatarPalette {
  skin: string;
  skinShadow: string;
  hair: string;
  hairDark: string;
  outfit: string;
  outfitDark: string;
  outfitTrim: string;
  shirt: string;
  pants: string;
  boots: string;
  gold: string;
  ink: string;
}

export interface PartProps {
  recipe: AppearanceRecipe;
  palette: AvatarPalette;
  build: (typeof BUILDS)[number];
}

export interface WeaponPartProps {
  kind: WeaponKind;
}

export function resolvePalette(recipe: AppearanceRecipe): AvatarPalette {
  const skin = colorOf(SKIN_TONES, recipe.sk);
  const hair = colorOf(HAIR_COLORS, recipe.hc);
  const outfit = colorOf(OUTFIT_COLORS, recipe.oc);
  return {
    skin,
    skinShadow: shade(skin, -0.12),
    hair,
    hairDark: shade(hair, -0.15),
    outfit,
    outfitDark: shade(outfit, -0.18),
    outfitTrim: "#E8C46A",
    shirt: "#EDE6D6",
    pants: "#3A3150",
    boots: "#3B2A22",
    gold: "#E8C46A",
    ink: "#1A1426",
  };
}

export function buildOf(recipe: AppearanceRecipe) {
  return BUILDS[recipe.bd] ?? BUILDS[1];
}

export function weaponFor(classId: ClassId): WeaponKind {
  return CLASSES[classId].weapon;
}

/** Per head shape: overall scale applied to head, face and hair together. */
export const HEAD_SCALES: ReadonlyArray<[number, number, number]> = [
  [1, 1, 1], // Round
  [1.02, 0.97, 1], // Soft square
  [0.92, 1.1, 0.95], // Tall oval
  [1.12, 0.92, 1.0], // Wide
];

export function headScale(shape: number): [number, number, number] {
  return HEAD_SCALES[shape] ?? HEAD_SCALES[0]!;
}

/** Extra hair scale so hair clears the corners of the soft-square head. */
export function hairScale(shape: number): number {
  return shape === 1 ? 1.12 : 1;
}
