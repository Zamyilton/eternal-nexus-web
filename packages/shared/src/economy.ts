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
import { maxVitalsOf, priceDiscountOf } from "./growth/statMath";

/** Nexium every Legend receives once, from the server ("Initial Spawn"). Placeholder amount. */
export const STARTING_NEXIUM = 500;

/* ---------- Denizens (NPCs) in the capital ---------- */

export type NpcId = "kaelan" | "thalorin" | "rorik" | "market-trader" | "reallocator" | "blacksmith";

export interface NpcDefinition {
  id: NpcId;
  /** Canon name, or a generic Denizen title when canon names nobody. */
  name: string;
  /** Short line under the name tag. */
  title: string;
  /** Landmark (townLayout.ts) the NPC stands at. */
  siteId: string;
  /** trainer: teaches skills (and sells their class's weapons); shop: sells; reallocation: resets stat points; smith: upgrades gear. */
  role: "trainer" | "shop" | "reallocation" | "smith";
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
    intro:
      "Potions, armour, trinkets and Rune Dust. Buys unwanted gear too. Legends with a silver tongue (Charisma) pay less and get more.",
  },
  // Canon: "a Stat Reallocation NPC found in the capital city of Planet Aetheria". Canon gives no name; placeholder title and post.
  reallocator: {
    id: "reallocator",
    name: "Stat Reallocator",
    title: "Stat Reallocation",
    siteId: "library",
    role: "reallocation",
    appearance: { v: 2, hd: 1, fc: 0, hs: 2, hc: 4, sk: 5, bd: 0, of: 1, oc: 5 },
    weaponClass: "mage",
    unarmed: true,
    intro: "Unbinds the stat points a Legend has placed so they can be placed again, for a Nexium fee that grows with level.",
  },
  // Canon names no smith; the Artisan subclass does blacksmithing. A generic Denizen at the capital's smithy, placeholder.
  blacksmith: {
    id: "blacksmith",
    name: "Blacksmith",
    title: "Gear upgrades",
    siteId: "smithy",
    role: "smith",
    appearance: { v: 2, hd: 2, fc: 0, hs: 4, hc: 2, sk: 6, bd: 2, of: 3, oc: 6 },
    weaponClass: "swordsman",
    unarmed: true,
    intro: "Upgrades gear with Nexium and materials. Every upgrade has a fixed price and never fails.",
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

// Gear lives in growth/gear.ts (instances with rarity and upgrades); materials
// for upgrades too. ITEMS here are the stackable consumables.

interface ItemBase {
  id: string;
  name: string;
  description: string;
  /** Base Nexium price before any Charisma discount. */
  price: number;
  /** Most a Legend can carry. */
  maxStack: number;
  seller: NpcId;
  /** Level needed to buy it. */
  level: number;
  placeholder?: true;
}

export interface PotionDefinition extends ItemBase {
  kind: "potion";
  restores: { hp?: number; mana?: number };
}

export type ItemDefinition = PotionDefinition;

const potion = (
  id: string,
  name: string,
  description: string,
  price: number,
  level: number,
  restores: PotionDefinition["restores"],
  placeholder?: true,
): PotionDefinition => ({
  id,
  kind: "potion",
  name,
  description,
  price,
  level,
  maxStack: 20,
  seller: "market-trader",
  restores,
  ...(placeholder ? { placeholder } : {}),
});

export const ITEMS: Record<string, ItemDefinition> = Object.fromEntries(
  [
    potion("health-potion", "Health Potion", "Replenishes lost HP. Single use.", 25, 1, { hp: 50 }),
    potion("mana-potion", "Mana Potion", "Replenishes depleted mana. Single use.", 25, 1, { mana: 50 }),
    // Canon: "high-tier potions restore larger amounts". Names, amounts and levels are placeholders.
    potion("greater-health-potion", "Greater Health Potion", "Replenishes a great deal of HP. Single use.", 90, 15, { hp: 250 }, true),
    potion("greater-mana-potion", "Greater Mana Potion", "Replenishes a great deal of mana. Single use.", 90, 15, { mana: 250 }, true),
    potion(
      "superior-health-potion",
      "Superior Health Potion",
      "Replenishes most of a seasoned Legend's HP. Single use.",
      260,
      35,
      { hp: 700 },
      true,
    ),
    potion(
      "superior-mana-potion",
      "Superior Mana Potion",
      "Replenishes most of a seasoned Legend's mana. Single use.",
      260,
      35,
      { mana: 700 },
      true,
    ),
  ].map((i) => [i.id, i]),
);

export const ITEM_LIST: ItemDefinition[] = Object.values(ITEMS);

export function itemsSoldBy(npc: NpcId): ItemDefinition[] {
  return ITEM_LIST.filter((i) => i.seller === npc);
}

/** Best potion of a kind a Legend carries (the dungeon's quick-drink buttons use it). */
export function bestPotion(inventory: Record<string, number>, restores: "hp" | "mana"): ItemDefinition | null {
  let best: ItemDefinition | null = null;
  for (const item of ITEM_LIST) {
    if (!inventory[item.id] || !item.restores[restores]) continue;
    if (!best || (item.restores[restores] ?? 0) > (best.restores[restores] ?? 0)) best = item;
  }
  return best;
}

/* ---------- Derived numbers ---------- */

/** Placeholder tuning for the hub economy. */
export const ECONOMY_TUNING = {
  /** Most potions or materials bought in one request. */
  maxPerPurchase: 10,
  /** Most pieces of gear a Legend can own. Loot past this is sold on the spot. */
  gearCapacity: 60,
} as const;

/* ---------- Nexium services (server-checked; docs/decisions.md "Nexium prices") ---------- */

/** Extra gear bag space, bought in steps from the Bag; each step costs more than the last. */
export const BAG_UPGRADE = {
  /** Slots added per step. */
  slots: 10,
  /** Most extra slots a Legend can buy (60 + 60 = 120 in all). */
  maxExtra: 60,
  /** Price of the first step; the nth step costs n times this. */
  price: 300,
} as const;

/** Gear pieces this Legend's bag holds. */
export function bagCapacity(p: { bagSlots?: number }): number {
  return ECONOMY_TUNING.gearCapacity + Math.min(BAG_UPGRADE.maxExtra, p.bagSlots ?? 0);
}

/** Price of the next bag step, or null once the bag is as big as it gets. */
export function bagUpgradePrice(p: { bagSlots?: number }): number | null {
  const bought = Math.floor((p.bagSlots ?? 0) / BAG_UPGRADE.slots);
  if ((bought + 1) * BAG_UPGRADE.slots > BAG_UPGRADE.maxExtra) return null;
  return BAG_UPGRADE.price * (bought + 1);
}

/**
 * Revival Charm: in Terra, a fallen Legend can get back up where they fell and
 * keep their uncollected rewards, once per run, if they pay before the run
 * ends for them. The price grows with depth (deeper floors put more at stake).
 */
export const REVIVAL_CHARM = {
  /** Share of max HP and mana restored. */
  restore: 0.5,
  /** Untouchable for this long after getting up, seconds. */
  invulnerableSeconds: 3,
  /** How long a solo Legend has to decide before the run ends, seconds. */
  decideSeconds: 20,
} as const;

/** Nexium for a Revival Charm on this floor (rounded to 10): 40 on floor 1, about 270 on floor 30, 1,610 on floor 99. */
export function revivalCost(floor: number): number {
  const f = Math.max(1, Math.floor(floor));
  return Math.max(40, Math.round((40 + 4 * f + 0.12 * f * f) / 10) * 10);
}

/** Swapping one of today's daily missions for another, once per mission per day. */
export const MISSION_REROLL_COST = 30;

export function maxVitals(stats: StatBlock): { hp: number; mana: number } {
  return maxVitalsOf(stats);
}

/** A Denizen's price after the Charisma discount (Merchants grow Charisma fastest, so they pay least). */
export function marketPrice(item: { price: number }, stats: StatBlock): number {
  return Math.max(1, Math.round(item.price * (1 - priceDiscountOf(stats))));
}

export function isStatId(v: unknown): v is StatId {
  return typeof v === "string" && (STAT_IDS as readonly string[]).includes(v);
}
