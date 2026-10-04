// Races. Source: docs/canon.md → "Race-Switching Mechanic".
// Every Legend starts human. Race-switching is late-game, permanent and irreversible.

import type { StatId } from "./stats";

export const RACE_IDS = ["human", "demon", "celestial", "elf", "fairy", "giant"] as const;
export type RaceId = (typeof RACE_IDS)[number];

export type SkillReclassification = "enhanced" | "retained" | "removed";

export interface RaceDefinition {
  id: RaceId;
  name: string;
  homeworld: string;
  /** Stats canon says this race boosts. */
  boosts: StatId[];
  /** Stats canon says this race is weaker in. */
  penalties: StatId[];
  description: string;
}

export const STARTING_RACE: RaceId = "human";

export const RACES: Record<RaceId, RaceDefinition> = {
  human: {
    id: "human",
    name: "Human",
    homeworld: "Planet Aetheria",
    boosts: [],
    penalties: [],
    description: "Every Legend enters the Nexus as a human. It is the universal starting point — familiar, balanced, and forgiving.",
  },
  demon: {
    id: "demon",
    name: "Demon",
    homeworld: "Planet Infernus",
    boosts: ["strength", "mana", "stamina"],
    penalties: [],
    description:
      "The most aggressive and combat-oriented of all races. Demons receive massive boosts to Strength, Mana, and Stamina, and their fire and dark-aligned skills are significantly enhanced. They are naturally resistant to high-concentration mana environments. Demons are unwelcome on Planet Celestia and face hostility from Celestial NPCs. All holy and divine-aligned skills are removed at transformation.",
  },
  celestial: {
    id: "celestial",
    name: "Celestial",
    homeworld: "Planet Celestia",
    boosts: ["mana", "intelligence", "charisma"],
    penalties: [],
    description:
      "The most balanced and spiritually attuned race. Healing, light, and divine magic are significantly enhanced, and Celestials enjoy favorable reputations across most of the galaxy. Newly transformed Celestials are held on Planet Celestia for a mandatory acclimation period. All dark and infernal-aligned skills are removed at transformation.",
  },
  elf: {
    id: "elf",
    name: "Elf",
    homeworld: "Planet Arcadia",
    boosts: ["agility", "perception", "intelligence"],
    penalties: [],
    description:
      "Precise, perceptive, and deeply attuned to nature. Nature and archery-aligned skills are enhanced; heightened Perception makes Elves nearly impossible to ambush. Brute-force and heavy-armor skills are weakened at transformation.",
  },
  fairy: {
    id: "fairy",
    name: "Fairy",
    homeworld: "Planet Arcadia",
    boosts: ["luck", "intelligence", "mana"],
    penalties: ["strength", "defense"],
    description:
      "Deceptively powerful for their appearance. Illusion, enchantment, and nature magic are significantly enhanced, and their small form grants an innate evasion bonus. Their flexible mana circuits mean fewer skills are removed at transformation than with any other race.",
  },
  giant: {
    id: "giant",
    name: "Giant",
    homeworld: "Planet Arcadia",
    boosts: ["hp", "strength", "defense"],
    penalties: ["agility", "mana"],
    description:
      "The most physically dominant race in the Nexus, with the largest boosts to HP, Strength, and Defense. Their size makes them slower and their mana pools are the smallest of all races. Stealth, illusion, and agility-based skills are removed at transformation.",
  },
};

/** Canon requirements for race-switching; all three must be met. Thresholds/fees are TBD. */
export const RACE_SWITCH_REQUIREMENTS = [
  "Level & rank threshold (harsher for some target races)",
  "Race-unlock quest in the target race's homeland",
  "Nexium fee paid to the Transformation Sage on Planet Aetheria",
] as const;
