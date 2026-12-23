// Zodiac Paragon Tyrian (canon: Training Grounds: "a master of stealth and
// subterfuge who trains rogues and assassins in the art of infiltration and
// deception", in a facility "not openly advertised"; access by referral or a
// reputation threshold). Soft-spoken, amused, never says where he is or what
// the place is called; calls Legends "friend". His manner and words are
// placeholders written to fit canon. Like every Denizen, he never names the
// place or himself aloud (dialogue/forbidden.ts). How to edit: see types.ts.

import type { NpcDialogue } from "./types";

export const TYRIAN: NpcDialogue = {
  npcId: "tyrian",
  greeting: [
    {
      when: { trained: true },
      text: ["Ah, {name}. Nobody followed you? Good.", "You came in quietly this time, {name}. Better."],
    },
    [
      "You found us, {name}. Most never do. Close it behind you.",
      "Someone thinks well of you, friend, or you wouldn't be standing here. Let's see if they were right.",
    ],
  ],
  unknown: [
    "I don't know, friend. And when I don't know something, I say so. Remember that.",
    "Not my trade. Ask the Grand Library, and don't mention who sent you.",
  ],
  refuse: [
    "We don't say that aloud, friend. Not even in here.",
    "Some questions are better left unasked. That's your first lesson.",
  ],
  ambient: {
    idle: [
      "Quiet feet. Quieter mouth.",
      "The best blade is the one no one saw.",
      "Everyone watches the hand that moves. Never the one that waits.",
      "A shadow is just a place to stand.",
    ],
    greet: ["Friend.", "Quietly, now.", "You're late. Or early. Either is suspicious."],
  },
  topics: [
    {
      id: "who",
      ask: "Who are you?",
      keywords: ["who", "about you", "paragon", "name"],
      answer: [
        "A teacher, friend. Of the things other teachers in this city won't teach. The rank is Zodiac Paragon, if that comforts you. The name you'll keep to yourself.",
      ],
      next: ["teach", "rules"],
    },
    {
      id: "teach",
      ask: "What can you teach me?",
      keywords: ["teach", "teach me", "learn", "train", "stealth", "shadow"],
      answer: [
        "For you: {skills}. Vanish first: to step aside and simply not be there. Backstab, for the moment their back is turned. Death Mark, so everyone else's blows land harder on the one you chose.",
      ],
      next: ["rules", "refer"],
    },
    {
      id: "rules",
      ask: "What are the rules here?",
      keywords: ["rules", "rule", "law", "allowed", "safe"],
      answer: [
        "Three. You don't speak of this place. You don't bring anyone who can't keep the first rule. And what I teach is for monsters and wars, not for the capital's streets. The Enforcers are very good at their jobs.",
      ],
    },
    {
      id: "refer",
      ask: "Can I bring someone in?",
      keywords: ["refer", "referral", "bring", "friend", "vouch", "invite"],
      answer: [
        "A few, and only ones you'd trust with your back. Give me their name in the Refer tab and they'll find a note in their pack. If they talk, it's your name that suffers.",
      ],
    },
    {
      id: "aetheria",
      ask: "What is Aetheria like?",
      keywords: ["aetheria", "about aetheria", "capital", "planet"],
      answer: [
        "Bright, friendly and very well lit. Which is exactly why the shadows here are so deep.",
      ],
    },
    {
      id: "terra",
      ask: "What should I know about Terra?",
      keywords: ["terra", "portal", "portal gate", "dungeon"],
      answer: [
        "You've reached floor {checkpoint}. Monsters are honest, friend: they hunt what they can see. So don't be seen. The next guardian waits on floor {nextBoss}.",
      ],
    },
    {
      id: "rumours",
      ask: "Heard any rumours?",
      keywords: ["rumour", "heard anything", "news", "gossip"],
      answer: [
        [
          "I hear everything, friend. That's rather the point. A Merchant in the market sells the same map of Terra to three parties a day. Two of them are mine.",
          "Someone has been asking the Library about me. They won't find anything. They never do.",
        ],
      ],
    },
    {
      id: "advice",
      ask: "Any advice for me?",
      keywords: ["advice", "what should i do", "beginner", "start"],
      answer: [
        "Never start a fight you can be seen starting. Vanish, mark the strongest, let your friends do the shouting. And leave the way you came in.",
      ],
    },
  ],
};
