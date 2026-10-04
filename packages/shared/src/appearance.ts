// Avatar appearance recipe.
//
// A Legend's look is stored and synced as a compact JSON recipe: each field is
// an index into one of the option lists below. The weapon is NOT stored — it
// always follows the Legend's class (see CLASSES[classId].weapon).
//
// Changing option lists: only ever APPEND options. Reordering or removing
// entries changes existing Legends' looks. Bump APPEARANCE_VERSION if the
// recipe shape itself changes, and mirror any range change in firestore.rules.

export const APPEARANCE_VERSION = 1 as const;

export interface AppearanceRecipe {
  /** Recipe version. */
  v: typeof APPEARANCE_VERSION;
  /** Head shape. */
  hd: number;
  /** Face (eyes, brows, mouth). */
  fc: number;
  /** Hair style. */
  hs: number;
  /** Hair colour. */
  hc: number;
  /** Skin tone. */
  sk: number;
  /** Body build. */
  bd: number;
  /** Outfit cut. */
  of: number;
  /** Outfit colour. */
  oc: number;
}

export type AppearancePart = Exclude<keyof AppearanceRecipe, "v">;

export interface NamedOption {
  name: string;
}
export interface ColorOption extends NamedOption {
  hex: string;
}

export const HEAD_SHAPES: readonly NamedOption[] = [{ name: "Round" }, { name: "Soft square" }, { name: "Tall oval" }, { name: "Wide" }];

export const FACES: readonly NamedOption[] = [
  { name: "Calm" },
  { name: "Fierce" },
  { name: "Cheerful" },
  { name: "Sly" },
  { name: "Sleepy" },
];

export const HAIR_STYLES: readonly NamedOption[] = [
  { name: "Crop" },
  { name: "Spiky" },
  { name: "Long" },
  { name: "Bun" },
  { name: "Mohawk" },
  { name: "Swept" },
  { name: "Twin tails" },
  { name: "Shaved" },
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
  { name: "Ebony", hex: "#5B3520" },
  { name: "Deep", hex: "#3E2416" },
];

export const BODY_BUILDS: readonly NamedOption[] = [{ name: "Slim" }, { name: "Standard" }, { name: "Sturdy" }];

export const OUTFITS: readonly NamedOption[] = [{ name: "Tunic" }, { name: "Robe" }, { name: "Long coat" }, { name: "Vest & sash" }];

export const OUTFIT_COLORS: readonly ColorOption[] = [
  { name: "Gold", hex: "#E8C46A" },
  { name: "Ember", hex: "#FF8A3D" },
  { name: "Void", hex: "#A98BFF" },
  { name: "Blood", hex: "#E5484D" },
  { name: "Heal", hex: "#7CF2B0" },
  { name: "Ink", hex: "#EDE6D6" },
  { name: "Abyss", hex: "#2A2240" },
  { name: "Sky", hex: "#6FA8FF" },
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
  hs: "Hair style",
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

/** Returns a clean recipe if `value` is valid, otherwise null. Used on both client and server. */
export function parseAppearance(value: unknown): AppearanceRecipe | null {
  if (typeof value !== "object" || value === null) return null;
  const rec = value as Record<string, unknown>;
  if (rec.v !== APPEARANCE_VERSION) return null;
  const out: AppearanceRecipe = { ...DEFAULT_APPEARANCE };
  for (const part of APPEARANCE_PARTS) {
    const n = rec[part];
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n >= APPEARANCE_OPTIONS[part].length) {
      return null;
    }
    out[part] = n;
  }
  return out;
}

export function colorOf(list: readonly ColorOption[], index: number): string {
  return (list[index] ?? list[0]!).hex;
}
