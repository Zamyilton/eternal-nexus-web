// Avatar appearance recipe.
//
// A Legend's look is stored and synced as a compact JSON recipe: each field is
// an index into one of the option lists below. The weapon is NOT stored — it
// always follows the Legend's class (see CLASSES[classId].weapon).
//
// Version 2 maps onto the KayKit Adventurers character pack: each hair style
// is one of the pack's heads (face and hair come together), each outfit is one
// of its costumes, and colours recolour the pack's texture swatches. Version 1
// recipes (the earlier procedural avatar) are migrated on read; see
// migrateV1 and docs/decisions.md.
//
// Changing option lists: only ever APPEND options. Reordering or removing
// entries changes existing Legends' looks. Bump APPEARANCE_VERSION if the
// meaning of indices changes, and mirror any range change in firestore.rules.

export const APPEARANCE_VERSION = 2 as const;

export interface AppearanceRecipe {
  /** Recipe version. */
  v: typeof APPEARANCE_VERSION;
  /** Head shape. */
  hd: number;
  /** Face. The pack bakes each face into its head, so there is one option (0). */
  fc: number;
  /** Hair style or headwear (selects the pack head, plus a hat or helm). */
  hs: number;
  /** Hair colour. */
  hc: number;
  /** Skin tone. */
  sk: number;
  /** Body build. */
  bd: number;
  /** Outfit (pack costume). */
  of: number;
  /** Outfit colour. */
  oc: number;
  /** Show equipped helmets and armour instead of the chosen hair and outfit. Absent means true for legacy Legends. */
  showArmor?: boolean;
  /** Gender: 0 male, 1 female (voices.ts). Absent for Legends from before voices. */
  gd?: 0 | 1;
  /** Voice, 0–3 within the gender (voices.ts VOICES). */
  vc?: number;
  /** Preset catchphrase, 0–7 (voices.ts CATCHPHRASES). */
  cp?: number;
}

export type AppearancePart = Exclude<keyof AppearanceRecipe, "v" | "showArmor" | "gd" | "vc" | "cp">;

export interface NamedOption {
  name: string;
}
export interface ColorOption extends NamedOption {
  hex: string;
}

export const HEAD_SHAPES: readonly NamedOption[] = [{ name: "Round" }, { name: "Tall" }, { name: "Wide" }];

export const FACES: readonly NamedOption[] = [{ name: "Default" }];

export const HAIR_STYLES: readonly NamedOption[] = [
  { name: "Short crop" },
  { name: "Wavy" },
  { name: "Long" },
  { name: "Swept & goatee" },
  { name: "Bald & bearded" },
  { name: "Hood" },
  { name: "Wizard hat" },
  { name: "Knight's helm" },
];

export const HAIR_COLORS: readonly ColorOption[] = [
  { name: "Coal", hex: "#1E1A24" },
  { name: "Chestnut", hex: "#5A3522" },
  { name: "Copper", hex: "#B5562C" },
  { name: "Wheat", hex: "#D9B26A" },
  { name: "Ash", hex: "#C9C3D3" },
  { name: "Void", hex: "#A98BFF" },
  { name: "Ember", hex: "#FF8A3D" },
  { name: "Tide", hex: "#3FA7A0" },
];

export const SKIN_TONES: readonly ColorOption[] = [
  { name: "Porcelain", hex: "#F6DCCB" },
  { name: "Peach", hex: "#EEC3A1" },
  { name: "Honey", hex: "#D9A271" },
  { name: "Olive", hex: "#C08A5B" },
  { name: "Amber", hex: "#A86F44" },
  { name: "Umber", hex: "#7F4E2E" },
  { name: "Ebony", hex: "#6A4129" },
  { name: "Deep", hex: "#563421" },
];

export const BODY_BUILDS: readonly NamedOption[] = [{ name: "Slim" }, { name: "Standard" }, { name: "Sturdy" }];

export const OUTFITS: readonly NamedOption[] = [
  { name: "Ranger tunic" },
  { name: "Mage robe" },
  { name: "Rogue leathers" },
  { name: "Barbarian furs" },
  { name: "Knight plate" },
  { name: "Arcane scholar" },
  { name: "Shadow wanderer" },
  { name: "Imperial battlemage" },
  { name: "Duelist's coat" },
  { name: "Exile's wraps" },
  { name: "Celestial pilgrim" },
  { name: "Storm chaser" },
  { name: "Nexus sentinel" },
  { name: "Royal spellblade" },
  { name: "Warden's leathers" },
];

export const OUTFIT_COLORS: readonly ColorOption[] = [
  { name: "Gold", hex: "#E8C46A" },
  { name: "Ember", hex: "#FF8A3D" },
  { name: "Void", hex: "#A98BFF" },
  { name: "Blood", hex: "#E5484D" },
  { name: "Heal", hex: "#7CF2B0" },
  { name: "Ink", hex: "#EDE6D6" },
  { name: "Abyss", hex: "#2A2240" },
  { name: "Sky", hex: "#6FA8FF" },
  { name: "Onyx", hex: "#14101F" },
  { name: "Ivory", hex: "#F3E9D8" },
  { name: "Royal purple", hex: "#6032C7" },
  { name: "Midnight blue", hex: "#162E6E" },
  { name: "Crimson", hex: "#921B33" },
  { name: "Emerald", hex: "#147B53" },
  { name: "Azure", hex: "#2D9EE6" },
  { name: "Silver", hex: "#A8AEBE" },
];

export const APPEARANCE_OPTIONS: Record<AppearancePart, readonly NamedOption[]> = {
  hd: HEAD_SHAPES,
  fc: FACES,
  hs: HAIR_STYLES,
  hc: HAIR_COLORS,
  sk: SKIN_TONES,
  bd: BODY_BUILDS,
  of: OUTFITS,
  oc: OUTFIT_COLORS,
};

export const APPEARANCE_PART_LABELS: Record<AppearancePart, string> = {
  hd: "Head",
  fc: "Face",
  hs: "Hair & headwear",
  hc: "Hair colour",
  sk: "Skin tone",
  bd: "Body",
  of: "Outfit",
  oc: "Outfit colour",
};

export const APPEARANCE_PARTS = Object.keys(APPEARANCE_OPTIONS) as AppearancePart[];

export const DEFAULT_APPEARANCE: AppearanceRecipe = {
  v: APPEARANCE_VERSION,
  hd: 0,
  fc: 0,
  hs: 0,
  hc: 1,
  sk: 2,
  bd: 1,
  of: 0,
  oc: 0,
};

export function randomAppearance(rand: () => number = Math.random): AppearanceRecipe {
  const pick = (part: AppearancePart) => Math.floor(rand() * APPEARANCE_OPTIONS[part].length);
  return {
    v: APPEARANCE_VERSION,
    hd: pick("hd"),
    fc: pick("fc"),
    hs: pick("hs"),
    hc: pick("hc"),
    sk: pick("sk"),
    bd: pick("bd"),
    of: pick("of"),
    oc: pick("oc"),
  };
}

/** Index maps from version 1 options to their closest version 2 option (old index → new index). */
const V1_TO_V2: Partial<Record<AppearancePart, readonly number[]>> = {
  // Round, Soft square, Tall oval, Wide → Round, Round, Tall, Wide
  hd: [0, 0, 1, 2],
  // Calm, Fierce, Cheerful, Sly, Sleepy → the single pack face
  fc: [0, 0, 0, 0, 0],
  // Crop, Spiky, Long, Bun, Mohawk, Swept, Twin tails, Shaved
  hs: [0, 1, 2, 1, 4, 3, 2, 4],
  // Tunic, Robe, Long coat, Vest & sash → Ranger tunic, Mage robe, Rogue leathers, Barbarian furs
  of: [0, 1, 2, 3],
};

/** Upgrades a version 1 recipe; colours, skin and build keep their meaning. */
function migrateV1(rec: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...rec, v: APPEARANCE_VERSION };
  for (const [part, map] of Object.entries(V1_TO_V2) as Array<[AppearancePart, readonly number[]]>) {
    const n = rec[part];
    out[part] = typeof n === "number" && Number.isInteger(n) ? (map[n] ?? -1) : n;
  }
  return out;
}

/** Returns a clean recipe if `value` is valid (migrating older versions), otherwise null. Used on both client and server. */
export function parseAppearance(value: unknown): AppearanceRecipe | null {
  if (typeof value !== "object" || value === null) return null;
  let rec = value as Record<string, unknown>;
  if (rec.v === 1) rec = migrateV1(rec);
  if (rec.v !== APPEARANCE_VERSION) return null;
  const out: AppearanceRecipe = { ...DEFAULT_APPEARANCE };
  for (const part of APPEARANCE_PARTS) {
    const n = rec[part];
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n >= APPEARANCE_OPTIONS[part].length) {
      return null;
    }
    out[part] = n;
  }
  // Voice (optional, voices.ts): all three or none.
  if (rec.gd !== undefined || rec.vc !== undefined || rec.cp !== undefined) {
    const int = (v: unknown, n: number) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < n;
    if (!int(rec.gd, 2) || !int(rec.vc, 4) || !int(rec.cp, 8)) return null;
    out.gd = rec.gd as 0 | 1;
    out.vc = rec.vc as number;
    out.cp = rec.cp as number;
  }
  // A missing setting is intentional: existing Legends keep displaying their equipped armour.
  if (rec.showArmor !== undefined) {
    if (typeof rec.showArmor !== "boolean") return null;
    out.showArmor = rec.showArmor;
  }
  return out;
}

export function colorOf(list: readonly ColorOption[], index: number): string {
  return (list[index] ?? list[0]!).hex;
}
