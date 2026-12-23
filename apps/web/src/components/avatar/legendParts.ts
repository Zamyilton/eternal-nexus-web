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
  pathLook,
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
/** More clips on the same rig (emotes, sitting, lying down, Denizens at work), fetched once the scene is up. */
export const ANIMS_EXTRA_URL = "/models/legend-anims-extra.glb";

/** A held pose with a way in and a way out (sitting, lying down, exercising), from the extra clips. */
export type PostureName = "sitFloor" | "sitChair" | "lie" | "pushUps" | "sitUps" | "hammering" | "working";

/**
 * What the Legend is doing; "air" plays the pack's jump start, air loop and
 * landing; "dead" falls and stays down; "spawn" rises from the ground (monsters);
 * "crouch" and "sneak" are crouched standing and walking; a posture is held
 * (it plays its way down first, and its way up when the Legend leaves it).
 */
export type AnimationName = "idle" | "walk" | "run" | "air" | "dead" | "spawn" | "crouch" | "sneak" | PostureName;
/** Short actions played over the current state, then back to it (combat, Denizens' routines): moves.ts. */
export type OneShotName = MoveName;
/** Every clip the avatar uses, by internal name. */
export type ClipName =
  | "idle"
  | "idleB"
  | "idleC"
  | "walk"
  | "run"
  | "jumpStart"
  | "jumpAir"
  | "jumpLand"
  | "attack"
  | "cast"
  | "hit"
  | "hitB"
  | "blockHit"
  | "dead"
  | "deadB"
  | "deadC"
  | "spawn"
  | "interact"
  | "pickUp"
  | "crouch"
  | "sneak"
  | "dodgeForward"
  | "dodgeBack"
  | "dodgeLeft"
  | "dodgeRight"
  | "spinSlash"
  | "jumpChop"
  | "stab"
  | "magicShoot"
  | "magicRaise"
  | "gunShoot"
  | ExtraClipName;
/** Clips in the extra file (missing until it arrives; everything must work without them). */
export type ExtraClipName =
  | "wave"
  | "cheer"
  | "taunt"
  | "kick"
  | "sitFloorDown"
  | "sitFloor"
  | "sitFloorUp"
  | "sitChairDown"
  | "sitChair"
  | "sitChairUp"
  | "lieDown"
  | "lie"
  | "lieUp"
  | "pushUps"
  | "sitUps"
  | "hammering"
  | "working";
export const CLIP_NAMES: Record<ClipName, string> = {
  idle: "Idle_A",
  idleB: "Idle_B",
  // A slower look around (the Skeletons' idle): one of the idle variations.
  idleC: "Skeletons_Idle",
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
  blockHit: "Melee_Block_Hit",
  dead: "Death_A",
  deadB: "Death_B",
  deadC: "Skeletons_Death",
  spawn: "Spawn_Ground",
  interact: "Interact",
  pickUp: "PickUp",
  crouch: "Crouching",
  sneak: "Sneaking",
  dodgeForward: "Dodge_Forward",
  dodgeBack: "Dodge_Backward",
  dodgeLeft: "Dodge_Left",
  dodgeRight: "Dodge_Right",
  spinSlash: "Melee_2H_Attack_Spinning",
  jumpChop: "Melee_1H_Attack_Jump_Chop",
  stab: "Melee_1H_Attack_Stab",
  magicShoot: "Ranged_Magic_Shoot",
  magicRaise: "Ranged_Magic_Raise",
  gunShoot: "Ranged_2H_Shoot",
  wave: "Waving",
  cheer: "Cheering",
  taunt: "Skeletons_Taunt",
  kick: "Melee_Unarmed_Attack_Kick",
  sitFloorDown: "Sit_Floor_Down",
  sitFloor: "Sit_Floor_Idle",
  sitFloorUp: "Sit_Floor_StandUp",
  sitChairDown: "Sit_Chair_Down",
  sitChair: "Sit_Chair_Idle",
  sitChairUp: "Sit_Chair_StandUp",
  lieDown: "Lie_Down",
  lie: "Lie_Idle",
  lieUp: "Lie_StandUp",
  pushUps: "Push_Ups",
  sitUps: "Sit_Ups",
  hammering: "Hammering",
  working: "Working_A",
};

/**
 * How each posture is entered, held and left (clips; `down`/`up` are
 * optional). Speeds quicken the pack's relaxed timing; `upSeconds` is how long
 * the way up then takes (the clip's length over its speed).
 */
export const POSTURES: Record<
  PostureName,
  { down?: ExtraClipName; loop: ExtraClipName; up?: ExtraClipName; upSpeed?: number; upSeconds?: number }
> = {
  sitFloor: { down: "sitFloorDown", loop: "sitFloor", up: "sitFloorUp", upSpeed: 1.6, upSeconds: 1.13 / 1.6 },
  sitChair: { down: "sitChairDown", loop: "sitChair", up: "sitChairUp", upSpeed: 1.4, upSeconds: 0.8 / 1.4 },
  lie: { down: "lieDown", loop: "lie", up: "lieUp", upSpeed: 2.2, upSeconds: 2.33 / 2.2 },
  pushUps: { loop: "pushUps" },
  sitUps: { loop: "sitUps" },
  hammering: { loop: "hammering" },
  working: { loop: "working" },
};

/** Seconds the way up takes (the Legend can't walk off until they're on their feet). */
export function getUpSeconds(p: PostureName): number {
  return POSTURES[p].upSeconds ?? 0.25;
}

export const isPosture = (a: AnimationName): a is PostureName => a in POSTURES;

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
  /** Made from simple shapes rather than taken from a pack (npcExtras.ts); `bundle` is then not downloaded. */
  procedural?: "bow";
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

/** Outfit indices are stable. New styles remix compatible KayKit costume
 * parts on the same skeleton, so existing Legends retain their appearance. */
type OutfitPart = "Body" | "ArmLeft" | "ArmRight" | "LegLeft" | "LegRight";
type CostumePiece = { bundle: BundleId; prefix: string };
type CostumePreset = CostumePiece & {
  cape: boolean;
  capeFrom?: CostumePiece;
  parts?: Partial<Record<OutfitPart, CostumePiece>>;
};
const OUTFITS: ReadonlyArray<CostumePreset> = [
  { bundle: "ranger", prefix: "Ranger", cape: true }, // Ranger tunic
  { bundle: "mage", prefix: "Mage", cape: true }, // Mage robe
  { bundle: "rogue", prefix: "Rogue", cape: true }, // Rogue leathers
  { bundle: "barbarian", prefix: "Barbarian", cape: false }, // Barbarian furs
  { bundle: "knight", prefix: "Knight", cape: true }, // Knight plate
  { bundle: "mage", prefix: "Mage", cape: false }, // Arcane scholar
  { bundle: "rogue", prefix: "Rogue", cape: true,
    parts: { Body: { bundle: "ranger", prefix: "Ranger" } } }, // Shadow wanderer
  { bundle: "knight", prefix: "Knight", cape: true,
    parts: { Body: { bundle: "mage", prefix: "Mage" } } }, // Imperial battlemage
  { bundle: "ranger", prefix: "Ranger", cape: false,
    parts: { ArmLeft: { bundle: "rogue", prefix: "Rogue" }, ArmRight: { bundle: "rogue", prefix: "Rogue" } } }, // Duelist
  { bundle: "barbarian", prefix: "Barbarian", cape: false,
    parts: { Body: { bundle: "rogue", prefix: "Rogue" } } }, // Exile
  { bundle: "mage", prefix: "Mage", cape: true,
    parts: { LegLeft: { bundle: "ranger", prefix: "Ranger" }, LegRight: { bundle: "ranger", prefix: "Ranger" } } }, // Pilgrim
  { bundle: "ranger", prefix: "Ranger", cape: true,
    parts: { Body: { bundle: "rogue", prefix: "Rogue" } } }, // Storm chaser
  { bundle: "knight", prefix: "Knight", cape: false }, // Sentinel
  { bundle: "mage", prefix: "Mage", cape: true,
    parts: { ArmLeft: { bundle: "knight", prefix: "Knight" }, ArmRight: { bundle: "knight", prefix: "Knight" } } }, // Spellblade
  { bundle: "rogue", prefix: "Rogue", cape: false,
    parts: { ArmLeft: { bundle: "knight", prefix: "Knight" }, ArmRight: { bundle: "knight", prefix: "Knight" } } }, // Warden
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
  /** The Legend's path (subclass and branch): the colour of its aura. */
  aura?: string;
  /** Mage grimoire floats independently of the hand bones. */
  floatGrimoire?: boolean;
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
  wand: [{ bundle: "arms", node: "wand", slot: "handslot.r", pose: [0.2, 0, -0.15] }],
  grimoire: [{ bundle: "arms", node: "spellbook_open", slot: "handslot.l", pose: [0, 0, 0] }],
  "staff+book": GEAR.mage, // legacy model: no longer grants an unpurchased book
  "staff+orb": GEAR.mage, // legacy model: staff retains its orb glow
  crossbow_1handed: GEAR.merchant,
  crossbow_2handed: [
    { bundle: "arms", node: "crossbow_2handed", slot: "handslot.r", pose: [0, 0, 0] },
    { bundle: "rogue", node: "smokebomb", slot: "handslot.l", pose: [0, 0, 0] },
  ],
};

/**
 * How each path's off-hand piece (shared paths.ts PathLook) sits in the left
 * hand, as an XYZ Euler in character space (blades mirror the sword's tilt).
 */
const OFFHAND_POSE: Record<string, [number, number, number]> = {
  shield_badge_color: [0, 0, 0],
  shield_spikes_color: [0, 0, 0],
  dagger: [0.3, 0, -0.25],
  axe_1handed: [0.3, 0, -0.25],
  wand: [0.2, 0, -0.15],
  spellbook_closed: [-0.6, 0, 0],
  spellbook_open: [-0.6, 0, 0],
  arrow_crossbow_bundle: [0.2, 0, 0],
  mug_full: [0, 0, 0],
};

/** Headgear styles (gear.ts GearLook head): which pack head and headwear show. Index into HEADS. */
const HEADGEAR: Record<NonNullable<GearLookRecipe["h"]>, number> = { hood: 5, hat: 6, helm: 7 };

/**
 * `unarmed`: no weapon in hand (Commander Rorik teaches unarmed combat).
 * `gear`: equipped gear's look; it replaces the class's starter weapon, the
 * headwear and the outfit where the pack has a matching part, unless the
 * Legend opts into their saved cosmetic look. Weapons, off-hands and auras
 * still follow equipped gear and class; stats are calculated elsewhere.
 */
/** A Denizen's own weapon (economy.ts NpcDefinition.weapon). The bow is procedural (npcExtras.ts): no pack has one. */
const OWN_WEAPONS: Record<"bow" | "daggers", GearPart[]> = {
  // Held upright at the side, the top tipped slightly forward.
  bow: [{ bundle: "arms", node: "bow", slot: "handslot.l", pose: [0.12, 0, -0.08], procedural: "bow" }],
  daggers: [
    { bundle: "arms", node: "dagger", slot: "handslot.r", pose: [0.3, 0, 0.25] },
    { bundle: "arms", node: "dagger", slot: "handslot.l", pose: [0.3, 0, -0.25] },
  ],
};

export function layoutFor(
  recipe: AppearanceRecipe,
  classId: ClassId,
  unarmed = false,
  gear: GearLookRecipe = {},
  own?: "bow" | "daggers",
): LegendLayout {
  // The path (subclass, branch): an off-hand piece, perhaps a hood, an aura.
  const path = gear.s ? pathLook({ subclass: gear.s as never, ...(gear.br ? { branch: gear.br as never } : {}) }) : null;
  const showArmor = recipe.showArmor !== false;
  const head = HEADS[showArmor && gear.h ? HEADGEAR[gear.h] : showArmor && path?.head === "hood" ? HEADGEAR.hood : recipe.hs] ?? HEADS[0]!;
  const outfit = OUTFITS[showArmor ? (gear.b ?? recipe.of) : recipe.of] ?? OUTFITS[0]!;
  const outfitParts: MeshPart[] = (["Body", "ArmLeft", "ArmRight", "LegLeft", "LegRight"] as const).map((part) => {
    const source = outfit.parts?.[part] ?? outfit;
    return { bundle: source.bundle, mesh: `${source.prefix}_${part}`, role: "outfit" as const };
  });
  if (outfit.cape) {
    const cape = outfit.capeFrom ?? outfit;
    outfitParts.push({ bundle: cape.bundle, mesh: `${cape.prefix}_Cape`, role: "outfit" });
  }
  const parts = [head.head, ...(head.hat ? [head.hat] : []), ...outfitParts];
  const weapon = unarmed ? [] : (gear.w && WEAPONS[gear.w]) || GEAR[classId];
  // A weapon of another class's kind (a stale look) falls back to the class's own.
  const fits = weapon.length === 0 || unarmed || weaponFitsClass(gear.w, classId);
  let arms = own && !unarmed ? OWN_WEAPONS[own] : fits ? weapon : GEAR[classId];
  if (path?.offhand && !unarmed && gear.w !== "grimoire") {
    arms = [
      ...arms.filter((g) => g.slot !== "handslot.l"),
      { bundle: "arms", node: path.offhand, slot: "handslot.l", pose: OFFHAND_POSE[path.offhand] ?? [0, 0, 0] },
    ];
  }
  const floatGrimoire = !unarmed && classId === "mage" && fits && gear.w === "grimoire";
  if (floatGrimoire) {
    // Keep the grimoire even when the Mage's path grants a different off-hand.
    arms = [
      ...arms.filter((item) => item.node !== "spellbook_open" && item.node !== "spellbook_closed"),
      { bundle: "arms", node: "spellbook_open", slot: "handslot.l", pose: [0, 0, 0] },
    ];
  }
  const bundles = [...new Set([...parts.map((p) => p.bundle), ...arms.filter((g) => !g.procedural).map((g) => g.bundle)])];
  const rarity = gear.r && gear.r !== "common" && fits && !unarmed ? RARITY[gear.r].color : undefined;
  return {
    weaponGlow: rarity,
    weaponOrb: gear.w === "staff+orb" && fits && !unarmed,
    floatGrimoire,
    ...(path ? { aura: path.color } : {}),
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
  if (classId === "mage") return model.startsWith("staff") || model === "wand" || model === "grimoire";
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
  // Crystals and creatures (drawn from creatures.glb) never use the skeleton rig; fall back to a minion if asked.
  // Echoes are drawn as their trainer (CombatActors); never on the skeleton rig either.
  const body = look.body === "crystal" || look.body === "creature" || look.body === "echo" ? "minion" : look.body;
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
