// Words that mean the same thing to a Denizen. A typed question is read word
// by word, and each word on the right is treated as the word on the left, so
// topics only need to list the main word. Add to these lists freely.

export const SYNONYMS: Record<string, string[]> = {
  teach: ["train", "training", "trainer", "learn", "learning", "lesson", "lessons", "skill", "skills", "technique", "techniques", "study", "instruct", "instructor", "move", "moves", "ability", "abilities"],
  buy: ["purchase", "shop", "sell", "selling", "sells", "wares", "ware", "goods", "stock", "stall", "items", "item", "store", "trade", "trading", "deal", "deals"],
  price: ["cost", "costs", "prices", "expensive", "cheap", "discount", "fee", "fees", "pay", "much"],
  who: ["yourself", "name", "called", "identity"],
  aetheria: ["capital", "city", "town", "hub", "planet", "home", "aetherias"],
  terra: ["dungeon", "dungeons", "floor", "floors", "depths", "run", "runs", "raid"],
  portal: ["gate", "portal", "portals", "gates", "travel", "teleport"],
  boss: ["guardian", "guardians", "bosses", "warden"],
  monster: ["monsters", "enemy", "enemies", "beast", "beasts", "creature", "creatures", "undead", "skeleton", "skeletons", "foe", "foes", "mob", "mobs"],
  rumour: ["rumor", "rumours", "rumors", "gossip", "news", "heard", "whisper", "whispers", "story", "stories", "secret", "secrets", "tale", "tales"],
  advice: ["tip", "tips", "help", "advise", "hint", "hints", "suggest", "guide", "should", "recommend", "best", "improve", "stronger", "better", "strategy"],
  rank: ["ranks", "ranking", "promotion", "promote", "advance", "trial", "trials"],
  mission: ["missions", "quest", "quests", "task", "tasks", "job", "jobs", "work", "daily", "errand", "errands", "bounty"],
  sword: ["swords", "blade", "blades", "swordsman", "swordsmen", "swordplay", "fencing", "slash", "cut"],
  mage: ["mages", "magic", "spell", "spells", "wizard", "sorcery", "arcane", "caster", "casting", "cast"],
  merchant: ["merchants", "trader", "traders", "gadget", "gadgets", "trap", "traps", "crossbow", "luck"],
  class: ["classes", "subclass", "subclasses", "path", "paths", "specialise", "specialize", "specialisation", "specialization", "branch"],
  mana: ["mp", "energy", "aether"],
  potion: ["potions", "elixir", "elixirs", "brew", "brews", "flask"],
  heal: ["healing", "health", "hp", "restore", "recover", "life"],
  gear: ["armour", "armor", "equipment", "equip", "boots", "cap", "helmet", "jerkin", "charm", "weapon", "weapons"],
  guild: ["guilds", "hall", "school", "academy"],
  tournament: ["tournaments", "contest", "competition", "compete", "duel", "duels"],
  party: ["parties", "group", "team", "teammates", "allies", "ally", "together", "coop", "friends"],
  death: ["die", "dying", "dead", "died", "lose", "losing", "lost", "fall", "fallen"],
  bank: ["banking", "banked", "save", "saved", "keep", "safe", "checkpoint", "checkpoints"],
  nexium: ["money", "coin", "coins", "gold", "currency", "cash", "earn", "earning", "rich"],
  architect: ["architects", "gog", "builder", "creator", "maker"],
  library: ["books", "book", "archive", "archives", "scrolls", "scroll", "tomes", "scholar", "scholars", "read"],
  church: ["priestess", "lyanna", "temple", "healer"],
  archery: ["archer", "archers", "bow", "bows", "arrow", "arrows", "seraphina", "lodge"],
  race: ["races", "demon", "demons", "elf", "elves", "fairy", "fairies", "giant", "giants", "celestial", "celestials", "transform", "transformation", "sage"],
  hello: ["hi", "hey", "greetings", "morning", "evening", "afternoon", "howdy", "yo"],
  thanks: ["thank", "thx", "cheers", "grateful", "appreciate"],
  bye: ["goodbye", "farewell", "later", "leave", "leaving"],
  fire: ["flame", "flames", "pyromancer", "burn", "fireball", "inferno"],
  ice: ["frost", "cold", "cryomancer", "freeze", "blizzard"],
  lightning: ["thunder", "storm", "electric", "electromancer", "shock"],
  earth: ["stone", "rock", "geomancer", "earthquake"],
  circle: ["circles", "rune", "runes", "glyph", "glyphs", "sigil", "sigils"],
  tactic: ["tactics", "formation", "plan", "battle", "battlefield", "war", "fight", "fighting", "combat"],
  unarmed: ["fist", "fists", "punch", "hands", "brawl", "brawling", "martial"],
  stats: ["stat", "strength", "agility", "charisma", "intelligence", "attributes", "points", "level", "levels"],
};

/** Words too common to mean anything on their own. */
export const STOP_WORDS = new Set(
  "a an the is are was were be been am i me my mine you your yours we us our it its this that these those of to in on at for with about from by as and or but so if do does did can could would will shall may might must what whats where wheres when why how which whom whose there their they them he she his her him hers any some tell say said know ask please just really very much more most also too there's here's i'm you're it's don't im youre dont got get have has had give show want need like ok okay".split(
    " ",
  ),
);

/** Words that hint at a topic but shouldn't decide it alone when a stronger word is there (score half). */
export const WEAK_WORDS = new Set(["who", "new", "start", "today", "become", "where", "good", "go"]);
