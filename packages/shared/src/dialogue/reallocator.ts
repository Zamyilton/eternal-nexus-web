// The Stat Reallocator at the Grand Library (canon: "a Stat Reallocation NPC
// found in the capital city of Planet Aetheria" who redistributes points for a
// Nexium fee that scales with level; canon gives no name, so the name is a
// generic Denizen title). Quiet, exact, a little dry; speaks like a scholar
// balancing a ledger. Calls Legends by name. How to edit: see types.ts.

import type { NpcDialogue } from "./types";

export const REALLOCATOR: NpcDialogue = {
  npcId: "reallocator",
  greeting: [
    {
      when: { maxLevel: 1 },
      text: "Level 1, {name}? You have nothing placed yet, so there is nothing for me to undo. Come back after your first level.",
    },
    [
      "Good day, {name}. You wish to look at your stats again? Ask what you like.",
      "Ah, {name}. Every point you place can be placed again, for a price. Ask.",
    ],
  ],
  unknown: [
    "That is not in my ledger, {name}. Stats, points and fees I can explain.",
    "I couldn't say. The Library's shelves may know; I keep only the accounts of Legends' stats.",
    "Outside my study, I'm afraid. Ask me about stats or reallocation.",
  ],
  refuse: [
    "Some pages of the Library stay closed, {name}, even to me.",
    "That is not something I discuss. Now, your stats?",
    "No. Let us speak of things I can help with.",
  ],
  ambient: {
    idle: [
      "Strength forty, Luck twelve... no, that will not do.",
      "Every point placed is a choice. Every choice has a price.",
      "The ledger balances. It always balances.",
    ],
    greet: ["Good day, Legend.", "Come to reconsider, Legend?", "Welcome to the Library steps."],
    call: ["Points placed in haste? They can be placed again.", "Stat Reallocation, here on the Library steps."],
  },
  topics: [
    {
      id: "who",
      ask: "Who are you?",
      keywords: ["who", "reallocator", "about you", "your name"],
      answer: [
        "The Stat Reallocator, {name}. I keep my desk on the Library steps and undo what Legends regret: every stat point you have placed, released so you can place it again.",
      ],
      next: ["teach", "fee"],
    },
    {
      id: "teach",
      ask: "What can you do for me?",
      keywords: ["reallocate", "reset", "respec", "redo", "undo", "what can you do", "service"],
      answer: [
        {
          when: { maxLevel: 1 },
          text: "Nothing yet. At each level you gain points to place by hand. Once you have placed some and wish otherwise, I release them all, for a fee.",
        },
        "I release every point you have placed, all at once, and you place them again as you like. Your level and the stats your levels gave you stay. Today that costs you {fee} Nexium.",
      ],
      next: ["fee", "affinity"],
    },
    {
      id: "fee",
      ask: "How much does it cost?",
      keywords: ["cost", "fee", "price", "how much"],
      answer: [
        "At level {level}, {fee} Nexium. The fee grows with your level: cheap early, a serious matter later. Choose before you climb too high.",
      ],
    },
    {
      id: "stats",
      ask: "What do the stats do?",
      keywords: [
        "stat",
        "stats",
        "what do stats do",
        "strength",
        "agility",
        "defense",
        "luck",
        "charisma",
        "perception",
        "stamina",
        "intelligence",
      ],
      answer: [
        "Ten stats, {name}. HP and Mana are your reserves. Strength, Intelligence or Luck drives your class's damage. Defense blunts blows, Agility makes you quick and hard to hit, Stamina eases mana costs, Charisma moves prices and Nexium your way, Perception finds traps and hidden finds. Your stats panel says it all in plain words.",
      ],
      next: ["affinity"],
    },
    {
      id: "affinity",
      ask: "What are class affinities?",
      keywords: ["affinity", "affinities", "class stats", "best stats"],
      answer: [
        {
          when: { class: "swordsman" },
          text: "Swordsmen grow Strength, Defense and Agility faster: each point there counts for more. Build your frontline there and you waste nothing.",
        },
        {
          when: { class: "mage" },
          text: "Mages grow Mana, Intelligence and Stamina faster: each point there counts for more. That is where a caster's power lives.",
        },
        "Merchants grow Luck, Charisma and Perception faster: each point there counts for more. Fortune, persuasion and a sharp eye.",
      ],
    },
    {
      id: "aetheria",
      ask: "What is Aetheria like?",
      keywords: ["aetheria", "about aetheria", "capital"],
      answer: [
        "The calmest of the nine, {name}, and the best place to learn. Every Legend begins here as a human, and every Legend comes back here to spend, to train and to think again.",
      ],
    },
    {
      id: "terra",
      ask: "What about Terra?",
      keywords: ["terra", "portal", "dungeon", "floor"],
      answer: [
        {
          when: { minCheckpoint: 10 },
          text: "You have reached floor {checkpoint}. The deeper floors are tuned for stronger Legends. If they push you back, look at how your points are placed before you blame your sword.",
        },
        "Terra's dungeon tests the build you bring. Place your points with purpose before you go through the Portal Gate.",
      ],
    },
    {
      id: "rumours",
      ask: "Heard any rumours?",
      keywords: ["rumour", "gossip", "heard anything"],
      answer: [
        [
          "A Mage came to me last week with every point in Strength. He paid, and thanked me twice.",
          "The scholars inside argue whether Luck is a stat or a mood. I keep out of it.",
          "They say a Merchant once talked the Market Trader down to almost nothing. Charisma, and a great deal of it.",
        ],
      ],
    },
    {
      id: "advice",
      ask: "Any advice for me?",
      keywords: ["advice", "tips", "what should i do", "new", "beginner"],
      answer: [
        {
          when: { class: "swordsman" },
          text: "Most of your points to Strength, the rest to HP and Defense. A Swordsman who can't stand his ground hits nothing.",
        },
        {
          when: { class: "mage" },
          text: "Intelligence first, then Mana and Stamina so you can keep casting. A little HP; enemies do reach you.",
        },
        "Luck for your crossbow and your crits, Charisma for your purse, a little HP so you live to spend it.",
      ],
      next: ["affinity", "fee"],
    },
    {
      id: "architect",
      ask: "Who was the Architect?",
      keywords: ["architect"],
      answer: ["The Gog before this age, who built Terra's dungeons, and then was gone. That is all anyone here can tell you honestly."],
    },
    { id: "hello", ask: "Hello.", keywords: ["hello"], menu: false, answer: [["Good day, {name}.", "Hello. What can I balance for you?"]] },
    { id: "thanks", ask: "Thank you.", keywords: ["thanks"], menu: false, answer: [["You're welcome.", "Choose well."]] },
    { id: "bye", ask: "Goodbye.", keywords: ["bye"], menu: false, answer: [["Goodbye, {name}.", "May your points serve you."]] },
  ],
};
