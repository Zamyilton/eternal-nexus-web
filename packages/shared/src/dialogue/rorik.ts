// Commander Rorik, the seasoned warrior who runs the Combat Training Ground:
// unarmed combat and battlefield tactics (canon: Notable Places → Combat
// Training Ground). In this edition he also trains Merchants in gadgets
// (docs/decisions.md). Gruff drill sergeant, clipped orders, soft spot for
// recruits who keep getting up. Calls Legends "recruit". How to edit: see types.ts.

import type { NpcDialogue } from "./types";

export const RORIK: NpcDialogue = {
  npcId: "rorik",
  greeting: [
    {
      when: { class: "merchant", trained: true },
      text: ["{name}! Still got all your fingers after those traps? Good. Speak.", "Back for more drills, recruit? Out with it."],
    },
    {
      when: { minCheckpoint: 10 },
      text: [
        "Floor {checkpoint} veteran on my ground. Stand easy, {name}. Question?",
        "Well, well. Survived a guardian, did you? Speak, recruit.",
      ],
    },
    ["Recruit! Stand straight when you talk to me. What is it?", "Fresh off the plaza, are you? Fine. Ask, and make it quick."],
  ],
  unknown: [
    "Don't know, recruit, and I don't pretend to. Ask me about fighting, tactics or Terra.",
    "That's not on my drill sheet. Try the Grand Library. Then come back and do push-ups.",
    "No idea. I deal in fists, traps and formations. Ask me about those.",
  ],
  refuse: [
    "Not your concern, recruit. And not mine either. Back in line.",
    "That's above your rank and mine. Ask me about tactics.",
    "We don't talk about that on my ground. Next question.",
  ],
  ambient: {
    idle: [
      "Line up! Shoulders square, eyes forward!",
      "Fists up. Your guard is your shield when the sword is gone.",
      "A plan survives until the first blow. Train for the second.",
      "Again! Terra will not wait for you to be ready.",
      "Sloppy. Ten more, and mean it this time.",
    ],
    greet: ["Recruit! Over here.", "Stand straight when you report.", "Fresh face. Good. I have drills for that."],
  },
  topics: [
    {
      id: "who",
      ask: "Who are you?",
      keywords: ["who", "rorik", "commander", "about you"],
      answer: [
        "Commander Rorik. I run the Combat Training Ground. Unarmed combat, battlefield tactics, and keeping Legends like you alive long enough to get good.",
      ],
      next: ["ground", "teach"],
    },
    {
      id: "ground",
      ask: "What is the Combat Training Ground?",
      keywords: ["training ground", "combat training", "ground", "unarmed"],
      answer: [
        "Hand-to-hand fighting and tactical warfare. Fists, footwork, formations. A Legend who can't fight without a weapon is one dropped weapon from dead.",
      ],
      next: ["tactics"],
    },
    {
      id: "teach",
      ask: "What can you teach me?",
      keywords: ["teach", "teach me"],
      answer: [
        {
          when: { class: "merchant", trained: true },
          text: "You've started your gadget drills. On offer for you: {skills}. Practise until the trap sets itself.",
        },
        {
          when: { class: "merchant" },
          text: "Merchants fight with gadgets on my ground: traps and the hand crossbow, and luck decides the big hits. For you: {skills}. Pick in the Train tab.",
        },
        {
          when: { class: "swordsman" },
          text: "Your sword skills come from Zodiac Paragon Kaelan at the guild. From me you get tactics, recruit. Free of charge, and loud.",
        },
        "Spells are Thalorin's business, over at the Mage Tower. From me you get tactics. Listen up.",
      ],
      next: ["snare-trap", "lucky-shot", "tactics"],
    },
    {
      id: "snare-trap",
      ask: "What is Snare Trap?",
      keywords: ["snare trap", "snare", "trap", "root"],
      menu: false,
      show: { class: "merchant" },
      answer: [
        "A spring snare. First foe to step on it is rooted to the spot. Set it where they must walk, not where you hope they'll walk. Then shoot them.",
      ],
      next: ["lucky-shot"],
    },
    {
      id: "lucky-shot",
      ask: "What is Lucky Shot?",
      keywords: ["lucky shot", "crit", "critical", "crossbow"],
      menu: false,
      show: { class: "merchant" },
      answer: [
        "A hand-crossbow bolt. The more Luck you've trained, the likelier it lands a critical hit. Luck is a stat, recruit, not a prayer. Put points in it.",
      ],
    },
    {
      id: "merchant-path",
      ask: "What paths can a Merchant follow?",
      keywords: ["class", "merchant path", "trader", "entrepreneur", "smuggler", "inventor", "tycoon", "artisan", "patron"],
      show: { class: "merchant" },
      answer: [
        "Two roads as your rank rises. Traders deal in commerce: the Merchant, the Smuggler, the Artisan. Entrepreneurs build: the Inventor, the Tycoon, the Patron. Your gadgets? That's Inventor work, Smuggler tricks. You'll fit either.",
      ],
    },
    {
      id: "tactics",
      ask: "Teach me some tactics.",
      keywords: ["tactic", "tactics", "how to fight", "strategy"],
      answer: [
        "One: never stand where the ground is marked. Two: kill the dangerous one first, not the close one. Three: protect your casters. Four: when the party's hurt, fall back and bank your rewards. Repeat it back to me.",
      ],
      next: ["party", "bank"],
    },
    {
      id: "party",
      ask: "How do parties work on Terra?",
      keywords: ["party", "co op", "group up"],
      answer: [
        "Up to five Legends to a party. Other parties can share your floor, so expect company. Boss loot goes to everyone present, and whoever lands the killing blow gets a bonus roll. Yes, someone may steal your kill. Hit faster.",
      ],
    },
    {
      id: "bank",
      ask: "What happens if I fall in the dungeon?",
      keywords: ["death", "bank", "checkpoint", "rewards"],
      answer: [
        "Fall, and every reward you haven't banked is lost. Banked means you walked out, or reached a checkpoint. Greed has killed more recruits than any guardian.",
      ],
    },
    {
      id: "advice",
      ask: "Any advice for me?",
      keywords: ["advice", "what should i do", "new", "beginner", "start"],
      answer: [
        {
          when: { class: "merchant", maxCheckpoint: 0 },
          text: "Learn Snare Trap. Buy two Health Potions. Go through the Portal Gate, lay a trap, step back, shoot. Clear floors, and leave before you're greedy.",
        },
        {
          when: { class: "merchant" },
          text: "You're on floor {checkpoint}, recruit. Traps first, crossbow second, and put points in Luck. Your edge is Nexium: Merchants earn more per floor. Survive to spend it.",
        },
        {
          when: { class: "swordsman" },
          text: "Swordsman? Don't charge blind. Watch the wind-up, step out of the marked ground, then hit. A dead hero clears no floors.",
        },
        {
          when: { class: "mage" },
          text: "Mage? Stay behind something that hits harder than you. If you're alone, keep moving. A standing mage is a target.",
        },
        "Fight smart, bank often, and keep moving.",
      ],
      next: ["terra", "tactics"],
    },
    {
      id: "terra",
      ask: "What should I know about Terra?",
      keywords: ["terra", "portal", "portal gate", "dungeon"],
      answer: [
        {
          when: { maxCheckpoint: 0 },
          text: "Portal Gate's by the market road. Terra's great dungeon goes down floor by floor; a guardian on every tenth. First one is the Warden, floor 10. Beat it, and you can start there next time.",
        },
        {
          when: { minCheckpoint: 10 },
          text: "You've got a checkpoint at floor {checkpoint}. Next guardian waits on floor {nextBoss}. The deeper you go, the meaner it gets: Common, Rare, Elite, Legendary.",
        },
        "Down floor by floor. A guardian every tenth floor.",
      ],
      next: ["warden", "tiers"],
    },
    {
      id: "warden",
      ask: "How do I beat the Warden of the First Gate?",
      keywords: ["warden", "first gate", "boss", "floor 10"],
      menu: false,
      answer: [
        {
          when: { minCheckpoint: 10 },
          text: "You already beat it. Then you know: it marks the ground before it hits. Next guardian marks it faster.",
        },
        "The Warden marks the ground before every blow. Watch for the glow, move out, punish the recovery. Bring a potion. Bring friends if you've got them.",
      ],
    },
    {
      id: "tiers",
      ask: "How hard does it get?",
      keywords: ["tier", "tiers", "difficulty", "hard", "common", "rare", "elite", "legendary"],
      menu: false,
      answer: [
        "Floors 1 to 25: Common. 26 to 50: Rare. 51 to 75: Elite. 76 and below: Legendary. Each tier hits harder and pays better. Climb one band at a time.",
      ],
    },
    {
      id: "aetheria",
      ask: "What is Aetheria like?",
      keywords: ["aetheria", "about aetheria"],
      answer: [
        "Safe. That's what Aetheria is. Nobody can attack you in the capital. Which makes it the right place to drill, and the wrong place to get comfortable.",
      ],
    },
    {
      id: "architect",
      ask: "Who was the Architect?",
      keywords: ["architect"],
      answer: [
        "Old Gog, long gone. Built Terra's dungeons, people say. I don't care who built the walls, recruit. I care that you come back out of them.",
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
            "Word is, the Undead past the First Gate don't stay down unless you finish them properly. Finish them properly.",
            "Heard a party lost a whole run's loot on floor 19 because nobody wanted to turn back. Turn back, recruit.",
          ],
        },
        [
          "Rumour says some parties wait by a guardian until another party's nearly killed it, then steal the last blow. It's allowed. It's also cowardly. Do it better than them.",
          "They say a Merchant once cleared floor 10 with nothing but traps and luck. I trained that Merchant. Probably.",
        ],
      ],
    },
    {
      id: "missions",
      ask: "Any orders for me today?",
      keywords: ["mission", "orders", "work for me", "today"],
      answer: [
        { when: { missions: "open" }, text: "Orders: {missionsLeft} tasks still open. First: {nextMission}. Move, recruit!" },
        { when: { missions: "done" }, text: "All of today's orders done? Outstanding. Rest. New orders at midnight." },
        "Your daily orders are in the Missions panel. Complete them, collect the pay.",
      ],
    },
    {
      id: "hello",
      ask: "Hello.",
      keywords: ["hello"],
      menu: false,
      answer: [["Recruit.", "At ease. What do you want?"]],
    },
    {
      id: "thanks",
      ask: "Thank you.",
      keywords: ["thanks"],
      menu: false,
      answer: [["Don't thank me. Survive.", "Hmph. You're welcome. Now move."]],
    },
    {
      id: "bye",
      ask: "Goodbye.",
      keywords: ["bye"],
      menu: false,
      answer: [["Dismissed!", "Go on. Come back in one piece."]],
    },
  ],
};
