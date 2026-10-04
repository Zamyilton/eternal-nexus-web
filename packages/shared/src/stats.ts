// The ten core stats. Source: docs/canon.md → "Stats System".
// Order follows the canon manuscript.

export const STAT_IDS = [
  "hp",
  "mana",
  "strength",
  "defense",
  "agility",
  "intelligence",
  "luck",
  "stamina",
  "charisma",
  "perception",
] as const;

export type StatId = (typeof STAT_IDS)[number];

export type StatBlock = Record<StatId, number>;

export interface StatDefinition {
  id: StatId;
  /** Display name as written in canon. */
  name: string;
  /** Short abbreviation for compact HUDs. */
  abbr: string;
  /** One-line summary for tooltips. */
  summary: string;
  /** Full canon description. */
  description: string;
  /** Canon notes on which classes/subclasses grow this stat faster. */
  growthNotes: string[];
}

export const STATS: Record<StatId, StatDefinition> = {
  hp: {
    id: "hp",
    name: "HP",
    abbr: "HP",
    summary: "Damage you can take before falling.",
    description:
      "The total amount of damage a Legend can sustain before falling. When HP reaches zero, the Legend is considered defeated. HP regenerates gradually over time when out of combat, and can be restored through healing skills, potions, or the aid of support-class Legends.",
    growthNotes: ["Knights and Guardians naturally accumulate HP faster than other classes."],
  },
  mana: {
    id: "mana",
    name: "Mana",
    abbr: "MP",
    summary: "Energy for every skill; also resists ambient mana pressure.",
    description:
      "The energy source for all skills and abilities. Every skill activation consumes mana, and a Legend without mana is stripped of their most powerful tools. Mana regenerates naturally over time and can be restored through potions or channeling in a safe environment. On high-concentration planets like Nexus and Infernus, a Legend's mana pool affects how long they can resist the ambient mana pressure.",
    growthNotes: ["Mage-class Legends have the largest mana pools by default.", "Swordsmen and Merchants tend to have smaller reserves."],
  },
  strength: {
    id: "strength",
    name: "Strength",
    abbr: "STR",
    summary: "Raw melee damage and carrying capacity.",
    description: "Governs the raw physical damage a Legend deals in melee combat and determines carrying capacity for weapons and gear.",
    growthNotes: [
      "Knight and Berserker subclasses see the most return on investment from Strength.",
      "Swordsmen grow Strength at the fastest natural rate of any class.",
    ],
  },
  defense: {
    id: "defense",
    name: "Defense",
    abbr: "DEF",
    summary: "Reduces the proportion of physical damage taken.",
    description:
      "Reduces incoming physical damage from attacks. Defense does not make a Legend invulnerable — it reduces the proportion of damage received. Heavily armored builds favour stacking Defense alongside HP for maximum survivability on the frontline.",
    growthNotes: ["Guardian subclass Legends gain Defense at double the rate of most other classes."],
  },
  agility: {
    id: "agility",
    name: "Agility",
    abbr: "AGI",
    summary: "Movement speed, dodge chance and attack speed.",
    description:
      "Controls movement speed, dodge chance, and attack speed. A highly agile Legend is harder to hit, strikes faster, and can reposition more effectively in battle. Agility also affects a Legend's ability to navigate hazardous terrain on volatile planets like Tempest.",
    growthNotes: ["Duelist and Assassin subclasses scale most aggressively with Agility."],
  },
  intelligence: {
    id: "intelligence",
    name: "Intelligence",
    abbr: "INT",
    summary: "Amplifies all magic; skills level faster.",
    description:
      "Amplifies the power of all magic-based skills and abilities. For Mage-class Legends, Intelligence is the most critical offensive stat — directly multiplying spell damage, enchantment potency, and the effectiveness of buffs and debuffs. Intelligence also accelerates the rate at which skill levels improve through use.",
    growthNotes: ["The most critical offensive stat for Mage-class Legends."],
  },
  luck: {
    id: "luck",
    name: "Luck",
    abbr: "LCK",
    summary: "Crit chance, loot quality, rare drops and hidden events.",
    description:
      "The most unpredictable stat in the Nexus. Luck influences critical strike chance, loot drop quality, rare skill drop rates from monsters, and the odds of encountering hidden events and treasure. A Legend with extraordinarily high Luck may occasionally trigger outcomes that defy normal probability.",
    growthNotes: ["Merchant-class Legends naturally accumulate Luck faster than combat classes."],
  },
  stamina: {
    id: "stamina",
    name: "Stamina",
    abbr: "STA",
    summary: "Endurance before effort degrades.",
    description:
      "Governs endurance — how long a Legend can maintain sustained physical or magical effort before tiring. Low Stamina causes skills to consume more mana and physical actions to become less effective over prolonged engagements. Stamina also determines how long a Legend can survive in harsh planetary environments.",
    growthNotes: [],
  },
  charisma: {
    id: "charisma",
    name: "Charisma",
    abbr: "CHA",
    summary: "NPC disposition, quest rewards and trade prices.",
    description:
      "The social currency of the Nexus. Charisma affects NPC disposition towards a Legend, unlocking better quest rewards, exclusive dialogue options, and favorable trade prices. High Charisma Legends can recruit NPCs as companions, sway faction allegiances, and run for Regional Chief with a natural reputation advantage.",
    growthNotes: ["Merchant-class Legends and Patrons gain Charisma fastest."],
  },
  perception: {
    id: "perception",
    name: "Perception",
    abbr: "PER",
    summary: "Spot hidden enemies, traps, passages and loot.",
    description:
      "Determines a Legend's awareness of their surroundings — detecting hidden enemies, traps, secret passages, and concealed loot. High Perception Legends are harder to ambush and more likely to notice environmental clues that lead to hidden quests or ancient relics. Perception also gives early warning before ambient mana becomes lethal on a new planet.",
    growthNotes: ["Assassin and Smuggler subclasses grow Perception fastest."],
  },
};

/** Canon: "every Legend gains a set number of stat points … allocation is entirely manual". */
export const STAT_ALLOCATION_RULES = {
  manualAllocationOnly: true,
  /** Canon: points can be redistributed at the Stat Reallocation NPC in Aetheria's capital for a Nexium fee that scales with level. */
  reallocationNpcLocation: "Capital city of Planet Aetheria",
  reallocationFeeScalesWithLevel: true,
} as const;

/**
 * Web-edition tuning values. Canon gives no numbers for these; they are placeholders
 * recorded in docs/decisions.md and will be balanced in Phase 3.
 */
export const STAT_TUNING = {
  /** Canon: "all Legends begin with the same base stats". The value itself is a placeholder. */
  baseStatValue: 10,
  /** Stat points granted per level-up. Placeholder. */
  pointsPerLevel: 5,
  /** Extra return per point spent in a class affinity stat. Canon says "accelerated rate"; 1.5× is a placeholder. */
  affinityMultiplier: 1.5,
} as const;

export function createBaseStats(): StatBlock {
  const block = {} as StatBlock;
  for (const id of STAT_IDS) block[id] = STAT_TUNING.baseStatValue;
  return block;
}
