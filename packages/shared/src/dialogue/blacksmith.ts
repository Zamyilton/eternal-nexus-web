// The Blacksmith at the capital's smithy (canon names no smith; Artisans do
// blacksmithing. A generic Denizen title). Gruff, proud of honest work,
// suspicious of luck. Calls everyone "Legend". How to edit: see types.ts.

import type { NpcDialogue } from "./types";

export const BLACKSMITH: NpcDialogue = {
  npcId: "blacksmith",
  greeting: [
    {
      when: { minCheckpoint: 30 },
      text: "Floor {checkpoint}, {name}? Then your gear's seen worse than my forge. Let's have a look at it.",
    },
    ["Mind the sparks, Legend. Bring it here.", "Hammer's hot, {name}. What needs work?"],
  ],
  unknown: [
    "Couldn't tell you, Legend. Iron I know. Ask me about iron.",
    "Not a smith's question, that. Upgrades, materials, gear: those I can answer.",
    "Hmph. Ask the Library. I've a forge to watch.",
  ],
  refuse: ["Not my trade, Legend. Never was.", "I don't talk about that. Gear?", "Leave that outside my forge. What needs mending?"],
  ambient: {
    idle: ["Steady... steady... there.", "Good steel doesn't lie.", "More Rune Dust. Always more Rune Dust."],
    greet: ["Mind the anvil, Legend.", "Bring it here, Legend.", "Forge is hot. Come on."],
    call: ["Upgrades! Fixed price, no luck involved!", "Your gear can be better. Bring it to the forge!"],
  },
  topics: [
    {
      id: "who",
      ask: "Who are you?",
      keywords: ["who", "smith", "blacksmith", "about you", "your name"],
      answer: ["Just the Blacksmith, Legend. Thirty years at this anvil. I make good gear better, and I don't gamble with it."],
      next: ["teach", "materials"],
    },
    {
      id: "teach",
      ask: "What can you do for me?",
      keywords: ["upgrade", "improve", "forge", "what can you do", "service", "plus"],
      answer: [
        "I upgrade gear, from +1 up to +10. Each level adds a tenth of what the piece gives. Every level has a fixed price in Nexium and materials, and it never fails. Pay, and it's done. No dice at my forge.",
      ],
      next: ["materials", "chance"],
    },
    {
      id: "materials",
      ask: "What materials do you need?",
      keywords: ["material", "materials", "rune dust", "etherite", "starmetal", "void crystal", "shard", "ingot"],
      answer: [
        "Rune Dust for every level; the Market Trader sells it, and Terra's full of it. Etherite Shards past +3, found anywhere in Terra, and the Trader stocks them too. Starmetal Ingots past +6, from below floor 25, or from the Trader once you're level 20. Void Crystals past +8: those only come from the Elite floors and their guardians, and no one sells them.",
      ],
    },
    {
      id: "chance",
      ask: "Can an upgrade fail?",
      keywords: ["fail", "chance", "break", "risk", "lose"],
      menu: false,
      answer: ["Fail? At my forge? Never. You pay the price on the board and you get the level. I leave luck to Merchants."],
    },
    {
      id: "aetheria",
      ask: "What is Aetheria like?",
      keywords: ["aetheria", "about aetheria", "capital"],
      answer: [
        "Rich in ore and mana both, Legend. Best planet in the Nexus to keep a forge. The ore's good and the customers always come back.",
      ],
    },
    {
      id: "terra",
      ask: "What about Terra?",
      keywords: ["terra", "portal", "dungeon", "floor"],
      answer: [
        {
          when: { maxCheckpoint: 0 },
          text: "Before the Warden on floor 10, buy a proper weapon from your trainer and put a few levels on it. A +3 blade beats a lucky swing.",
        },
        "The deeper you go, the better the drops, Legend. Grades past what any shop sells come only from down there. Bring them to me and we'll make them sing.",
      ],
    },
    {
      id: "rumours",
      ask: "Heard any rumours?",
      keywords: ["rumour", "gossip", "heard anything"],
      answer: [
        [
          "A Legend tried to haggle with me yesterday. The board is the board.",
          "They say the guardians deep in Terra drop pieces that make my best work look like tin. I'd like to see one. Just once.",
          "Kaelan sends his students here first. Smart man.",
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
          text: "Your sword first, then body armour. Upgrade what you'll keep; don't waste dust on a piece you'll sell next week.",
        },
        {
          when: { class: "mage" },
          text: "A staff with a few levels hits harder than you'd think. And put armour on, Mage. You're softer than you look.",
        },
        "Crossbow first. Then a trinket: Luck and Charisma on a charm suit a Merchant fine.",
      ],
      next: ["materials"],
    },
    {
      id: "architect",
      ask: "Who was the Architect?",
      keywords: ["architect"],
      answer: ["Built the dungeons, so they say. Whoever it was, they built to last. I respect that. Nothing else to tell."],
    },
    { id: "hello", ask: "Hello.", keywords: ["hello"], menu: false, answer: [["Hmph. Hello.", "Legend."]] },
    {
      id: "thanks",
      ask: "Thank you.",
      keywords: ["thanks"],
      menu: false,
      answer: [["Good work deserves thanks. Off you go.", "Don't mention it."]],
    },
    { id: "bye", ask: "Goodbye.", keywords: ["bye"], menu: false, answer: [["Mind how you go.", "Bring it back when it needs more."]] },
  ],
};
