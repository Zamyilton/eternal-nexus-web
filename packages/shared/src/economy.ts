// Nexium economy for the Aetheria hub: the starting grant, what the training
// grounds teach, and what the market sells. The game server is the only thing
// that charges or credits Nexium; the client reads these tables to show prices.
//
// Canon (docs/canon.md → Currency & Finance, Skills & Abilities Acquisition):
//   - "Initial Spawn": a predetermined amount of Nexium is seeded at launch.
//   - Training grounds teach a pool of skills for "a small Nexium fee".
//   - Potions restore HP and Mana and never boost stats.
//   - Equipment boosts stack on top of base stats while equipped.
//   - Skills are class-locked.
// Canon gives no numbers and no names for base-class starter skills or
// market gear: everything marked `placeholder: true` is a stand-in for the
// owner to replace (see docs/decisions.md).

import type { AppearanceRecipe } from "./appearance";
import type { ClassId } from "./classes";
import type { StatBlock, StatId } from "./stats";
import { STAT_IDS } from "./stats";

/** Nexium every Legend receives once, from the server ("Initial Spawn"). Placeholder amount. */
export const STARTING_NEXIUM = 500;

/* ---------- Denizens (NPCs) in the capital ---------- */

export type NpcId = "kaelan" | "thalorin" | "rorik" | "market-trader";

export interface NpcDefinition {
  id: NpcId;
  /** Canon name, or a generic Denizen title when canon names nobody. */
  name: string;
  /** Short line under the name tag. */
  title: string;
  /** Landmark (townLayout.ts) the NPC stands at. */
  siteId: string;
  role: "trainer" | "shop";
  /** Look, built from the same parts as Legends. */
  appearance: AppearanceRecipe;
  /** Picks the weapon the NPC carries. */
  weaponClass: ClassId;
  /** Carries no weapon (Commander Rorik teaches unarmed combat). */
  unarmed?: boolean;
  /** One line shown when the panel opens. */
  intro: string;
}

export const NPCS: Record<NpcId, NpcDefinition> = {
  kaelan: {
    id: "kaelan",
    name: "Zodiac Paragon Kaelan",
    title: "Swordmaster's Guild",
    siteId: "swordmasters-guild",
    role: "trainer",
    appearance: { v: 2, hd: 0, fc: 0, hs: 3, hc: 4, sk: 1, bd: 2, of: 4, oc: 0 },
    weaponClass: "swordsman",
    intro: "The strongest Swordsman on Aetheria leads the guild and can teach nine in ten of all sword skills.",
  },
  thalorin: {
    id: "thalorin",
    name: "Astral Transmuter Thalorin",
    title: "The Mage Tower",
    siteId: "mage-tower",
    role: "trainer",
    appearance: { v: 2, hd: 1, fc: 0, hs: 6, hc: 4, sk: 0, bd: 0, of: 1, oc: 2 },
    weaponClass: "mage",
    intro: "A venerable Alchemist who oversees the training of mages, from the basics of spellcasting to elemental manipulation.",
  },
  rorik: {
    id: "rorik",
    name: "Commander Rorik",
    title: "Combat Training Ground",
    siteId: "combat-training",
    role: "trainer",
    appearance: { v: 2, hd: 2, fc: 0, hs: 4, hc: 2, sk: 4, bd: 2, of: 3, oc: 3 },
    weaponClass: "swordsman",
    unarmed: true,
    intro: "A seasoned warrior who trains Legends in unarmed combat and battlefield tactics.",
  },
  "market-trader": {
    id: "market-trader",
    name: "Market Trader",
    title: "Potions & gear",
    siteId: "market",
    role: "shop",
    appearance: { v: 2, hd: 0, fc: 0, hs: 5, hc: 1, sk: 3, bd: 1, of: 2, oc: 1 },
    weaponClass: "merchant",
    intro: "Potions and basic gear for Legends starting out. Merchants with a silver tongue (Charisma) pay less.",
  },
};

export const NPC_LIST: NpcDefinition[] = Object.values(NPCS);

/** How close (metres) a Legend must stand to an NPC to trade. Checked by the server. */
export const INTERACT_RADIUS = 4.5;

/* ---------- Skills (training grounds) ---------- */

export interface SkillDefinition {
  id: string;
  name: string;
  /** Class lock (canon: skills are class-locked). */
  classId: ClassId;
  trainer: NpcId;
  /** Nexium fee. */
  price: number;
  manaCost: number;
  description: string;
  placeholder: true;
}

const skill = (s: Omit<SkillDefinition, "placeholder">): SkillDefinition => ({ ...s, placeholder: true });

export const SKILLS: Record<string, SkillDefinition> = Object.fromEntries(
  [
    skill({
      id: "rising-slash",
      name: "Rising Slash",
      classId: "swordsman",
      trainer: "kaelan",
      price: 120,
      manaCost: 4,
      description: "An upward cut that knocks a foe off balance.",
    }),
    skill({
      id: "guard-stance",
      name: "Guard Stance",
      classId: "swordsman",
      trainer: "kaelan",
      price: 180,
      manaCost: 6,
      description: "Brace behind the blade to take less damage for a few seconds.",
    }),
    skill({
      id: "mana-bolt",
      name: "Mana Bolt",
      classId: "mage",
      trainer: "thalorin",
      price: 120,
      manaCost: 5,
      description: "A bolt of raw mana fired from the staff.",
    }),
    skill({
      id: "arcane-ward",
      name: "Arcane Ward",
      classId: "mage",
      trainer: "thalorin",
      price: 180,
      manaCost: 8,
      description: "A shimmering ward that absorbs the next blow.",
    }),
    skill({
      id: "snare-trap",
      name: "Snare Trap",
      classId: "merchant",
      trainer: "rorik",
      price: 120,
      manaCost: 4,
      description: "Set a spring snare that roots the first foe to step on it.",
    }),
    skill({
      id: "lucky-shot",
      name: "Lucky Shot",
      classId: "merchant",
      trainer: "rorik",
      price: 180,
      manaCost: 6,
      description: "A hand-crossbow bolt whose critical chance rises with Luck.",
    }),
  ].map((s) => [s.id, s]),
);

export const SKILL_LIST: SkillDefinition[] = Object.values(SKILLS);

export function skillsTaughtBy(npc: NpcId): SkillDefinition[] {
  return SKILL_LIST.filter((s) => s.trainer === npc);
}

/* ---------- Items (market) ---------- */

export const GEAR_SLOTS = ["head", "body", "feet", "accessory"] as const;
export type GearSlot = (typeof GEAR_SLOTS)[number];

export const GEAR_SLOT_NAMES: Record<GearSlot, string> = { head: "Head", body: "Body", feet: "Feet", accessory: "Accessory" };

interface ItemBase {
  id: string;
  name: string;
  description: string;
  /** Base Nexium price before any Charisma discount. */
  price: number;
  /** Most a Legend can carry. */
  maxStack: number;
  seller: NpcId;
  placeholder?: true;
}

export interface PotionDefinition extends ItemBase {
  kind: "potion";
  restores: { hp?: number; mana?: number };
}

export interface GearDefinition extends ItemBase {
  kind: "gear";
  slot: GearSlot;
  /** Stat points added while equipped (canon: Equipment Boosts). */
  bonus: Partial<StatBlock>;
}

export type ItemDefinition = PotionDefinition | GearDefinition;

export const ITEMS: Record<string, ItemDefinition> = Object.fromEntries(
  (
    [
      {
        id: "health-potion",
        kind: "potion",
        name: "Health Potion",
        description: "Replenishes lost HP. Single use.",
        price: 25,
        maxStack: 20,
        seller: "market-trader",
        restores: { hp: 50 },
      },
      {
        id: "mana-potion",
        kind: "potion",
        name: "Mana Potion",
        description: "Replenishes depleted mana. Single use.",
        price: 25,
        maxStack: 20,
        seller: "market-trader",
        restores: { mana: 50 },
      },
      {
        id: "leather-cap",
        kind: "gear",
        name: "Leather Cap",
        description: "Boiled leather that turns a glancing blow.",
        price: 60,
        maxStack: 1,
        seller: "market-trader",
        slot: "head",
        bonus: { defense: 1 },
        placeholder: true,
      },
      {
        id: "padded-jerkin",
        kind: "gear",
        name: "Padded Jerkin",
        description: "Quilted cloth armour for the first floors of Terra.",
        price: 110,
        maxStack: 1,
        seller: "market-trader",
        slot: "body",
        bonus: { hp: 2, defense: 1 },
        placeholder: true,
      },
      {
        id: "travellers-boots",
        kind: "gear",
        name: "Traveller's Boots",
        description: "Light boots for a quicker step.",
        price: 70,
        maxStack: 1,
        seller: "market-trader",
        slot: "feet",
        bonus: { agility: 1 },
        placeholder: true,
      },
      {
        id: "copper-charm",
        kind: "gear",
        name: "Copper Charm",
        description: "A worn charm said to bring a little luck.",
        price: 90,
        maxStack: 1,
        seller: "market-trader",
        slot: "accessory",
        bonus: { luck: 1, mana: 1 },
        placeholder: true,
      },
    ] satisfies ItemDefinition[]
  ).map((i) => [i.id, i]),
);

export const ITEM_LIST: ItemDefinition[] = Object.values(ITEMS);

export function itemsSoldBy(npc: NpcId): ItemDefinition[] {
  return ITEM_LIST.filter((i) => i.seller === npc);
}

/* ---------- Derived numbers ---------- */

/** Placeholder tuning for the hub economy and vitals. */
export const ECONOMY_TUNING = {
  /** Max HP and Mana per point of the HP and Mana stats. */
  vitalsPerPoint: 10,
  /** Market discount per Charisma point above the base value. */
  discountPerCharisma: 0.01,
  /** Cap on the Charisma discount. */
  maxDiscount: 0.2,
  /** Base Charisma (no discount at or below this). */
  baseCharisma: 10,
  /** Most potions bought in one request. */
  maxPerPurchase: 10,
} as const;

/** Base stats plus equipped gear bonuses. */
export function effectiveStats(stats: StatBlock, equipped: Partial<Record<GearSlot, string>>): StatBlock {
  const out = { ...stats };
  for (const itemId of Object.values(equipped)) {
    const item = itemId ? ITEMS[itemId] : undefined;
    if (item?.kind !== "gear") continue;
    for (const [stat, bonus] of Object.entries(item.bonus) as Array<[StatId, number]>) out[stat] += bonus;
  }
  return out;
}

export function maxVitals(stats: StatBlock): { hp: number; mana: number } {
  return { hp: stats.hp * ECONOMY_TUNING.vitalsPerPoint, mana: stats.mana * ECONOMY_TUNING.vitalsPerPoint };
}

/** Market price after the Charisma discount (Merchants grow Charisma fastest, so they pay least). */
export function marketPrice(item: ItemDefinition, stats: StatBlock): number {
  const t = ECONOMY_TUNING;
  const discount = Math.min(t.maxDiscount, Math.max(0, (stats.charisma - t.baseCharisma) * t.discountPerCharisma));
  return Math.max(1, Math.round(item.price * (1 - discount)));
}

export function isStatId(v: unknown): v is StatId {
  return typeof v === "string" && (STAT_IDS as readonly string[]).includes(v);
}
