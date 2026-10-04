// Classes, subclasses and branches. Source: docs/canon.md → "Classes & Subclasses".
//
// Terminology follows CLAUDE.md: a class (Swordsman, Mage, Merchant) has two
// subclasses (e.g. Knight, Duelist), and each subclass has branches
// (e.g. Paladin, Berserker, Guardian). Canon calls the branches "Subclasses"
// under each numbered heading; the content is identical.

import type { StatId } from "./stats";
import type { MartialRankTier } from "./ranks";

export const CLASS_IDS = ["swordsman", "mage", "merchant"] as const;
export type ClassId = (typeof CLASS_IDS)[number];

export type SubclassId = "knight" | "duelist" | "elementalist" | "enchanter" | "trader" | "entrepreneur";

export type BranchId =
  // Knight
  | "paladin"
  | "berserker"
  | "guardian"
  // Duelist
  | "swashbuckler"
  | "assassin"
  | "true-duelist"
  // Elementalist
  | "pyromancer"
  | "cryomancer"
  | "electromancer"
  | "geomancer"
  // Enchanter
  | "buffer"
  | "debuffer"
  | "utility-enchanter"
  // Trader ("merchant-trade" is canon's "Merchant" branch; renamed id to avoid clashing with the class id)
  | "merchant-trade"
  | "smuggler"
  | "artisan"
  // Entrepreneur
  | "inventor"
  | "tycoon"
  | "patron";

/** The weapon a class carries. The avatar's weapon always follows the class. */
export type WeaponKind = "sword" | "staff" | "gadget";

export interface BranchDefinition {
  id: BranchId;
  name: string;
  description: string;
  /** Key abilities named in canon (only some branches list them). */
  keyAbilities: string[];
}

export interface SubclassDefinition {
  id: SubclassId;
  name: string;
  description: string;
  /**
   * Martial Arts rank tier at which this subclass can be chosen.
   * Canon: "may further specialize into subclasses as they advance in rank" — the
   * exact tier is a web-edition placeholder (see docs/decisions.md).
   */
  unlockRankTier: MartialRankTier;
  /** Martial Arts rank tier at which a branch of this subclass can be chosen. Placeholder, as above. */
  branchUnlockRankTier: MartialRankTier;
  branches: BranchDefinition[];
}

export interface ClassDefinition {
  id: ClassId;
  name: string;
  /** Two-word label used on class cards. */
  tagline: string;
  /** Canon description, verbatim. */
  description: string;
  /** Canon class affinities: stats that grow faster from the same allocated points. */
  affinities: [StatId, StatId, StatId];
  /** Canon one-liner that accompanies the affinities. */
  affinityNote: string;
  weapon: WeaponKind;
  weaponName: string;
  /** How the class fights in the web edition (adaptation notes live in docs/decisions.md). */
  combatStyle: string;
  subclasses: [SubclassDefinition, SubclassDefinition];
}

const SUBCLASS_UNLOCK: MartialRankTier = 2; // Primordial Adept (placeholder)
const BRANCH_UNLOCK: MartialRankTier = 3; // Dual Force Sentinel (placeholder)

export const CLASSES: Record<ClassId, ClassDefinition> = {
  swordsman: {
    id: "swordsman",
    name: "Swordsman",
    tagline: "Frontline",
    description:
      "Swordsmen are the backbone of frontline combat in the Nexus. Whether they wield their blade with raw power or razor precision, they command respect on every battlefield.",
    affinities: ["strength", "defense", "agility"],
    affinityNote: "Built for the frontline.",
    weapon: "sword",
    weaponName: "Sword",
    combatStyle: "Close-quarters blade work: heavy, guarded strikes or fast, precise ones.",
    subclasses: [
      {
        id: "knight",
        name: "Knight",
        description:
          "Noble warriors clad in heavy armor, Knights excel in frontline combat — wielding swords, shields, and heavy weaponry to defend their allies and vanquish foes.",
        unlockRankTier: SUBCLASS_UNLOCK,
        branchUnlockRankTier: BRANCH_UNLOCK,
        branches: [
          {
            id: "paladin",
            name: "Paladin",
            description:
              "Combines martial prowess with divine magic, serving as a beacon of hope on the battlefield. Can heal allies, smite enemies with holy power, and turn undead.",
            keyAbilities: [],
          },
          {
            id: "berserker",
            name: "Berserker",
            description:
              "Embraces the fury of battle, sacrificing defense for raw offensive power. Specializes in massive two-handed weapon damage and berserker rage abilities.",
            keyAbilities: [],
          },
          {
            id: "guardian",
            name: "Guardian",
            description:
              "Masters of defense and protection, focusing on shielding allies, mitigating damage, blocking attacks, taunting enemies, and providing crowd control.",
            keyAbilities: [],
          },
        ],
      },
      {
        id: "duelist",
        name: "Duelist",
        description:
          "Agile and cunning fighters, Duelists rely on speed, precision, and finesse to outmaneuver opponents and strike with deadly accuracy.",
        unlockRankTier: SUBCLASS_UNLOCK,
        branchUnlockRankTier: BRANCH_UNLOCK,
        branches: [
          {
            id: "swashbuckler",
            name: "Swashbuckler",
            description:
              "Masters of swordplay and acrobatics, excelling in close-quarters combat through flashy maneuvers and quick strikes.",
            keyAbilities: [],
          },
          {
            id: "assassin",
            name: "Assassin",
            description:
              "Shadows in the night — specialists in stealth, assassination, and ambush tactics. They strike from darkness with lethal precision.",
            keyAbilities: [],
          },
          {
            id: "true-duelist",
            name: "True Duelist",
            description:
              "Masters of one-on-one combat, possessing exceptional skill with their chosen weapon. Can parry and counter enemy attacks with outstanding finesse.",
            keyAbilities: [],
          },
        ],
      },
    ],
  },
  mage: {
    id: "mage",
    name: "Mage",
    tagline: "Arcane",
    description:
      "Mages are masters of arcane energy, capable of reshaping reality through the manipulation of mana. Their power is immense but demands intensive study and precision.",
    affinities: ["mana", "intelligence", "stamina"],
    affinityNote: "Built for sustained magical output.",
    weapon: "staff",
    weaponName: "Staff",
    combatStyle: "Ranged spellcasting: elemental damage, or buffs, debuffs and battlefield control.",
    subclasses: [
      {
        id: "elementalist",
        name: "Elementalist",
        description:
          "Masters of elemental magic, Elementalists wield the powers of fire, ice, lightning, and earth to devastate enemies and control the battlefield.",
        unlockRankTier: SUBCLASS_UNLOCK,
        branchUnlockRankTier: BRANCH_UNLOCK,
        branches: [
          {
            id: "pyromancer",
            name: "Pyromancer",
            description: "Specializes in fire magic, dealing damage over time and causing explosive bursts of flame.",
            keyAbilities: ["Fireball", "Flame Wave", "Inferno"],
          },
          {
            id: "cryomancer",
            name: "Cryomancer",
            description: "Masters of ice magic, capable of freezing enemies and creating barriers of ice for defense.",
            keyAbilities: ["Frost Bolt", "Frost Nova", "Blizzard"],
          },
          {
            id: "electromancer",
            name: "Electromancer",
            description: "Harnesses lightning to shock and stun foes, and manipulates electrical currents for various effects.",
            keyAbilities: ["Lightning Bolt", "Chain Lightning", "Thunderstorm"],
          },
          {
            id: "geomancer",
            name: "Geomancer",
            description: "Controls the earth itself, shaping terrain and summoning rockslides and earthquakes.",
            keyAbilities: ["Earthquake", "Stone Spikes", "Terraform"],
          },
        ],
      },
      {
        id: "enchanter",
        name: "Enchanter",
        description:
          "Enchanters focus on imbuing objects and allies with magical enhancements — providing buffs, debuffs, and utility spells to support allies or hinder enemies.",
        unlockRankTier: SUBCLASS_UNLOCK,
        branchUnlockRankTier: BRANCH_UNLOCK,
        branches: [
          {
            id: "buffer",
            name: "Buffer",
            description: "Specializes in beneficial buffs: increased damage, defense, and movement speed.",
            keyAbilities: ["Blessing of Strength", "Shielding Ward", "Haste"],
          },
          {
            id: "debuffer",
            name: "Debuffer",
            description: "Masters of curses and hexes — weakening foes and inflicting status ailments.",
            keyAbilities: ["Curse of Weakness", "Hex of Confusion", "Disease Cloud"],
          },
          {
            id: "utility-enchanter",
            name: "Utility Enchanter",
            description: "Provides teleportation, invisibility, and crowd control effects to manipulate the battlefield.",
            keyAbilities: ["Teleport", "Invisibility", "Crowd Control"],
          },
        ],
      },
    ],
  },
  merchant: {
    id: "merchant",
    name: "Merchant",
    tagline: "Economy",
    description:
      "Not every Legend conquers the Nexus through combat. Merchants are the economic backbone of the galaxy — shrewd, resourceful, and often more powerful than any sword. They control trade routes, craft the finest goods, and build empires from coin alone.",
    affinities: ["luck", "charisma", "perception"],
    affinityNote: "Built for social dominance and opportunism.",
    weapon: "gadget",
    weaponName: "Gadget crossbow",
    combatStyle:
      "Gadgets, traps and luck-driven crits. The real edge is economic: bonus Nexium per floor and better prices through Charisma.",
    subclasses: [
      {
        id: "trader",
        name: "Trader",
        description:
          "Shrewd businesspeople who excel in commerce, negotiation, and resource management. They buy low, sell high, and thrive in the world of economics.",
        unlockRankTier: SUBCLASS_UNLOCK,
        branchUnlockRankTier: BRANCH_UNLOCK,
        branches: [
          {
            id: "merchant-trade",
            name: "Merchant",
            description:
              "Focuses on buying, selling, and trading goods for profit. Can establish trade routes, negotiate deals, and manipulate market prices to maximize gains.",
            keyAbilities: [],
          },
          {
            id: "smuggler",
            name: "Smuggler",
            description:
              "Deals in illicit goods and contraband — smuggling past authorities and selling on the black market. Specializes in stealth, deception, and evading enforcers.",
            keyAbilities: [],
          },
          {
            id: "artisan",
            name: "Artisan",
            description:
              "Masters of craftsmanship and production, creating high-quality goods using skills in crafting, blacksmithing, and alchemy.",
            keyAbilities: [],
          },
        ],
      },
      {
        id: "entrepreneur",
        name: "Entrepreneur",
        description:
          "Visionary builders with a knack for innovation, Entrepreneurs seek to revolutionize industries and build business empires from the ground up.",
        unlockRankTier: SUBCLASS_UNLOCK,
        branchUnlockRankTier: BRANCH_UNLOCK,
        branches: [
          {
            id: "inventor",
            name: "Inventor",
            description:
              "Pioneers of new technologies — creating groundbreaking gadgets, devices, and tools to revolutionize the Nexus. Specializes in engineering and creative problem-solving.",
            keyAbilities: [],
          },
          {
            id: "tycoon",
            name: "Tycoon",
            description:
              "Masters of finance and business management, building vast enterprises including shops, factories, and corporations. Excels in investment and strategic planning.",
            keyAbilities: [],
          },
          {
            id: "patron",
            name: "Patron",
            description:
              "Benefactors and philanthropists who use wealth and influence to support artists, scholars, and charitable causes — shaping the cultural and social fabric of the Nexus.",
            keyAbilities: [],
          },
        ],
      },
    ],
  },
};

export const CLASS_LIST: ClassDefinition[] = CLASS_IDS.map((id) => CLASSES[id]);

export function isClassId(value: unknown): value is ClassId {
  return typeof value === "string" && (CLASS_IDS as readonly string[]).includes(value);
}

/** Canon: skills are class-locked; absorbing an off-class skill is rejected by the mana circuit. */
export const SKILLS_ARE_CLASS_LOCKED = true;
