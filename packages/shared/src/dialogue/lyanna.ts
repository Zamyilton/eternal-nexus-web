// High Priestess Lyanna of the Church (canon: Notable Places → The Church: "a
// place of healing and divine study, open to all Legends"; "a divine healer who
// teaches the art of healing magic and medical techniques"). Warm, calm and
// direct; speaks of breath, light and care; calls Legends "child of the Nexus".
// Her manner and words are placeholders written to fit canon. How to edit: see types.ts.

import type { NpcDialogue } from "./types";

export const LYANNA: NpcDialogue = {
  npcId: "lyanna",
  greeting: [
    {
      when: { trained: true },
      text: ["Welcome back, {name}. You've kept your light burning, I see.", "Peace, {name}. Come and sit a while."],
    },
    [
      "Welcome to the Church, child of the Nexus. Every Legend may learn to heal here, whatever their path.",
      "Peace be with you, {name}. Are you hurt, or here to learn?",
    ],
  ],
  unknown: [
    "That is beyond what I know, child. Ask me of healing, of light, or of this house.",
    "I can't answer that truthfully, and I won't guess. The Grand Library may hold it.",
  ],
  refuse: [
    "Some things are not mine to speak of. Let us talk of healing instead.",
    "No, child. Ask me something I can help you with.",
  ],
  ambient: {
    idle: [
      "Breathe in, and let the light settle.",
      "A healer's first patient is herself.",
      "Every wound is a lesson. Some lessons are long.",
      "Light is the gentlest magic. It asks only to be shared.",
    ],
    greet: ["Peace, Legend.", "Welcome to the Church.", "Rest a moment, child."],
  },
  topics: [
    {
      id: "who",
      ask: "Who are you?",
      keywords: ["who", "lyanna", "priestess", "about you"],
      answer: [
        "Lyanna, High Priestess of this Church. I teach the art of healing magic and the care of wounds, to any Legend who asks. Swordsman, Mage or Merchant, a wound is a wound.",
      ],
      next: ["teach", "church", "aetheria"],
    },
    {
      id: "church",
      ask: "What is this place?",
      keywords: ["church", "temple", "this place", "divine"],
      answer: ["A place of healing and divine study, open to all Legends seeking restoration and spiritual growth. No one is turned away."],
      next: ["teach"],
    },
    {
      id: "teach",
      ask: "What can you teach me?",
      keywords: ["teach", "teach me", "heal", "healing"],
      answer: [
        "For you: {skills}. First, Mend, to close your own wounds. Then Restoring Touch, to tend an ally. Then Sanctuary, a small circle of healing for all near you. And Light Orb, for the dark places.",
      ],
      next: ["healers", "light"],
    },
    {
      id: "healers",
      ask: "Can anyone be a healer?",
      keywords: ["healer", "anyone", "swordsman heal", "merchant heal", "class"],
      answer: [
        {
          when: { class: "mage" },
          text: "Your mana runs deep, so your healing will run deep too. A mage who keeps the party standing is worth two who only burn.",
        },
        "Anyone may heal, child. But healing takes mana, and a blade-hand's well runs shallower than a mage's. You'll mend slower and less often. That is no shame: a little care at the right moment saves lives.",
      ],
    },
    {
      id: "light",
      ask: "What is Light Orb?",
      keywords: ["light", "orb", "dark", "night", "fog", "lantern"],
      answer: [
        "A small orb of light that follows you and pushes back the dark: nights in the capital, the fog, the deep of Terra. It does no harm to anything. Others will see it too, and that, I think, is half its worth.",
      ],
    },
    {
      id: "aetheria",
      ask: "What is Aetheria like?",
      keywords: ["aetheria", "about aetheria", "capital", "planet"],
      answer: [
        "Neutral ground, and gentle. Its mana flows softly, like Earth's, so every Legend begins here. It is a good place to learn that you can be hurt, and that you can heal.",
      ],
    },
    {
      id: "terra",
      ask: "What should I know about Terra?",
      keywords: ["terra", "portal", "portal gate", "dungeon"],
      answer: [
        {
          when: { maxCheckpoint: 0 },
          text: "Terra is beyond the Portal Gate, and it is dark, child. Take Light Orb with you, and Mend. A guardian waits on floor 10. Come back to me before you face it.",
        },
        "You've walked to floor {checkpoint}. The deeper you go, the less light there is and the more you'll need to heal. The next guardian waits on floor {nextBoss}.",
      ],
    },
    {
      id: "rumours",
      ask: "Heard any rumours?",
      keywords: ["rumour", "heard anything", "news"],
      answer: [
        [
          "Legends come to me bruised and talkative. The latest swear a Merchant out-healed their Mage on floor 12. I asked to meet this Merchant. He had simply brought forty potions.",
          "A Swordsman came in last week with Terra's dust still on him, asking me to teach him to heal faster than he gets hit. I taught him Mend, and to step out of the way.",
        ],
      ],
    },
    {
      id: "advice",
      ask: "Any advice for me?",
      keywords: ["advice", "what should i do", "beginner", "start"],
      answer: [
        "Heal before you must, not after. A Legend at half their strength can still be saved; one at the edge often cannot. And carry potions. Faith is good; potions are better.",
      ],
    },
  ],
};
