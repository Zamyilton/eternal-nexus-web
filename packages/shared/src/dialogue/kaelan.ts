// Zodiac Paragon Kaelan, the strongest Swordsman on Aetheria, head of the
// Swordmaster's Guild (canon: Notable Places → Sword Skills Training Ground).
// Calm, disciplined, short sentences, sword proverbs. Calls Legends "student".
// How to edit: see types.ts.

import type { NpcDialogue } from "./types";

export const KAELAN: NpcDialogue = {
  npcId: "kaelan",
  greeting: [
    {
      when: { class: "swordsman", trained: true },
      text: [
        "Back again, {name}. Your Rising Slash had better be cleaner than last time.",
        "{name}. Good. Show me you've kept up your forms.",
      ],
    },
    {
      when: { class: "swordsman" },
      text: ["A Swordsman. Good. Ask what you will, then pick up your blade.", "Welcome to the guild, {name}. Speak, then train."],
    },
    ["You carry no sword, {name}, but questions are free. Ask.", "Not every Legend is born to the blade. Still, I'll answer what I can."],
  ],
  unknown: [
    "That is beyond my blade, {name}. Ask me of swords, the guild or Terra.",
    "I don't know about that. I know the sword, and little else worth telling.",
    "Hm. Not a question for a swordsman. Try the Grand Library for that one.",
  ],
  refuse: [
    "Some paths I will not walk with you, {name}. Ask me of the blade.",
    "That is not a matter for this guild. Let it rest.",
    "No. Some questions are not mine to answer. Pick up your sword instead.",
  ],
  ambient: {
    idle: [
      "Again. The blade remembers what the arm forgets.",
      "Footwork first. A sword is only as fast as the feet beneath it.",
      "Nine in ten sword skills I can teach. The tenth you find yourself.",
      "Breathe out on the cut. Never in.",
      "The guild tournament waits for no one who skips their forms.",
    ],
    greet: ["Show me your guard, Legend.", "Come to train? Stand straight.", "Eyes up, student. A blade follows the eyes."],
  },
  topics: [
    {
      id: "who",
      ask: "Who are you?",
      keywords: ["who", "kaelan", "about you", "who are you"],
      answer: ["Kaelan. Zodiac Paragon, and master of this guild. They call me the strongest Swordsman on Aetheria. I prefer 'teacher'."],
      next: ["paragon", "guild"],
    },
    {
      id: "paragon",
      ask: "What is a Zodiac Paragon?",
      keywords: ["zodiac", "paragon", "zodiac paragon"],
      menu: false,
      answer: ["The seventh of the ten Martial Arts ranks. Few reach it. Fewer stay there. Rank is earned in trials, not given."],
      next: ["ranks"],
    },
    {
      id: "guild",
      ask: "What is the Swordmaster's Guild?",
      keywords: ["guild", "swordmaster", "swordmasters guild", "central district"],
      answer: [
        "The guild stands in the Central District. Swordsmen and swordswomen come here to hone their forms, and to prove them in our tournaments.",
      ],
      next: ["tournament", "teach"],
    },
    {
      id: "tournament",
      ask: "Tell me about the tournaments.",
      keywords: ["tournament"],
      menu: false,
      answer: [
        "The guild holds tournaments so students can test their forms against each other. When the next one is called, you will hear of it. Until then, train.",
      ],
    },
    {
      id: "teach",
      ask: "What can you teach me?",
      keywords: ["teach", "teach me", "what can you teach"],
      answer: [
        {
          when: { class: "swordsman", trained: true },
          text: "For you: {skills}. You've begun already. Keep drilling what you know before you reach for more.",
        },
        {
          when: { class: "swordsman" },
          text: "I can teach nine in ten of all sword skills. For a Legend of your rank: {skills}. Choose in the Train tab, and I will drill you.",
        },
        {
          when: { class: "mage" },
          text: "My skills are for the blade, {name}. Astral Transmuter Thalorin teaches mages at the Mage Tower in the Eastern District.",
        },
        "My skills are for the blade. Commander Rorik trains Merchants in traps and the hand crossbow at the Combat Training Ground.",
      ],
      next: ["rising-slash", "guard-stance", "paths"],
    },
    {
      id: "rising-slash",
      ask: "What is Rising Slash?",
      keywords: ["rising slash", "rising", "uppercut"],
      menu: false,
      show: { class: "swordsman" },
      answer: ["An upward cut that knocks a foe off balance. Low stance, drive from the legs, finish high. Most students forget the legs."],
    },
    {
      id: "guard-stance",
      ask: "What is Guard Stance?",
      keywords: ["guard stance", "guard", "block", "defend", "defence", "defense", "parry"],
      menu: false,
      show: { class: "swordsman" },
      answer: [
        "You brace behind the blade and take less damage for a few heartbeats. A wall that still has teeth. Use it when the blow is already coming.",
      ],
    },
    {
      id: "paths",
      ask: "What paths can a Swordsman follow?",
      keywords: ["class", "knight", "duelist", "sword class", "swordsman path", "become"],
      answer: [
        "Two roads, as your rank rises. The Knight holds the line in heavy armour. The Duelist wins with speed and precision. Neither is the lesser.",
      ],
      next: ["knight", "duelist"],
    },
    {
      id: "knight",
      ask: "Tell me about Knights.",
      keywords: ["knight", "paladin", "berserker", "guardian path", "heavy armour", "tank"],
      menu: false,
      answer: [
        "Knights fight at the front and shield their allies. Paladins mix the blade with divine power. Berserkers trade defence for fury. Guardians block, taunt and protect.",
      ],
      next: ["duelist"],
    },
    {
      id: "duelist",
      ask: "Tell me about Duelists.",
      keywords: ["duelist", "swashbuckler", "assassin", "true duelist", "speed", "precision"],
      menu: false,
      answer: [
        "Duelists outmanoeuvre. Swashbucklers win with acrobatics and quick strikes. Assassins strike from the shadows. True Duelists master one weapon, and parry and counter like no one else.",
      ],
      next: ["knight"],
    },
    {
      id: "ranks",
      ask: "How do I rise in rank?",
      keywords: ["rank", "rise", "climb", "next rank", "martial arts"],
      answer: [
        "You are {rank}. To rise: enough experience, a rank trial passed, and a Nexium fee paid. Ten ranks, from Novice Channeler to Celestial Nexus King. Level and rank are not the same thing. Remember that.",
      ],
      next: ["paragon"],
    },
    {
      id: "advice",
      ask: "Any advice for me?",
      keywords: ["advice", "advice for me", "what should i do", "new", "beginner", "start", "starting"],
      answer: [
        {
          when: { class: "swordsman", maxCheckpoint: 0 },
          text: "Learn Rising Slash, then go through the Portal Gate. Watch the ground: when a foe's attack is marked, step out of it, then cut. Floor 10 is your first true test.",
        },
        {
          when: { class: "swordsman", minCheckpoint: 10 },
          text: "You've beaten guardians, {name}. Now beat your habits. Strike, step back, strike again. Greed with a sword gets Legends killed. The next guardian waits on floor {nextBoss}.",
        },
        {
          when: { class: "swordsman" },
          text: "Close the distance, strike, and never stand where the enemy's blow will land. Guard Stance when you can't step away.",
        },
        {
          when: { class: "mage" },
          text: "A mage who lets the sword reach them has already lost. Keep your distance, {name}. Make them walk through your spells to reach you.",
        },
        "A Merchant fights with their head. Lay your traps where foes will walk, then let luck do the rest. And never fight where you can't retreat.",
      ],
      next: ["terra", "warden"],
    },
    {
      id: "terra",
      ask: "What should I know about Terra?",
      keywords: ["terra", "portal", "portal gate", "dungeon"],
      answer: [
        {
          when: { maxCheckpoint: 0 },
          text: "Terra lies beyond the Portal Gate. Monsters, dungeons, scarce mana. The great dungeon goes down floor by floor, with a guardian every tenth. Your first is on floor 10.",
        },
        {
          when: { minCheckpoint: 10 },
          text: "You've reached floor {checkpoint}, {name}. Each tenth floor has its guardian; beating one marks a checkpoint you can return to. The next waits on floor {nextBoss}.",
        },
        "Through the Portal Gate. Down, floor by floor. A guardian every tenth floor, and a checkpoint once it falls.",
      ],
      next: ["warden", "bank"],
    },
    {
      id: "warden",
      ask: "Tell me about the Warden of the First Gate.",
      keywords: ["warden", "first gate", "boss", "floor 10", "floor ten"],
      menu: false,
      answer: [
        {
          when: { minCheckpoint: 10 },
          text: "You've already beaten the Warden. Good. Don't let it make you proud. The next guardian won't fight the same way.",
        },
        "The Warden of the First Gate guards floor 10. It telegraphs every blow; the ground warns you. Read the warning, step out, strike when it recovers. Patience beats it, not courage.",
      ],
      next: ["bank"],
    },
    {
      id: "bank",
      ask: "What happens if I fall in the dungeon?",
      keywords: ["death", "bank", "checkpoint", "lose rewards", "rewards"],
      menu: false,
      answer: [
        "Fall in battle and whatever you haven't banked is gone. Your rewards are safe only when you leave, or reach a checkpoint. Knowing when to turn back is also swordsmanship.",
      ],
    },
    {
      id: "aetheria",
      ask: "What is Aetheria like?",
      keywords: ["aetheria", "about aetheria"],
      answer: [
        "Aetheria is where every Legend arrives, as a human. A neutral world: trade, festivals, training. Its mana flows gently, like the world you came from. A good place to learn. A poor place to stay forever.",
      ],
      next: ["places"],
    },
    {
      id: "places",
      ask: "Who else teaches in the capital?",
      keywords: [
        "teachers",
        "other teachers",
        "where",
        "places",
        "seraphina",
        "archery",
        "church",
        "library",
        "mage tower",
        "thalorin",
        "rorik",
      ],
      answer: [
        "Thalorin teaches mages at the Mage Tower, east. Rorik drills fighters and Merchants at the Combat Training Ground. Seraphina leads the Archer's Lodge to the south. High Priestess Lyanna heals at the Church. The Grand Library lies north.",
      ],
    },
    {
      id: "architect",
      ask: "Who was the Architect?",
      keywords: ["architect"],
      answer: [
        "The Gog of an age long past. They say the Architect built Terra's dungeons, then vanished. Scholars in the Grand Library argue about the rest. I only know what a blade can test.",
      ],
    },
    {
      id: "rumours",
      ask: "Heard any rumours?",
      keywords: ["rumour", "heard anything", "rumours"],
      answer: [
        {
          when: { minCheckpoint: 10 },
          text: [
            "Students who went past floor 10 speak of a crypt full of Undead. Bones don't flinch, {name}. Neither should you.",
            "They say a weapon of which only one exists in all the galaxy waits in the most punishing dungeons. Whoever claims it is bound to it forever. And hunted forever.",
          ],
        },
        [
          "They say there are weapons of which only one exists in the whole galaxy, waiting in the most punishing dungeons behind the hardest guardians. Never sold. Never traded. Earned.",
          "A student swore the Warden's eyes followed him back through the Portal Gate. He trains twice as hard now. That's the only part of the story I care about.",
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
          text: "You have {missionsLeft} tasks still open today. Start with this: {nextMission}. The Missions panel keeps the count.",
        },
        { when: { missions: "done" }, text: "All of today's tasks done? Then rest your arm. New ones come at midnight." },
        "Your daily tasks are in the Missions panel. Finish them, and the bank pays you. Discipline, {name}. Every day.",
      ],
    },
    {
      id: "hello",
      ask: "Hello.",
      keywords: ["hello"],
      menu: false,
      answer: [["Greetings, {name}.", "Hm. Hello. Your guard is low."]],
    },
    {
      id: "thanks",
      ask: "Thank you.",
      keywords: ["thanks"],
      menu: false,
      answer: [["Thank me by training.", "Go. Use it well."]],
    },
    {
      id: "bye",
      ask: "Goodbye.",
      keywords: ["bye"],
      menu: false,
      answer: [["Go well, {name}. Keep your guard up.", "Until the next lesson."]],
    },
  ],
};
