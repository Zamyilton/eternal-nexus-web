// Astral Transmuter Thalorin, the venerable Alchemist who oversees the Mage
// Tower (canon: Notable Places → Magic Training Ground). Patient, curious, a
// little absent-minded; talks in images of water, light and circles; says
// "hmm" and "ah". Calls Legends "young mind". How to edit: see types.ts.

import type { NpcDialogue } from "./types";

export const THALORIN: NpcDialogue = {
  npcId: "thalorin",
  greeting: [
    {
      when: { class: "mage", trained: true },
      text: [
        "Ah, {name}. Your circles are steadier. I noticed. Ask away.",
        "Back already? Good. A curious mind is a mana well that never runs dry.",
      ],
    },
    {
      when: { class: "mage" },
      text: [
        "Ah, a new mage. Mind the circles on the floor; some of them are still warm. What would you know?",
        "Welcome to the Tower, young mind. Questions first, then practice.",
      ],
    },
    ["Hmm? A {class} in the Mage Tower. How refreshing. Ask, ask.", "Welcome, {name}. Not a mage, but every mind is welcome here."],
  ],
  unknown: [
    "Hmm. That isn't written in any tome I've read, young mind. Ask me of mana, spells or the Tower.",
    "Ah, I'm afraid I don't know. The Grand Library may, if you have the patience to look.",
    "Curious question. I have no answer for it, and I'd rather say so than guess.",
  ],
  refuse: [
    "Some knowledge is locked away for good reason, and I'll not be the one to break it. Ask me of spellcraft.",
    "That is not a circle I will draw for you, {name}. Let us speak of mana instead.",
    "Hmm. No. Some questions are better left to the scholars, and the scholars better left to argue.",
  ],
  ambient: {
    idle: [
      "Mana flows like water. Shape the vessel, not the stream.",
      "Fire, frost, storm, stone. Each answers a different patience.",
      "Hmm. The third ring of this circle is drifting again.",
      "Every spell is a sentence. Most students mumble.",
      "Steady now. A rushed circle is a broken circle.",
    ],
    greet: ["Ah, a visitor. Mind the circles.", "Welcome, young mind.", "Hmm? Oh, hello. Careful, that rune is still warm."],
  },
  topics: [
    {
      id: "who",
      ask: "Who are you?",
      keywords: ["who", "thalorin", "about you", "alchemist", "transmuter"],
      answer: [
        "Thalorin. An Alchemist of the Astral Transmuter rank, and keeper of the Mage Tower's students. I teach the arcane arts, from the first spark to the full storm.",
      ],
      next: ["alchemy-ranks", "tower"],
    },
    {
      id: "tower",
      ask: "What is the Mage Tower?",
      keywords: ["mage tower", "tower", "eastern district"],
      answer: [
        "The Tower stands in the Eastern District. We teach the basics of spellcasting and the intricacies of elemental manipulation. And we keep a vast library of spellbooks and ancient tomes. Do return them on time.",
      ],
      next: ["teach", "library"],
    },
    {
      id: "library",
      ask: "What's in the Tower's library?",
      keywords: ["library", "spellbook", "tome"],
      menu: false,
      answer: [
        "Spellbooks, mostly, and old tomes on mana and the elements. For history and the galaxy's long arguments, the Grand Library in the Northern District holds far more.",
      ],
    },
    {
      id: "teach",
      ask: "What can you teach me?",
      keywords: ["teach", "teach me"],
      answer: [
        {
          when: { class: "mage", trained: true },
          text: "For you: {skills}. You've started well. A spell practised a hundred times is worth ten learned once.",
        },
        {
          when: { class: "mage" },
          text: "For a mage of your standing: {skills}. Choose in the Train tab, and we'll begin with the circle.",
        },
        {
          when: { class: "swordsman" },
          text: "My lessons need a mage's mana circuit, {name}. Zodiac Paragon Kaelan teaches the blade at the Swordmaster's Guild.",
        },
        "My lessons are for mages, I'm afraid. Commander Rorik teaches Merchants their traps and the hand crossbow.",
      ],
      next: ["affinity", "mastery", "arcane-ward"],
    },
    {
      id: "affinity",
      ask: "What is an elemental affinity?",
      keywords: ["affinity", "my element", "choose element", "which element"],
      answer: [
        "Every mage's mana leans toward one element: fire, ice, lightning or earth. That is your affinity. Fire burns over time, ice slows and freezes, lightning leaps and stuns, earth holds the ground and walls it off. Choose the temper that suits yours.",
      ],
      next: ["mastery", "elements"],
    },
    {
      id: "mastery",
      ask: "How do I master an element?",
      keywords: ["mastery", "master", "adept", "expert", "novice", "second element", "another element"],
      answer: [
        "Only by using it where it matters, young mind. Each spell of your element that strikes a foe in Terra deepens your mastery: Novice, Adept, Expert, Master. Casting at the air teaches nothing. As you rise I can teach you more of its spells, and once you truly master an element, your circuit opens to a second.",
      ],
      next: ["elements"],
    },
    {
      id: "mana-bolt",
      ask: "What happened to Mana Bolt?",
      keywords: ["mana bolt", "bolt"],
      menu: false,
      show: { class: "mage" },
      answer: [
        "Raw mana, unshaped. A fine first word, but a mage who has chosen an element speaks that element's tongue instead. When you choose, your Mana Bolt becomes your element's first spell, and I return what you paid for it.",
      ],
    },
    {
      id: "arcane-ward",
      ask: "What is Arcane Ward?",
      keywords: ["arcane ward", "ward", "shield", "barrier", "protect"],
      menu: false,
      show: { class: "mage" },
      answer: [
        "A shimmering ward that drinks the next blow meant for you. Cast it before you need it, not after. Ah, the number of students who learn that the hard way.",
      ],
    },
    {
      id: "schools",
      ask: "What paths can a Mage follow?",
      keywords: ["class", "elementalist", "enchanter", "mage path", "become", "element", "elemental"],
      answer: [
        "Two great paths, as your rank allows. Elementalists command fire, ice, lightning and earth. Enchanters weave buffs, curses and clever utility. Both begin with the same patience.",
      ],
      next: ["elements", "enchanter"],
    },
    {
      id: "elements",
      ask: "Tell me about the elements.",
      keywords: ["fire", "ice", "lightning", "earth", "elements", "pyromancer", "cryomancer", "electromancer", "geomancer"],
      menu: false,
      answer: [
        "Pyromancers: Fireball, Flame Wave, Inferno. Cryomancers: Frost Bolt, Frost Nova, Blizzard. Electromancers: Lightning Bolt, Chain Lightning, Thunderstorm. Geomancers: Earthquake, Stone Spikes, Terraform. Each element rewards a different temper.",
      ],
      next: ["enchanter"],
    },
    {
      id: "enchanter",
      ask: "Tell me about Enchanters.",
      keywords: ["enchanter", "buffer", "debuffer", "curse", "hex", "buff", "utility", "invisibility"],
      menu: false,
      answer: [
        "Buffers lend strength, defence and haste to allies. Debuffers lay curses and hexes on foes. Utility Enchanters bend the battlefield itself: teleportation, invisibility, crowd control.",
      ],
      next: ["elements"],
    },
    {
      id: "mana",
      ask: "How does mana work?",
      keywords: ["mana", "how does mana work", "out of mana"],
      answer: [
        "Mana flows through you like water through a channel. Every spell spends some. When the channel runs dry, rest, or drink a Mana Potion. And on Terra, mana is scarce; the monsters there feed on it. Spend wisely.",
      ],
      next: ["circles"],
    },
    {
      id: "circles",
      ask: "Why do spells make circles?",
      keywords: ["circle", "magic circle", "how to cast"],
      menu: false,
      answer: [
        "A circle is the shape mana takes when it obeys. Rings within rings, runes turning in their bands. A careless circle spills mana; a steady one sings. Watch mine as I practise.",
      ],
    },
    {
      id: "alchemy-ranks",
      ask: "What are the Alchemy ranks?",
      keywords: ["alchemy", "alchemy ranks", "potion making", "crafting", "enchanting"],
      menu: false,
      answer: [
        "Essence Crafter, Arcane Infuser, Runic Binder, Sigil Adept, Mystic Forgemaster, Elementalist Alchemist, Etheric Sage, Astral Transmuter, Void Enchanter. Alchemists craft spells, potions, enchantments and arcane devices. A Legend may climb these and the Martial Arts ranks both.",
      ],
      next: ["ranks"],
    },
    {
      id: "ranks",
      ask: "How do I rise in rank?",
      keywords: ["rank", "rise", "martial arts", "next rank"],
      answer: [
        "You stand at {rank}, young mind. Experience, a rank trial passed, a Nexium fee paid; then the next rank. Your level grows with every battle, but rank grows only with proof.",
      ],
      next: ["alchemy-ranks"],
    },
    {
      id: "advice",
      ask: "Any advice for me?",
      keywords: ["advice", "what should i do", "new", "beginner", "start"],
      answer: [
        {
          when: { class: "mage", maxCheckpoint: 0 },
          text: "Learn your element's first spell, keep your distance, and carry a Mana Potion through the Portal Gate. When the ground glows under a foe's attack, step aside. Then speak your spell.",
        },
        {
          when: { class: "mage", minCheckpoint: 10 },
          text: "Floor {checkpoint} already! Then your circles are steady. Now learn to cast while moving; the guardian on floor {nextBoss} won't wait for you to finish a sentence.",
        },
        {
          when: { class: "mage" },
          text: "Distance is a mage's armour. Make the enemy walk through your spells to reach you, and keep a Mana Potion close.",
        },
        {
          when: { class: "swordsman" },
          text: "Hmm, for a swordsman? Respect enemy casters. Close in fast; a mage interrupted is a mage defeated.",
        },
        "For a Merchant? Your traps are little circles of their own, in a way. Place them where a foe must step, and let your luck shine.",
      ],
      next: ["terra", "mana"],
    },
    {
      id: "terra",
      ask: "What should I know about Terra?",
      keywords: ["terra", "portal", "portal gate", "dungeon"],
      answer: [
        {
          when: { maxCheckpoint: 0 },
          text: "Terra lies beyond the Portal Gate, and its mana is scarce. The monsters there survive on the mana of others. Yours, for instance. A guardian waits on every tenth floor, the first on floor 10.",
        },
        {
          when: { minCheckpoint: 10 },
          text: "You've seen floor {checkpoint}. Below each guardian the mana grows stranger. Respect it. The next guardian waits on floor {nextBoss}.",
        },
        "Through the Portal Gate. Scarce mana, hungry monsters, a guardian every tenth floor.",
      ],
      next: ["monsters"],
    },
    {
      id: "monsters",
      ask: "What monsters live there?",
      keywords: ["monster", "spirit", "construct", "elemental", "undead"],
      menu: false,
      answer: [
        {
          when: { minCheckpoint: 10 },
          text: "Spirits and Constructs near the First Gate. Below it, the Undead. Spirits slip through blades but not through mana; Constructs were made, not born, and break at their joints.",
        },
        "Near the First Gate: Spirits and Constructs. Spirits fear raw mana; Constructs were made, not born. Find where they were joined, and strike there.",
      ],
    },
    {
      id: "aetheria",
      ask: "What is Aetheria like?",
      keywords: ["aetheria", "about aetheria"],
      answer: [
        "Ah, Aetheria. Neutral ground, rich in minerals and in mana that flows gently, much like Earth's. That is why every Legend arrives here: to learn how mana feels before it learns how they feel.",
      ],
    },
    {
      id: "architect",
      ask: "Who was the Architect?",
      keywords: ["architect"],
      answer: [
        "The Gog of an age long past. Most agree the Architect built Terra's dungeons and shaped how mana settles across the core worlds. What became of them? The Grand Library has argued for generations. I will not add my guess to the noise.",
      ],
    },
    {
      id: "races",
      ask: "Can a Legend become something other than human?",
      keywords: ["race", "change race", "become an elf"],
      answer: [
        "Ah, transformation. Late in a Legend's journey: a level and rank to reach, a quest in that race's homeland, and a fee to the Transformation Sage. Demon, Celestial, Elf, Fairy or Giant. It is permanent, and some of your skills may not survive it. Think long.",
      ],
    },
    {
      id: "rumours",
      ask: "Heard any rumours?",
      keywords: ["rumour", "heard anything"],
      answer: [
        {
          when: { minCheckpoint: 10 },
          text: [
            "Students back from the lower floors say the mana down there tastes of old stone and older magic. Hmm. Write down everything you notice, {name}.",
            "A student swears she saw runes on Terra's walls that no tome in this Tower can read. I believe her. I also believe she should read more tomes.",
          ],
        },
        [
          "They say a page of the Tower's oldest spellbook turns by itself at midnight. It's the draught from the east window. Probably.",
          "Hmm, the rumour this week is that a Pyromancer singed Commander Rorik's eyebrows. I said nothing. I say nothing still.",
        ],
      ],
    },
    {
      id: "missions",
      ask: "Is there any work for me today?",
      keywords: ["mission", "work for me", "today"],
      answer: [
        {
          when: { missions: "open" },
          text: "Your Missions panel says {missionsLeft} tasks remain. Begin with: {nextMission}. Small steps, steady circles.",
        },
        { when: { missions: "done" }, text: "All done for today? Splendid. Rest the mind; new tasks arrive at midnight." },
        "Your daily tasks wait in the Missions panel. The bank pays for each one finished.",
      ],
    },
    {
      id: "hello",
      ask: "Hello.",
      keywords: ["hello"],
      menu: false,
      answer: [["Ah, hello, hello.", "Hmm? Oh! Greetings, {name}."]],
    },
    {
      id: "thanks",
      ask: "Thank you.",
      keywords: ["thanks"],
      menu: false,
      answer: [["You're most welcome, young mind.", "Ah, gratitude. Rarer than a quiet library."]],
    },
    {
      id: "bye",
      ask: "Goodbye.",
      keywords: ["bye"],
      menu: false,
      answer: [["Go gently, {name}. Mind the circles on your way out.", "Farewell. Do come back with questions."]],
    },
  ],
};
