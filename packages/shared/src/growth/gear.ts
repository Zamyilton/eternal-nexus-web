// Equipment: slots, rarity, the catalogue, upgrades and what gear is worth.
//
// Canon (docs/canon.md → "Equipment Boosts", "Dungeon Rewards"): weapons,
// armour, accessories and enchanted gear carry stat bonuses that stack on base
// stats while equipped and vanish when removed; higher-tier gear carries larger
// bonuses (legendary-tier gear rivals dozens of level-up points); dungeons drop
// weapons, armour, materials and consumables; bosses drop higher-tier
// equipment and rare crafting materials. Canon names no items, slots, numbers
// or upgrade system: all of that is a placeholder (docs/decisions.md).
//
// Rarity uses canon's four tier names (Common, Rare, Elite, Legendary). 1-of-1
// weapons exist in canon but no specific one is defined, so none are here.
//
// Every piece of gear a Legend owns is an *instance* (GearInstance): a base from
// this catalogue, a rarity and an upgrade level. Instances never stack.

import type { ClassId } from "../classes";
import type { NpcId } from "../economy";
import { STAT_IDS, type StatBlock, type StatId } from "../stats";

export const GEAR_SLOTS = ["weapon", "head", "body", "feet", "accessory"] as const;
export type GearSlot = (typeof GEAR_SLOTS)[number];

export const GEAR_SLOT_NAMES: Record<GearSlot, string> = {
  weapon: "Weapon",
  head: "Head",
  body: "Body",
  feet: "Feet",
  accessory: "Accessory",
};

export const RARITIES = ["common", "rare", "elite", "legendary"] as const;
export type Rarity = (typeof RARITIES)[number];

export interface RarityInfo {
  id: Rarity;
  /** Canon tier name. */
  name: string;
  /** Palette colour (CLAUDE.md). */
  color: string;
  /** Multiplies the base's bonuses. */
  statMult: number;
  /** Multiplies the base price (shop and sale value). */
  priceMult: number;
  /** Sold by Denizens (Common and Rare). Elite and Legendary only drop. */
  inShops: boolean;
}

export const RARITY: Record<Rarity, RarityInfo> = {
  common: { id: "common", name: "Common", color: "#EDE6D6", statMult: 1, priceMult: 1, inShops: true },
  rare: { id: "rare", name: "Rare", color: "#7CF2B0", statMult: 1.25, priceMult: 2.5, inShops: true },
  elite: { id: "elite", name: "Elite", color: "#A98BFF", statMult: 1.55, priceMult: 6, inShops: false },
  legendary: { id: "legendary", name: "Legendary", color: "#FF8A3D", statMult: 1.9, priceMult: 14, inShops: false },
};

/** Reserved for canon's 1-of-1 weapons (none defined yet): gold, bound, never sold or traded. */
export const ONE_OF_ONE_COLOR = "#E8C46A";

export const isRarity = (v: unknown): v is Rarity => typeof v === "string" && (RARITIES as readonly string[]).includes(v);

/** Grades 1–10: the catalogue's tiers. Placeholder names, levels and prices. */
export const GRADES = 10;
/** Level needed to equip each grade (index 0 = grade 1). */
export const GRADE_LEVEL = [1, 4, 8, 13, 19, 25, 32, 39, 46, 54] as const;
/** The highest grade Denizens sell. Grades above only drop, deep in Terra (the very best gear is never for sale). */
export const SHOP_MAX_GRADE = 8;

export const gradeLevel = (grade: number) => GRADE_LEVEL[Math.min(GRADES, Math.max(1, grade)) - 1]!;

/** Highest grade a Legend of this level may equip. */
export function gradeForLevel(level: number): number {
  let g = 1;
  for (let i = 1; i <= GRADES; i++) if (GRADE_LEVEL[i - 1]! <= level) g = i;
  return g;
}

/** How a piece looks on the avatar (legendParts.ts picks meshes from it). */
export type GearLook =
  | { kind: "weapon"; model: string }
  | { kind: "head"; style: "hood" | "hat" | "helm" }
  | { kind: "body"; outfit: number }
  | { kind: "none" };

export interface GearBase {
  id: string;
  slot: GearSlot;
  grade: number;
  name: string;
  description: string;
  /** Weapons are class-locked (each class fights with its own weapon). Armour and accessories fit anyone. */
  classId?: ClassId;
  /** Bonuses at Common, +0. */
  bonus: Partial<StatBlock>;
  /** Weapons: extra damage, percent, at Common +0. */
  power: number;
  /** Price at Common before any Charisma discount. */
  price: number;
  /** Denizen who sells it (grades up to SHOP_MAX_GRADE), or null when it only drops. */
  seller: NpcId | null;
  look: GearLook;
  placeholder: true;
}

/** An owned piece of gear. */
export interface GearInstance {
  /** Unique within the Legend's gear. */
  id: string;
  base: string;
  rarity: Rarity;
  /** Upgrade level, 0 to MAX_UPGRADE. */
  plus: number;
  /** Bound to this Legend (canon's 1-of-1 weapons would be): can't be sold, traded or moved. */
  bound?: true;
}

const MATERIAL_NAMES = ["", "Bronze", "Iron", "Steel", "Etherite", "Runed", "Starmetal", "Voidglass", "Elder", "Mythic"];

const NAMES: Record<string, string[]> = {
  sword: [
    "Training Sword",
    ...MATERIAL_NAMES.slice(1).map(
      (m, i) => `${m} ${["Sword", "Longsword", "Blade", "Sabre", "Broadsword", "Greatsword", "Edge", "Blade", "Blade"][i]}`,
    ),
  ],
  staff: [
    "Apprentice Staff",
    ...MATERIAL_NAMES.slice(1).map(
      (m, i) => `${m} ${["Staff", "Staff", "Staff", "Rod", "Staff", "Sceptre", "Staff", "Staff", "Staff"][i]}`,
    ),
  ],
  crossbow: [
    "Hand Crossbow",
    ...MATERIAL_NAMES.slice(1).map(
      (m, i) => `${m} ${["Crossbow", "Repeater", "Crossbow", "Arbalest", "Crossbow", "Repeater", "Arbalest", "Crossbow", "Crossbow"][i]}`,
    ),
  ],
  head: [
    "Leather Cap",
    ...MATERIAL_NAMES.slice(1).map((m, i) => `${m} ${["Helm", "Helm", "Helm", "Circlet", "Helm", "Helm", "Crown", "Helm", "Helm"][i]}`),
  ],
  body: [
    "Padded Jerkin",
    ...MATERIAL_NAMES.slice(1).map(
      (m, i) => `${m} ${["Mail", "Mail", "Plate", "Brigandine", "Plate", "Plate", "Cuirass", "Plate", "Plate"][i]}`,
    ),
  ],
  feet: [
    "Traveller's Boots",
    ...MATERIAL_NAMES.slice(1).map(
      (m, i) => `${m} ${["Greaves", "Boots", "Sabatons", "Boots", "Greaves", "Sabatons", "Boots", "Greaves", "Greaves"][i]}`,
    ),
  ],
  accessory: [
    "Copper Charm",
    ...MATERIAL_NAMES.slice(1).map(
      (m, i) => `${m} ${["Ring", "Amulet", "Signet", "Pendant", "Talisman", "Ring", "Amulet", "Charm", "Talisman"][i]}`,
    ),
  ],
};

/** Grade 1 keeps the ids of the first market gear, so Legends who bought it keep it. */
const LEGACY_IDS: Record<string, string> = {
  head: "leather-cap",
  body: "padded-jerkin",
  feet: "travellers-boots",
  accessory: "copper-charm",
};

const SLOT_PRICE: Record<GearSlot, number> = { weapon: 1.6, head: 1, body: 1.3, feet: 1, accessory: 1.1 };
const basePrice = (slot: GearSlot, grade: number) => Math.round(100 * SLOT_PRICE[slot] * Math.pow(grade, 2));

const half = (g: number) => Math.ceil(g / 2);

function weaponModel(classId: ClassId, grade: number): string {
  if (classId === "swordsman") return grade <= 3 ? "sword_1handed" : grade <= 7 ? "sword_2handed" : "sword_2handed_color";
  if (classId === "mage") return "staff";
  return grade <= 4 ? "crossbow_1handed" : "crossbow_2handed";
}

const WEAPON_KIND: Record<ClassId, { key: string; seller: NpcId; bonus: (g: number) => Partial<StatBlock>; blurb: string }> = {
  swordsman: {
    key: "sword",
    seller: "kaelan",
    bonus: (g) => ({ strength: 2 * g, defense: Math.floor(g / 2) }),
    blurb: "A Swordsman's blade",
  },
  mage: { key: "staff", seller: "thalorin", bonus: (g) => ({ intelligence: 2 * g, mana: g }), blurb: "A Mage's focus" },
  merchant: { key: "crossbow", seller: "rorik", bonus: (g) => ({ luck: 2 * g, perception: half(g) }), blurb: "A Merchant's gadget-bow" },
};

const ARMOUR: Record<
  Exclude<GearSlot, "weapon">,
  { bonus: (g: number) => Partial<StatBlock>; blurb: string; look: (g: number) => GearLook }
> = {
  head: {
    bonus: (g) => ({ defense: g, hp: g }),
    blurb: "Headgear",
    look: (g) => ({ kind: "head", style: g <= 2 ? "hood" : g <= 5 ? "hat" : "helm" }),
  },
  // Outfit indices from appearance.ts OUTFITS: 0 Ranger, 2 Rogue, 3 Barbarian, 4 Knight.
  body: {
    bonus: (g) => ({ defense: 2 * g, hp: 2 * g }),
    blurb: "Body armour",
    look: (g) => ({ kind: "body", outfit: g <= 2 ? 2 : g <= 4 ? 0 : g <= 6 ? 3 : 4 }),
  },
  feet: { bonus: (g) => ({ agility: g, defense: half(g) }), blurb: "Footwear", look: () => ({ kind: "none" }) },
  accessory: {
    bonus: (g) => ({ luck: g, mana: g, charisma: half(g), stamina: half(g) }),
    blurb: "A trinket",
    look: () => ({ kind: "none" }),
  },
};

function buildCatalog(): Record<string, GearBase> {
  const out: Record<string, GearBase> = {};
  for (let g = 1; g <= GRADES; g++) {
    const sold = g <= SHOP_MAX_GRADE;
    for (const classId of Object.keys(WEAPON_KIND) as ClassId[]) {
      const k = WEAPON_KIND[classId];
      const id = `${k.key}-${g}`;
      out[id] = {
        id,
        slot: "weapon",
        grade: g,
        name: NAMES[k.key]![g - 1]!,
        description: `${k.blurb}, grade ${g}.`,
        classId,
        bonus: k.bonus(g),
        power: 8 * g,
        price: basePrice("weapon", g),
        seller: sold ? k.seller : null,
        look: { kind: "weapon", model: weaponModel(classId, g) },
        placeholder: true,
      };
    }
    for (const slot of ["head", "body", "feet", "accessory"] as const) {
      const a = ARMOUR[slot];
      const id = g === 1 ? LEGACY_IDS[slot]! : `${slot}-${g}`;
      out[id] = {
        id,
        slot,
        grade: g,
        name: NAMES[slot]![g - 1]!,
        description: `${a.blurb}, grade ${g}.`,
        bonus: a.bonus(g),
        power: 0,
        price: basePrice(slot, g),
        seller: sold ? "market-trader" : null,
        look: a.look(g),
        placeholder: true,
      };
    }
  }
  // Three focus choices: a classic staff, a compact wand, or a separately
  // purchased and bound grimoire. Never automatically equip a book with staff.
  for (let g = 1; g <= GRADES; g++) {
    const sold = g <= SHOP_MAX_GRADE;
    const id = `wand-${g}`;
    out[id] = {
      id, slot: "weapon", grade: g,
      name: g === 1 ? "Apprentice Wand" : `${MATERIAL_NAMES[g - 1]} Wand`,
      description: `Compact arcane focus, grade ${g}. Faster handling than a long staff.`,
      classId: "mage",
      bonus: { intelligence: Math.round(1.5 * g), mana: g, agility: Math.ceil(g / 2) },
      power: Math.round(7.2 * g),
      price: Math.round(basePrice("weapon", g) * 1.18),
      seller: sold ? "thalorin" : null,
      look: { kind: "weapon", model: "wand" },
      placeholder: true,
    };
  }
  out["grimoire-eternal"] = {
    id: "grimoire-eternal",
    slot: "weapon", grade: 10, classId: "mage",
    name: "Eternal Grimoire",
    description: "A legendary arcane tome recovered only through extraordinary luck in Terra's deepest boss fights. Requires level 65 and Martial Rank VI. An admin can bind it to its owner.",
    bonus: { intelligence: 75, mana: 90, perception: 28 },
    power: 126, price: 1250000, seller: null,
    look: { kind: "weapon", model: "grimoire" },
    placeholder: true,
  };
  out["grimoire-nexus"] = {
    id: "grimoire-nexus",
    slot: "weapon", grade: 6, classId: "mage",
    name: "Nexus Grimoire",
    description: "A sovereign floating spell focus. One bound purchase per Legend. Requires level 30 and Martial Rank III.",
    bonus: { intelligence: 24, mana: 22, perception: 8 },
    power: 54, price: 180000, seller: "thalorin",
    look: { kind: "weapon", model: "grimoire" },
    placeholder: true,
  };
  return out;
}

export const GEAR: Record<string, GearBase> = buildCatalog();
export const GEAR_LIST: GearBase[] = Object.values(GEAR);

/** Bases a Denizen sells (any level; the shop shows the level each needs). */
export function gearSoldBy(npc: NpcId, classId?: ClassId): GearBase[] {
  return GEAR_LIST.filter((b) => b.seller === npc && (!b.classId || !classId || b.classId === classId));
}

/** The same piece for another class (a class change converts weapons with this). */
export function equivalentBase(base: GearBase, classId: ClassId): GearBase | null {
  if (!base.classId) return base;
  return GEAR_LIST.find((b) => b.slot === base.slot && b.grade === base.grade && b.classId === classId) ?? null;
}

/* ---------- Instances ---------- */

/** Highest upgrade: +11 and +12 need Eternium Ingots (decisions.md "Eternium"). */
export const MAX_UPGRADE = 12;
/** Each upgrade level adds this share of the piece's bonuses. */
export const UPGRADE_STEP = 0.1;

export function canEquip(base: GearBase, classId: ClassId, level: number, rank = 1): string | null {
  if (base.classId && base.classId !== classId)
    return "Only a " + base.classId[0]!.toUpperCase() + base.classId.slice(1) + " can wield that.";
  const grimoire = base.id === "grimoire-nexus" || base.id === "grimoire-eternal";
  const requiredLevel = base.id === "grimoire-eternal" ? 65 : base.id === "grimoire-nexus" ? 30 : gradeLevel(base.grade);
  if (level < requiredLevel) return `Reach level ${requiredLevel} to use this.`;
  if (grimoire && rank < (base.id === "grimoire-eternal" ? 6 : 3)) return `Reach Martial Rank ${base.id === "grimoire-eternal" ? "VI" : "III"} to wield this grimoire.`;
  return null;
}

/** The stats and weapon power an instance gives. */
export function gearBonus(inst: GearInstance): { stats: Partial<StatBlock>; power: number } {
  const base = GEAR[inst.base];
  if (!base) return { stats: {}, power: 0 };
  const mult = RARITY[inst.rarity].statMult * (1 + UPGRADE_STEP * inst.plus);
  const stats: Partial<StatBlock> = {};
  for (const [id, v] of Object.entries(base.bonus) as Array<[StatId, number]>) stats[id] = Math.max(1, Math.round(v * mult));
  return { stats, power: Math.round(base.power * mult) };
}

export function gearName(inst: Pick<GearInstance, "base" | "plus">): string {
  const base = GEAR[inst.base];
  return `${base?.name ?? "Unknown gear"}${inst.plus > 0 ? ` +${inst.plus}` : ""}`;
}

/** A rough single number for sorting and "better/worse" hints: stat points plus weapon power. */
export function gearScore(inst: GearInstance): number {
  const b = gearBonus(inst);
  return Object.values(b.stats).reduce((n, v) => n + (v ?? 0), 0) + b.power / 2;
}

/** Shop price of a base at a rarity (before the Charisma discount). */
export function gearPrice(base: GearBase, rarity: Rarity): number {
  return Math.round(base.price * RARITY[rarity].priceMult);
}

/** Share of a piece's value the market pays when you sell it (before the Charisma bonus). */
export const SELL_SHARE = 0.25;

/** Nexium the market pays for an instance (before the Charisma bonus); bound items can't be sold. */
export function gearSellValue(inst: GearInstance): number {
  const base = GEAR[inst.base];
  if (!base || inst.bound) return 0;
  let spent = 0;
  for (let k = 0; k < inst.plus; k++) spent += upgradeCost(inst.base, inst.rarity, k)?.nexium ?? 0;
  return Math.max(1, Math.round((gearPrice(base, inst.rarity) + spent) * SELL_SHARE));
}

/* ---------- Materials and upgrades ---------- */

export interface MaterialDefinition {
  id: string;
  name: string;
  description: string;
  /** Market price, or null when it only drops. */
  price: number | null;
  /** Level needed to buy it at the market (1 if absent). */
  level?: number;
  /** Shallowest floor it drops on. */
  fromFloor: number;
  sellValue: number;
  color: string;
  /** Can be given to another Legend (a friend or party member), with a fee and a daily limit (transfers.ts ITEM_GIFT). */
  tradable?: true;
  placeholder: true;
}

export const MATERIALS: Record<string, MaterialDefinition> = Object.fromEntries(
  (
    [
      {
        id: "rune-dust",
        name: "Rune Dust",
        description: "Ground runestone. Every upgrade uses it. Sold at the market; found everywhere in Terra.",
        price: 6,
        fromFloor: 1,
        sellValue: 1,
        color: "#E8C46A",
      },
      {
        id: "etherite-shard",
        name: "Etherite Shard",
        description: "A splinter of mana-bright crystal from Terra. Needed for upgrades past +3. Sold at the market; found everywhere in Terra.",
        price: 40,
        fromFloor: 1,
        sellValue: 6,
        color: "#7CF2B0",
      },
      {
        id: "starmetal-ingot",
        name: "Starmetal Ingot",
        description: "Dense metal from below floor 25. Needed for upgrades past +6. Sold at the market from level 20.",
        price: 150,
        level: 20,
        fromFloor: 26,
        sellValue: 20,
        color: "#A98BFF",
      },
      {
        id: "void-crystal",
        name: "Void Crystal",
        description: "A dark crystal from the Elite floors and their guardians. Needed for upgrades past +8. Never sold: it only drops.",
        price: null,
        fromFloor: 51,
        sellValue: 60,
        color: "#FF8A3D",
      },
      {
        id: "eternium-ingot",
        name: "Eternium Ingot",
        description:
          "Metal that seems to remember being something greater. Found only on floor 50 and deeper, and almost never: Luck helps, a little. Needed for +11 and +12. Never sold by Denizens; it can be given to a friend or party member.",
        price: null,
        fromFloor: 50,
        sellValue: 1500,
        color: "#F4F1E6",
        tradable: true,
      },
    ] satisfies Omit<MaterialDefinition, "placeholder">[]
  ).map((m) => [m.id, { ...m, placeholder: true as const }]),
);

export const MATERIAL_IDS = Object.keys(MATERIALS);

export interface UpgradeCost {
  nexium: number;
  materials: Record<string, number>;
}

/**
 * The fixed cost of taking a piece from +`from` to +`from + 1`. Upgrades never
 * fail: pay this and the piece is one level higher, every time.
 */
export function upgradeCost(baseId: string, rarity: Rarity, from: number): UpgradeCost | null {
  const base = GEAR[baseId];
  if (!base || from < 0 || from >= MAX_UPGRADE) return null;
  const next = from + 1;
  const g = base.grade;
  const materials: Record<string, number> = { "rune-dust": next * (1 + half(g)) };
  if (next >= 4) materials["etherite-shard"] = (next - 3) * half(g);
  if (next >= 7) materials["starmetal-ingot"] = next - 6;
  if (next >= 9) materials["void-crystal"] = next - 8;
  if (next >= 11) materials["eternium-ingot"] = next - 10;
  return { nexium: Math.round(gearPrice(base, rarity) * 0.15 * next), materials };
}

/* ---------- Sums ---------- */

export const STAT_ZERO = (): StatBlock => {
  const s = {} as StatBlock;
  for (const id of STAT_IDS) s[id] = 0;
  return s;
};
