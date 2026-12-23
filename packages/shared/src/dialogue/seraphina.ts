// Elemental Sovereign Seraphina of the Archer's Lodge (canon: Training Grounds →
// Archery Training Ground: "a skilled elven archer of the Elemental Sovereign
// rank", head instructor, teaching "precision, agility, and mastery over the
// bow"; archery is "one of the basics obtained by birth or acquired in the
// future"). Quiet, exact and dry; counts breaths; calls Legends "student".
// Her manner and words are placeholders written to fit canon. How to edit: see types.ts.

import type { NpcDialogue } from "./types";

export const SERAPHINA: NpcDialogue = {
  npcId: "seraphina",
  greeting: [
    {
      when: { trained: true },
      text: ["Back again, {name}. Show me your stance before you show me anything else.", "{name}. Your draw was slow last time. Let's fix it."],
    },
    [
      "Welcome to the Archer's Lodge. Sword, staff or purse, it doesn't matter here. Everyone can learn the bow.",
      "Breathe, {name}. An archer who rushes misses. What brings you to the Lodge?",
    ],
  ],
  unknown: [
    "I don't know that, student, and I won't guess. Ask me about the bow.",
    "That's outside my range. The Grand Library may have it.",
  ],
  refuse: [
    "Some targets aren't worth the arrow. Ask me something else.",
    "No. Ask me about archery, and I'll answer.",
  ],
  ambient: {
    idle: [
      "Draw. Hold. Breathe. Loose.",
      "Feet first, then the bow. Always.",
      "A clean miss teaches more than a lucky hit.",
      "The wind is part of the shot. Listen to it.",
    ],
    greet: ["Steady, Legend.", "Welcome to the Lodge.", "Mind the lanes."],
    call: ["Lanes are open! Any Legend may learn the bow!"],
  },
  topics: [
    {
      id: "who",
      ask: "Who are you?",
      keywords: ["who", "seraphina", "about you", "elf", "sovereign"],
      answer: [
        "Seraphina. Head instructor of the Archer's Lodge, and an elf, as you've noticed. The rank is Elemental Sovereign. It means I've had a very long time to practise.",
      ],
      next: ["teach", "anyone", "aetheria"],
    },
    {
      id: "teach",
      ask: "What can you teach me?",
      keywords: ["teach", "teach me", "learn", "train", "archery"],
      answer: [
        "For you: {skills}. Aimed Shot first: precision. Then Piercing Arrow, to pass through a line of them, and Hawk Eye, to steady your eye. Arrow Volley comes last, when your hands are ready for it.",
      ],
      next: ["anyone", "stats"],
    },
    {
      id: "anyone",
      ask: "Can anyone use a bow?",
      keywords: ["anyone", "class", "swordsman bow", "mage bow", "merchant bow", "everyone"],
      answer: [
        {
          when: { class: "swordsman" },
          text: "A Swordsman with a bow is a Swordsman the enemy can't run from. Your arm is strong; teach it patience.",
        },
        {
          when: { class: "mage" },
          text: "Mana runs dry. Arrows don't. Every Mage should carry a second answer.",
        },
        {
          when: { class: "merchant" },
          text: "You already shoot a crossbow. A bow is the same lesson, slower and quieter. Your Luck will thank you.",
        },
        "Archery is one of the basics. Some are born to it, the rest acquire it. Either way, the arrow doesn't ask your class.",
      ],
    },
    {
      id: "stats",
      ask: "What makes a good archer?",
      keywords: ["stats", "agility", "perception", "luck", "good archer", "better"],
      answer: [
        "Agility, so your hands are quick and your feet are somewhere else when the blow lands. Perception, so you see the shot before it's there. Luck never hurts a critical hit. But practice beats all three.",
      ],
    },
    {
      id: "aetheria",
      ask: "What is Aetheria like?",
      keywords: ["aetheria", "about aetheria", "capital", "planet"],
      answer: [
        "Calm air, honest wind. A good place to learn, because nothing here is in a hurry to kill you. Terra is different.",
      ],
    },
    {
      id: "terra",
      ask: "What should I know about Terra?",
      keywords: ["terra", "portal", "portal gate", "dungeon"],
      answer: [
        {
          when: { maxCheckpoint: 0 },
          text: "Narrow halls, student. Short sightlines. Take Aimed Shot anyway: anything you hit before it reaches you is a fight you've half won. A guardian waits on floor 10.",
        },
        "You've reached floor {checkpoint}. Keep your distance and keep moving. The next guardian waits on floor {nextBoss}.",
      ],
    },
    {
      id: "rumours",
      ask: "Heard any rumours?",
      keywords: ["rumour", "heard anything", "news"],
      answer: [
        [
          "A Swordsman put an arrow through my target's eye on his third day. On his fourth he put one through my lantern. Progress is rarely tidy.",
          "During the last raid on the capital I counted the invaders I dropped from the Lodge roof. Then I stopped counting. It felt unsporting.",
        ],
      ],
    },
    {
      id: "advice",
      ask: "Any advice for me?",
      keywords: ["advice", "what should i do", "beginner", "start"],
      answer: [
        "Shoot first, from as far as you can, then move. Never stand where your last arrow came from. And never pick a fight in a corridor you can't see the end of.",
      ],
    },
  ],
};
