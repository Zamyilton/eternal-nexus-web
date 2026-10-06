// The Market Trader, a cheerful stallholder in the capital's market (canon:
// Currency & Finance → Marketplaces; canon names no market NPC, so the name is
// a generic Denizen title). Warm, chatty, salesy without pressure. Calls
// Legends "friend". How to edit: see types.ts.

import type { NpcDialogue } from "./types";

export const MARKET_TRADER: NpcDialogue = {
  npcId: "market-trader",
  greeting: [
    {
      when: { class: "merchant" },
      text: [
        "A fellow Merchant! Your silver tongue gets you my best prices, friend. What'll it be?",
        "Ah, {name}! One trader to another: ask me anything.",
      ],
    },
    {
      when: { minCheckpoint: 10 },
      text: [
        "{name}, back from Terra in one piece! That calls for a fresh potion. Ask away, friend.",
        "Floor {checkpoint}, I hear! Customers like you keep this stall standing. What do you need?",
      ],
    },
    [
      "Welcome, welcome! No charge for looking, and none for asking. What'll it be, friend?",
      "Step closer, friend! Potions, gear and gossip, all fresh.",
    ],
  ],
  unknown: [
    "Ha! That's not on my shelves, friend. Potions? Boots? Gossip about the market?",
    "Can't say I know, friend. I know prices, potions and who's buying. Ask me about those!",
    "You've stumped me! Try the Grand Library, and buy a potion on your way.",
  ],
  refuse: [
    "Ha! I sell potions, not secrets, friend.",
    "Oh, that's not the kind of thing a stallholder talks about. Now, boots?",
    "Some gossip I don't carry, friend. Bad for business. Anything else?",
  ],
  ambient: {
    idle: [
      "Potions stacked, boots polished, charms all in a row.",
      "Hmm, the red ones sell faster on Terra days.",
      "One more crate and the stall is perfect.",
      "Prices are fair, and fairer still for a silver tongue.",
    ],
    greet: ["Welcome, friend! Have a look!", "A Legend with an eye for quality! Step closer.", "Morning, friend! Everything's fresh."],
    call: [
      "Potions! Fresh potions for the Portal Gate!",
      "Heading to Terra? Don't go without a Health Potion!",
      "Boots, caps and charms! Gear for your first floors!",
      "Fair prices here, friend! Merchants pay even less!",
    ],
  },
  topics: [
    {
      id: "who",
      ask: "Who are you?",
      keywords: ["who", "trader", "about you", "your name"],
      answer: [
        "Just the Market Trader, friend. Nobody's ever written my name in a book, and I like it that way. I keep Legends stocked for Terra, and I keep my prices honest.",
      ],
      next: ["wares", "market"],
    },
    {
      id: "wares",
      ask: "What do you sell?",
      keywords: ["buy", "what do you sell", "wares"],
      answer: [
        "Today on the stall: {wares}. Potions on the first shelf, gear on the second. Charisma discounts are worked out at the counter.",
      ],
      next: ["potions", "gear", "discount"],
    },
    {
      id: "potions",
      ask: "What do potions do?",
      keywords: ["potion", "heal", "mana potion", "health potion"],
      menu: false,
      answer: [
        "Health Potions mend your HP, Mana Potions refill your mana. One drink each, and they never make you stronger, only less dead. Carry a few through the Portal Gate.",
      ],
      next: ["gear"],
    },
    {
      id: "gear",
      ask: "Is your gear any good?",
      keywords: ["gear", "good", "quality", "better gear"],
      menu: false,
      answer: [
        "Honest gear for every stage, friend: the shelves open up as your level grows, Common and Rare alike. Gear adds to your stats while you wear it. The truly fine pieces, Elite and Legendary, and the oldest grades? Those drop deep in Terra and from its guardians. Nobody sells those. Not even me.",
      ],
    },
    {
      id: "discount",
      ask: "Can I get a discount?",
      keywords: ["price", "discount", "cheaper", "charisma"],
      answer: [
        {
          when: { class: "merchant" },
          text: "You're a Merchant, friend! Charisma's your trade. Every point knocks a little more off my prices, and I pay a little more for what you sell me.",
        },
        "Charisma, friend! A silver tongue gets a little off every price and a little more for what you sell. Merchants grow it fastest, the lucky things.",
      ],
    },
    {
      id: "nexium",
      ask: "How do I earn more Nexium?",
      keywords: ["nexium", "earn", "how to get nexium", "money"],
      answer: [
        {
          when: { class: "merchant" },
          text: "Terra, friend! Monsters, chests, floor clears, guardians. And you're a Merchant: with Charisma you pocket more of every coin you find down there. Just bank it before something eats you. Oh, and I buy unwanted gear.",
        },
        "Terra! Monsters drop it, chests hold it, floors and guardians pay it out, and the daily tasks pay into your bank too. Bank it before you fall, or it's gone. And bring me the gear you don't want; I pay fair.",
      ],
      next: ["sell", "send", "missions"],
    },
    {
      id: "sell",
      ask: "Will you buy my old gear?",
      keywords: ["sell", "old gear", "unwanted", "junk", "loot"],
      answer: [
        "Gladly, friend! Open the Sell tab and pick what you're done with. I pay a quarter of what a piece is worth, more for a silver tongue. Bound pieces I can't touch, and take it off before you sell it.",
      ],
    },
    {
      id: "send",
      ask: "Can I send Nexium to a friend?",
      keywords: ["send", "transfer", "give nexium", "gift"],
      menu: false,
      answer: [
        "To a friend or party member, yes, from your Bag. A little tax is burned on every transfer and there are daily limits. Keeps the shady dealers out of my market, and good riddance.",
      ],
    },
    {
      id: "market",
      ask: "Tell me about the market.",
      keywords: ["market", "marketplace", "trade", "stall"],
      answer: [
        "Every capital has its market, friend: Legends and Denizens buying, selling and trading. Nexium spends the same on every planet. Makes my sums easy.",
      ],
    },
    {
      id: "aetheria",
      ask: "What is Aetheria like?",
      keywords: ["aetheria", "about aetheria"],
      answer: [
        "Busiest planet in the Nexus for trade, friend! Every new Legend comes through here, so every new Legend needs potions. You see why I set up shop.",
      ],
      next: ["places"],
    },
    {
      id: "places",
      ask: "Where should I go in the capital?",
      keywords: ["where", "places", "go", "visit", "seraphina", "church", "library", "guild", "tower"],
      answer: [
        "Swordsmen to Kaelan's guild in the centre, mages to Thalorin's Tower in the east, fighters and Merchants to Commander Rorik's ground. The Blacksmith's forge stands by the Transformation Sage's tower, the Stat Reallocator sits at the Grand Library up north, and the Portal Gate's along the market road.",
      ],
    },
    {
      id: "terra",
      ask: "What should I bring to Terra?",
      keywords: ["terra", "portal", "bring", "pack", "prepare", "dungeon"],
      answer: [
        {
          when: { maxCheckpoint: 0 },
          text: "Two Health Potions at least, friend, a Mana Potion if you cast, and boots if you can spare the Nexium. The Warden on floor 10 is no friend of mine.",
        },
        {
          when: { minCheckpoint: 10 },
          text: "Floor {checkpoint} and onward? Stock up, friend. Potions don't do you any good left on my stall. Next big one's on floor {nextBoss}, I hear.",
        },
        "Potions, friend. Always potions.",
      ],
    },
    {
      id: "advice",
      ask: "Any advice for me?",
      keywords: ["advice", "what should i do", "new", "beginner", "start"],
      answer: [
        {
          when: { class: "merchant" },
          text: "Put points in Charisma and Luck, friend. Charisma for my prices, Luck for your crossbow. And bank often; a Merchant's whole edge is what they carry home.",
        },
        {
          when: { class: "swordsman" },
          text: "A swordsman who skips armour pays me twice: once for potions, once for more potions. Buy the jerkin, friend.",
        },
        "Mages run dry, friend. Carry Mana Potions. Can't cast with an empty well!",
      ],
      next: ["wares", "nexium"],
    },
    {
      id: "architect",
      ask: "Who was the Architect?",
      keywords: ["architect"],
      answer: [
        "The old Gog who built Terra's dungeons, so the story goes, then vanished. Ask the scholars at the Grand Library, friend. I just sell potions to the Legends who go down there.",
      ],
    },
    {
      id: "rumours",
      ask: "Heard any rumours?",
      keywords: ["rumour", "gossip", "heard anything"],
      answer: [
        {
          when: { minCheckpoint: 10 },
          text: [
            "Word at the stall is that Undead are lurking past floor 10. Health Potions are flying off the shelf. Coincidence? Ha!",
            "A party came back from Terra yesterday with empty pockets. Fell on floor 18 with a full run unbanked. Bank it, friend!",
          ],
        },
        [
          "They say Commander Rorik once trained a Merchant who beat the Warden with traps alone. He tells it differently every time.",
          "Gossip says Thalorin's students set a curtain alight last week. The Tower bought three Mana Potions and a bucket. I sold the potions.",
          "Rumour is there are weapons out there of which only one exists in the whole galaxy. Can't be bought, can't be sold. Bad for business, if you ask me.",
        ],
      ],
    },
    {
      id: "missions",
      ask: "Any work going today?",
      keywords: ["mission", "work going", "today"],
      answer: [
        {
          when: { missions: "open" },
          text: "Your Missions panel shows {missionsLeft} still open, friend. Next up: {nextMission}. Pays straight into your bank!",
        },
        { when: { missions: "done" }, text: "All done today? Look at you! New tasks at midnight, and my potions are here all night." },
        "Daily tasks are in your Missions panel, friend. Easy Nexium for a busy Legend.",
      ],
    },
    {
      id: "hello",
      ask: "Hello.",
      keywords: ["hello"],
      menu: false,
      answer: [["Hello, hello, friend!", "And a good day to you, {name}!"]],
    },
    {
      id: "thanks",
      ask: "Thank you.",
      keywords: ["thanks"],
      menu: false,
      answer: [["Pleasure's mine, friend!", "Come back soon, and bring your friends!"]],
    },
    {
      id: "bye",
      ask: "Goodbye.",
      keywords: ["bye"],
      menu: false,
      answer: [["Safe travels, friend! Don't forget your potions!", "Off you go! Come back richer!"]],
    },
  ],
};
