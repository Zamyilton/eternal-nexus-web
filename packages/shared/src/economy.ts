// Nexium economy for the Aetheria hub: the starting grant, what the training
// grounds teach, and what the market sells. The game server is the only thing
// that charges or credits Nexium; the client reads these tables to show prices.
//
// Canon (docs/canon.md → Currency & Finance, Skills & Abilities Acquisition):
//   - "Initial Spawn": a predetermined amount of Nexium is seeded at launch.
//   - Training grounds teach a pool of skills for "a small Nexium fee".
//   - Potions restore HP and Mana and never boost stats.
//   - Equipment boosts stack on top of base stats while equipped.
//   - Skills are class-locked.
// Canon gives no numbers and no names for base-class starter skills or
// market gear: everything marked `placeholder: true` is a stand-in for the
// owner to replace (see docs/decisions.md).

import { POWER_LIST, type PowerId } from "./powers";
import { RARE_SKILL_LIST } from "./rareSkills";
import type { AppearanceRecipe } from "./appearance";
import { CLASSES, type BranchId, type ClassId, type SubclassId } from "./classes";
import { getMartialRank, type MartialRankTier } from "./ranks";
import type { StatBlock, StatId } from "./stats";
import { STAT_IDS } from "./stats";
import { maxVitalsOf, priceDiscountOf } from "./growth/statMath";
import type { ProgressDoc } from "./legend";
import { ELEMENTS, MASTERY_TIERS, masteryTier, type ElementId, type MasteryTier } from "./magic";

/** Nexium every Legend receives once, from the server ("Initial Spawn"). Placeholder amount. */
export const STARTING_NEXIUM = 500;

/* ---------- Denizens (NPCs) in the capital ---------- */

export type NpcId = "kaelan" | "thalorin" | "rorik" | "lyanna" | "seraphina" | "tyrian" | "market-trader" | "reallocator" | "blacksmith";

export interface NpcDefinition {
  id: NpcId;
  /** Canon name, or a generic Denizen title when canon names nobody. */
  name: string;
  /** Short line under the name tag. */
  title: string;
  /** Landmark (townLayout.ts) the NPC stands at. */
  siteId: string;
  /** trainer: teaches skills (and sells their class's weapons); shop: sells; reallocation: resets stat points; smith: upgrades gear. */
  role: "trainer" | "shop" | "reallocation" | "smith";
  /** Look, built from the same parts as Legends. */
  appearance: AppearanceRecipe;
  /** Picks the weapon the NPC carries. */
  weaponClass: ClassId;
  /** Carries no weapon (Commander Rorik teaches unarmed combat). */
  unarmed?: boolean;
  /** A weapon of their own instead of the class's (Seraphina's bow, Tyrian's daggers). */
  weapon?: "bow" | "daggers";
  /** Elven ears (canon: Seraphina is an Elven Archer). */
  elf?: true;
  /** Seen only by Legends allowed in (the Red Room, redRoom.ts). */
  secret?: true;
  /** One line shown when the panel opens. */
  intro: string;
}

export const NPCS: Record<NpcId, NpcDefinition> = {
  kaelan: {
    id: "kaelan",
    name: "Zodiac Paragon Kaelan",
    title: "Swordmaster's Guild",
    siteId: "swordmasters-guild",
    role: "trainer",
    appearance: { v: 2, hd: 0, fc: 0, hs: 3, hc: 4, sk: 1, bd: 2, of: 4, oc: 0 },
    weaponClass: "swordsman",
    intro: "The strongest Swordsman on Aetheria leads the guild and can teach nine in ten of all sword skills.",
  },
  thalorin: {
    id: "thalorin",
    name: "Astral Transmuter Thalorin",
    title: "The Mage Tower",
    siteId: "mage-tower",
    role: "trainer",
    appearance: { v: 2, hd: 1, fc: 0, hs: 6, hc: 4, sk: 0, bd: 0, of: 1, oc: 2 },
    weaponClass: "mage",
    intro: "A venerable Alchemist who oversees the training of mages, from the basics of spellcasting to elemental manipulation.",
  },
  rorik: {
    id: "rorik",
    name: "Commander Rorik",
    title: "Combat Training Ground",
    siteId: "combat-training",
    role: "trainer",
    appearance: { v: 2, hd: 2, fc: 0, hs: 4, hc: 2, sk: 4, bd: 2, of: 3, oc: 3 },
    weaponClass: "swordsman",
    unarmed: true,
    intro: "A seasoned warrior who trains Legends in unarmed combat and battlefield tactics.",
  },
  // Canon: the Church, "a place of healing and divine study, open to all Legends", with High
  // Priestess Lyanna, "a divine healer who teaches the art of healing magic". Teaches every class.
  lyanna: {
    id: "lyanna",
    name: "High Priestess Lyanna",
    title: "The Church",
    siteId: "church",
    role: "trainer",
    appearance: { v: 2, hd: 1, fc: 0, hs: 5, hc: 6, sk: 2, bd: 0, of: 1, oc: 5 },
    weaponClass: "mage",
    unarmed: true,
    intro: "A divine healer who teaches the art of healing magic to every Legend, and the gentle light that keeps the dark at bay.",
  },
  // Canon: the Archer's Lodge, "a prestigious academy dedicated to the art of archery", head instructor
  // "Elemental Sovereign Seraphina, Elven Archer". Archery is "one of the basics obtained by birth or
  // acquired in the future": she teaches every Legend, whatever their class.
  seraphina: {
    id: "seraphina",
    name: "Elemental Sovereign Seraphina",
    title: "The Archer's Lodge",
    siteId: "archers-lodge",
    role: "trainer",
    appearance: { v: 2, hd: 1, fc: 0, hs: 2, hc: 3, sk: 0, bd: 0, of: 0, oc: 4, gd: 1 },
    weaponClass: "merchant",
    weapon: "bow",
    elf: true,
    intro: "An elven archer of the Elemental Sovereign rank. She teaches precision, agility and mastery over the bow to any Legend willing to drill.",
  },
  // Canon: the Red Room, "a secretive facility not openly advertised", where "Zodiac Paragon Tyrian, a
  // master of stealth and subterfuge, trains rogues and assassins in the art of infiltration and deception".
  tyrian: {
    id: "tyrian",
    name: "Zodiac Paragon Tyrian",
    title: "The Red Room",
    siteId: "red-room",
    role: "trainer",
    appearance: { v: 2, hd: 0, fc: 0, hs: 5, hc: 0, sk: 4, bd: 0, of: 6, oc: 6, gd: 0 },
    weaponClass: "swordsman",
    weapon: "daggers",
    secret: true,
    intro: "A master of stealth and subterfuge. He doesn't ask how you found the door; he asks what you mean to do with what he teaches.",
  },
  "market-trader": {
    id: "market-trader",
    name: "Market Trader",
    title: "Potions & gear",
    siteId: "market",
    role: "shop",
    appearance: { v: 2, hd: 0, fc: 0, hs: 5, hc: 1, sk: 3, bd: 1, of: 2, oc: 1 },
    weaponClass: "merchant",
    intro:
      "Potions, armour, trinkets and Rune Dust. Buys unwanted gear too. Legends with a silver tongue (Charisma) pay less and get more.",
  },
  // Canon: "a Stat Reallocation NPC found in the capital city of Planet Aetheria". Canon gives no name; placeholder title and post.
  reallocator: {
    id: "reallocator",
    name: "Stat Reallocator",
    title: "Stat Reallocation",
    siteId: "library",
    role: "reallocation",
    appearance: { v: 2, hd: 1, fc: 0, hs: 2, hc: 4, sk: 5, bd: 0, of: 1, oc: 5 },
    weaponClass: "mage",
    unarmed: true,
    intro: "Unbinds the stat points a Legend has placed so they can be placed again, for a Nexium fee that grows with level.",
  },
  // Canon names no smith; the Artisan subclass does blacksmithing. A generic Denizen at the capital's smithy, placeholder.
  blacksmith: {
    id: "blacksmith",
    name: "Blacksmith",
    title: "Gear upgrades",
    siteId: "smithy",
    role: "smith",
    appearance: { v: 2, hd: 2, fc: 0, hs: 4, hc: 2, sk: 6, bd: 2, of: 3, oc: 6 },
    weaponClass: "swordsman",
    unarmed: true,
    intro: "Upgrades gear with Nexium and materials. Every upgrade has a fixed price and never fails.",
  },
};

export const NPC_LIST: NpcDefinition[] = Object.values(NPCS);

/** How close (metres) a Legend must stand to an NPC to trade. Checked by the server. */
export const INTERACT_RADIUS = 4.5;

/* ---------- Skills (training grounds and the Church) ---------- */

export interface SkillDefinition {
  id: string;
  name: string;
  /** Class lock (canon: skills are class-locked). "any": the Church's healing and light, open to all Legends (canon). */
  classId: ClassId | "any";
  trainer: NpcId;
  /** Nexium fee. */
  price: number;
  manaCost: number;
  description: string;
  /** Level needed to learn it. */
  level?: number;
  /** Elemental spells: the element, and the mastery tier of it needed to learn (magic.ts). */
  element?: ElementId;
  tier?: MasteryTier;
  /** Learn this one first (the Church's healing line). */
  requires?: string;
  /** Taught only to Legends allowed into this place (the Red Room, redRoom.ts). */
  secret?: "red-room";
  /** Martial Arts rank needed to learn it (canon: higher ranks unlock new abilities). */
  rank?: MartialRankTier;
  /** Only Legends on this subclass's path (canon: subclasses have their own abilities). */
  subclass?: SubclassId;
  /** Only Legends on this branch. */
  branch?: BranchId;
  /** No longer taught (kept so Legends who have it keep it until it's converted). */
  retired?: true;
  /** Canon names the ability; numbers and descriptions are still placeholders. */
  canon?: true;
  /** A Special Power's ability (powers.ts): never taught or sold, awakened by attuning Power Shards. */
  power?: PowerId;
  /** Taught by no one (rareSkills.ts): a skill core from strong monsters, or a Legendary Skill. */
  rare?: "core" | "legendary";
  placeholder: true;
}

const skill = (s: Omit<SkillDefinition, "placeholder">): SkillDefinition => ({ ...s, placeholder: true });

/** Price of an elemental spell by the mastery tier it needs. */
const SPELL_PRICE = [120, 450, 1200] as const;
const spell = (id: string, name: string, element: ElementId, tier: 0 | 1 | 2, manaCost: number, description: string) =>
  skill({ id, name, classId: "mage", trainer: "thalorin", price: SPELL_PRICE[tier], manaCost, element, tier, ...(ELEMENTS[element].canon ? { canon: true as const } : {}), description });

export const SKILLS: Record<string, SkillDefinition> = Object.fromEntries(
  [
    /* Swordsman (Zodiac Paragon Kaelan) */
    skill({
      id: "rising-slash",
      name: "Rising Slash",
      classId: "swordsman",
      trainer: "kaelan",
      price: 120,
      manaCost: 4,
      description: "An upward cut that knocks a foe off balance.",
    }),
    skill({
      id: "guard-stance",
      name: "Guard Stance",
      classId: "swordsman",
      trainer: "kaelan",
      price: 180,
      manaCost: 6,
      description: "Brace behind the blade to take less damage for a few seconds.",
    }),
    skill({
      id: "shield-bash",
      name: "Shield Bash",
      classId: "swordsman",
      trainer: "kaelan",
      price: 200,
      manaCost: 5,
      description: "A short, hard blow that stuns whatever is in front of you. The Guardian's first lesson in control.",
    }),
    skill({
      id: "parry",
      name: "Parry",
      classId: "swordsman",
      trainer: "kaelan",
      price: 300,
      manaCost: 5,
      level: 4,
      description: "Turn the next blow aside and answer it: no damage taken, and the attacker is hit back and stunned.",
    }),
    skill({
      id: "whirlwind",
      name: "Whirlwind",
      classId: "swordsman",
      trainer: "kaelan",
      price: 350,
      manaCost: 8,
      level: 6,
      description: "Spin with the blade out, striking everything around you and throwing it back.",
    }),
    skill({
      id: "leap-strike",
      name: "Leap Strike",
      classId: "swordsman",
      trainer: "kaelan",
      price: 450,
      manaCost: 9,
      level: 8,
      description: "Leap ahead and bring the blade down where you land: everything close is struck, staggered and thrown back.",
    }),
    skill({
      id: "piercing-thrust",
      name: "Piercing Thrust",
      classId: "swordsman",
      trainer: "kaelan",
      price: 550,
      manaCost: 8,
      level: 10,
      description: "A straight, driving thrust that runs through every foe in a line and staggers them.",
    }),

    /* Mage (Astral Transmuter Thalorin): the arcane basics, then the four elements (canon Elementalist spells) */
    skill({
      id: "mana-bolt",
      name: "Mana Bolt",
      classId: "mage",
      trainer: "thalorin",
      price: 120,
      manaCost: 5,
      retired: true,
      description: "A bolt of raw mana fired from the staff. Replaced by your element's first spell once you choose an affinity.",
    }),
    skill({
      id: "arcane-ward",
      name: "Arcane Ward",
      classId: "mage",
      trainer: "thalorin",
      price: 180,
      manaCost: 8,
      description: "A shimmering ward that absorbs the next blow.",
    }),
    skill({
      id: "arcane-orb",
      name: "Arcane Orb",
      classId: "mage",
      trainer: "thalorin",
      price: 450,
      manaCost: 12,
      level: 8,
      description: "A slow, heavy orb of raw mana that rolls through everything in its path.",
    }),
    skill({
      id: "repulse",
      name: "Repulse",
      classId: "mage",
      trainer: "thalorin",
      price: 550,
      manaCost: 9,
      level: 10,
      description: "A blast of force in front of you that hurls foes away and leaves them reeling. Buys a Mage room to breathe.",
    }),
    spell("fireball", "Fireball", "fire", 0, 5, "A ball of flame that bursts on impact and leaves foes burning."),
    spell("flame-wave", "Flame Wave", "fire", 1, 10, "A wave of fire rolls out in front of you, setting everything in it alight."),
    spell("inferno", "Inferno", "fire", 2, 18, "The ground where you aim becomes a blaze for several seconds, burning all inside."),
    spell("frost-bolt", "Frost Bolt", "ice", 0, 5, "A shard of ice that chills its target, slowing it."),
    spell("frost-nova", "Frost Nova", "ice", 1, 10, "A burst of frost around you that freezes nearby foes in place."),
    spell("blizzard", "Blizzard", "ice", 2, 18, "A storm of ice where you aim: foes inside are cut and slowed to a crawl."),
    spell("lightning-bolt", "Lightning Bolt", "lightning", 0, 6, "A fast bolt that strikes hard and stuns for a moment."),
    spell("chain-lightning", "Chain Lightning", "lightning", 1, 11, "Lightning leaps from foe to foe, stunning each it touches."),
    spell("thunderstorm", "Thunderstorm", "lightning", 2, 18, "A storm where you aim: lightning strikes foes inside again and again."),
    spell("stone-spikes", "Stone Spikes", "earth", 0, 6, "Spikes of stone burst from the ground in a line, pinning foes where they stand."),
    spell("earthquake", "Earthquake", "earth", 1, 11, "The ground heaves around you, knocking foes down and away."),
    spell("terraform", "Terraform", "earth", 2, 15, "Raise a wall of stone where you aim. Monsters can't pass it, their shots break on it, and lightning can't cross it."),
    // The web edition's own affinities (not canon; decisions.md "Elements and interactions").
    spell("water-jet", "Water Jet", "water", 0, 5, "A hard jet of water that shoves its target back and leaves it soaked. Lightning loves a soaked foe."),
    spell("tidal-wave", "Tidal Wave", "water", 1, 10, "A wave rolls out in front of you, throwing foes back and soaking them through."),
    spell("maelstrom", "Maelstrom", "water", 2, 18, "A whirlpool where you aim drags foes to its middle, soaking and slowing them."),
    spell("gale-blade", "Gale Blade", "wind", 0, 5, "A blade of wind that cuts through every foe in its path. Wind on a burning foe spreads the fire."),
    spell("gust", "Gust", "wind", 1, 9, "A blast of wind that throws everything in front of you far back."),
    spell("cyclone", "Cyclone", "wind", 2, 17, "A whirlwind where you aim pulls foes in and cuts them. In the wilds it carries fire across the grass."),
    spell("light-lance", "Light Lance", "light", 0, 6, "A lance of light that pierces every foe in a line and marks them to take more."),
    spell("radiant-burst", "Radiant Burst", "light", 1, 11, "A flash all around you that dazzles foes for a moment and marks them. Burns away the dark."),
    spell("dawn-pillar", "Dawn Pillar", "light", 2, 18, "A pillar of light where you aim, searing everything inside again and again."),
    spell("dusk-bolt", "Dusk Bolt", "dark", 0, 5, "A bolt of darkness that saps its target's strength and gives some of its life to you."),
    spell("withering-grasp", "Withering Grasp", "dark", 1, 10, "Dark hands rise in front of you, holding foes in place and drinking their life."),
    spell("nightfall", "Nightfall", "dark", 2, 18, "Night falls where you aim: foes inside are weakened, slowed and worn down. Smothers the light."),

    /* Merchant (Commander Rorik): gadgets, traps and luck (CLAUDE.md), from canon's Inventor and Smuggler */
    skill({
      id: "snare-trap",
      name: "Snare Trap",
      classId: "merchant",
      trainer: "rorik",
      price: 120,
      manaCost: 4,
      description: "Set a spring snare that roots the first foe to step on it.",
    }),
    skill({
      id: "lucky-shot",
      name: "Lucky Shot",
      classId: "merchant",
      trainer: "rorik",
      price: 180,
      manaCost: 6,
      description: "A hand-crossbow bolt whose critical chance rises with Luck.",
    }),
    skill({
      id: "caltrops",
      name: "Caltrops",
      classId: "merchant",
      trainer: "rorik",
      price: 220,
      manaCost: 6,
      description: "Scatter iron caltrops: foes crossing them are slowed and nicked.",
    }),
    skill({
      id: "smoke-bomb",
      name: "Smoke Bomb",
      classId: "merchant",
      trainer: "rorik",
      price: 250,
      manaCost: 8,
      level: 4,
      description: "A Smuggler's trick: a cloud that hides you for a moment and slows foes inside it.",
    }),
    skill({
      id: "clockwork-turret",
      name: "Clockwork Turret",
      classId: "merchant",
      trainer: "rorik",
      price: 400,
      manaCost: 12,
      level: 6,
      description: "An Inventor's gadget: a little turret that fires at the nearest foe for a while. Its crits follow your Luck.",
    }),
    skill({
      id: "fan-of-bolts",
      name: "Fan of Bolts",
      classId: "merchant",
      trainer: "rorik",
      price: 450,
      manaCost: 8,
      level: 8,
      description: "Five bolts at once, fanned wide. Each one is its own chance at a lucky crit.",
    }),
    skill({
      id: "flash-kick",
      name: "Flash Kick",
      classId: "merchant",
      trainer: "rorik",
      price: 550,
      manaCost: 6,
      level: 10,
      description: "A flash of powder and a hard kick: the foe in front reels back, dazed.",
    }),

    /* ---------- Paths and ranks (canon: subclasses bring their own abilities; higher ranks unlock new ones) ---------- */

    /* Swordsman · Knight (Zodiac Paragon Kaelan) */
    skill({ id: "shield-wall", name: "Shield Wall", classId: "swordsman", trainer: "kaelan", price: 600, manaCost: 8, rank: 2, subclass: "knight",
      description: "Set the shield and hold: two-thirds less damage for five seconds." }),
    skill({ id: "crushing-blow", name: "Crushing Blow", classId: "swordsman", trainer: "kaelan", price: 800, manaCost: 9, rank: 2, subclass: "knight",
      description: "A heavy overhead blow that stuns and throws back what it hits." }),
    /* Swordsman · Duelist */
    skill({ id: "lunge", name: "Lunge", classId: "swordsman", trainer: "kaelan", price: 600, manaCost: 6, rank: 2, subclass: "duelist",
      description: "Dart forward, striking everything in your path." }),
    skill({ id: "flurry", name: "Flurry", classId: "swordsman", trainer: "kaelan", price: 800, manaCost: 8, rank: 2, subclass: "duelist",
      description: "A storm of quick cuts in front of you, likely to find a weak spot." }),
    /* Knight branches */
    skill({ id: "smite", name: "Smite", classId: "swordsman", trainer: "kaelan", price: 1500, manaCost: 12, rank: 3, branch: "paladin", canon: true,
      description: "Strike with holy power (canon): a blow that stuns, and heals you for part of the damage." }),
    skill({ id: "berserker-rage", name: "Berserker Rage", classId: "swordsman", trainer: "kaelan", price: 1500, manaCost: 10, rank: 3, branch: "berserker", canon: true,
      description: "Give in to the fury (canon): 35% more damage for eight seconds, and 15% more taken." }),
    skill({ id: "taunting-shout", name: "Taunting Shout", classId: "swordsman", trainer: "kaelan", price: 1500, manaCost: 10, rank: 3, branch: "guardian", canon: true,
      description: "Taunt everything around you (canon): they turn on you, staggered, while your guard rises." }),
    /* Duelist branches */
    skill({ id: "blade-dance", name: "Blade Dance", classId: "swordsman", trainer: "kaelan", price: 1500, manaCost: 11, rank: 3, branch: "swashbuckler",
      description: "A flashy spinning flourish that cuts everything around you." }),
    skill({ id: "shadowstep", name: "Shadowstep", classId: "swordsman", trainer: "kaelan", price: 1500, manaCost: 10, rank: 3, branch: "assassin", canon: true,
      description: "Vanish into the shadows (canon) and reappear ahead, striking from the dark: hidden for a moment, likely to crit." }),
    skill({ id: "riposte", name: "Riposte", classId: "swordsman", trainer: "kaelan", price: 1500, manaCost: 7, rank: 3, branch: "true-duelist", canon: true,
      description: "Read the next blow and answer it with outstanding finesse (canon): a long parry and a hard counter." }),
    /* Swordsman rank techniques */
    skill({ id: "cleave", name: "Cleave", classId: "swordsman", trainer: "kaelan", price: 2500, manaCost: 10, rank: 4,
      description: "A wide, sweeping cut through everything in front of you." }),
    skill({ id: "blade-storm", name: "Blade Storm", classId: "swordsman", trainer: "kaelan", price: 7000, manaCost: 16, rank: 6,
      description: "Become a whirl of steel: everything close by is cut, again and again." }),
    skill({ id: "sky-splitter", name: "Sky Splitter", classId: "swordsman", trainer: "kaelan", price: 18000, manaCost: 22, rank: 8,
      description: "A cut so clean it splits the air: a long line of force ahead of you." }),

    /* Mage · Elementalist (Astral Transmuter Thalorin) */
    skill({ id: "elemental-surge", name: "Elemental Surge", classId: "mage", trainer: "thalorin", price: 600, manaCost: 10, rank: 2, subclass: "elementalist",
      description: "Let the elements flood through you: your spells deal 30% more damage for eight seconds." }),
    skill({ id: "arcane-nova", name: "Arcane Nova", classId: "mage", trainer: "thalorin", price: 800, manaCost: 12, rank: 2, subclass: "elementalist",
      description: "A ring of raw mana bursts out around you, throwing foes back." }),
    /* Mage · Enchanter */
    skill({ id: "runic-ward", name: "Runic Ward", classId: "mage", trainer: "thalorin", price: 600, manaCost: 12, rank: 2, subclass: "enchanter",
      description: "Runes flare over you and every ally close by, each warded against the next blows." }),
    skill({ id: "hex-bolt", name: "Hex Bolt", classId: "mage", trainer: "thalorin", price: 800, manaCost: 8, rank: 2, subclass: "enchanter",
      description: "A bolt of curse-light: the foe it hits deals less damage for a while." }),
    /* Enchanter branches (the first of each one's canon abilities) */
    skill({ id: "blessing-of-strength", name: "Blessing of Strength", classId: "mage", trainer: "thalorin", price: 1500, manaCost: 14, rank: 3, branch: "buffer", canon: true,
      description: "You and every ally close by deal more damage for twelve seconds." }),
    skill({ id: "curse-of-weakness", name: "Curse of Weakness", classId: "mage", trainer: "thalorin", price: 1500, manaCost: 14, rank: 3, branch: "debuffer", canon: true,
      description: "A curse settles where you aim: foes inside deal less damage and take more." }),
    skill({ id: "teleport", name: "Teleport", classId: "mage", trainer: "thalorin", price: 1500, manaCost: 12, rank: 3, branch: "utility-enchanter", canon: true,
      description: "Blink a short way ahead, unseen for a moment." }),
    /* Mage rank techniques */
    skill({ id: "arcane-missiles", name: "Arcane Missiles", classId: "mage", trainer: "thalorin", price: 2500, manaCost: 10, rank: 4,
      description: "A lance of mana that passes through every foe in its path." }),
    skill({ id: "mana-tempest", name: "Mana Tempest", classId: "mage", trainer: "thalorin", price: 7000, manaCost: 20, rank: 6,
      description: "A storm of raw mana where you aim, tearing at everything inside." }),
    skill({ id: "astral-beam", name: "Astral Beam", classId: "mage", trainer: "thalorin", price: 18000, manaCost: 26, rank: 8,
      description: "A beam of starlight that scorches a long line ahead of you." }),

    /* Merchant · Trader (Commander Rorik) */
    skill({ id: "coin-toss", name: "Coin Toss", classId: "merchant", trainer: "rorik", price: 600, manaCost: 6, rank: 2, subclass: "trader",
      description: "Flick a weighted coin: it rarely misses a weak spot." }),
    skill({ id: "bribe", name: "Bribe", classId: "merchant", trainer: "rorik", price: 800, manaCost: 9, rank: 2, subclass: "trader",
      description: "A purse thrown at the right moment: the foe it hits stops to count it." }),
    /* Merchant · Entrepreneur */
    skill({ id: "spring-mine", name: "Spring Mine", classId: "merchant", trainer: "rorik", price: 600, manaCost: 8, rank: 2, subclass: "entrepreneur",
      description: "A sprung mine: the first foe to step on it is blasted and held." }),
    skill({ id: "gadget-drone", name: "Gadget Drone", classId: "merchant", trainer: "rorik", price: 800, manaCost: 10, rank: 2, subclass: "entrepreneur",
      description: "A quick little drone that peppers the nearest foe, ready sooner than a turret." }),
    /* Trader branches */
    skill({ id: "appraise", name: "Appraise", classId: "merchant", trainer: "rorik", price: 1500, manaCost: 8, rank: 3, branch: "merchant-trade",
      description: "Find a foe's weak points: everything hits it harder for a while." }),
    skill({ id: "contraband-cloud", name: "Contraband Cloud", classId: "merchant", trainer: "rorik", price: 1500, manaCost: 12, rank: 3, branch: "smuggler",
      description: "Break open a smuggled vial: a choking cloud that hides you and poisons foes inside." }),
    skill({ id: "forged-barricade", name: "Forged Barricade", classId: "merchant", trainer: "rorik", price: 1500, manaCost: 12, rank: 3, branch: "artisan",
      description: "Hammer up a barricade where you aim. Monsters can't pass it, and their shots break on it." }),
    /* Entrepreneur branches */
    skill({ id: "arc-turret", name: "Arc Turret", classId: "merchant", trainer: "rorik", price: 1500, manaCost: 14, rank: 3, branch: "inventor",
      description: "An Inventor's crackling turret: harder hitting, and its shots stun." }),
    skill({ id: "gold-rush", name: "Gold Rush", classId: "merchant", trainer: "rorik", price: 1500, manaCost: 10, rank: 3, branch: "tycoon",
      description: "Spend like a Tycoon: your critical chance soars and you move faster for ten seconds." }),
    skill({ id: "patronage", name: "Patronage", classId: "merchant", trainer: "rorik", price: 1500, manaCost: 14, rank: 3, branch: "patron",
      description: "Back your allies: you and everyone close by deal more damage and take less for twelve seconds." }),
    /* Merchant rank techniques */
    skill({ id: "scatter-shot", name: "Scatter Shot", classId: "merchant", trainer: "rorik", price: 2500, manaCost: 9, rank: 4,
      description: "A spray of bolts across everything in front of you." }),
    skill({ id: "powder-keg", name: "Powder Keg", classId: "merchant", trainer: "rorik", price: 7000, manaCost: 16, rank: 6,
      description: "Plant a keg at your feet: the first foe near it sets off a blast that holds everything around." }),
    skill({ id: "grand-turret", name: "Grand Turret", classId: "merchant", trainer: "rorik", price: 18000, manaCost: 24, rank: 8,
      description: "A great clockwork battery that fires hard and long at whatever comes close." }),

    /* Additional spell disciplines; distinct schools rather than Special Powers. */
    skill({
      id: "runic-barrage", name: "Runic Barrage", classId: "mage", trainer: "thalorin",
      price: 12000, manaCost: 25, level: 28, rank: 4,
      description: "Send five rotating rune bolts in a wide fan. A tactical way to break a crowd.",
    }),
    skill({
      id: "shadow-lance", name: "Shadow Lance", classId: "mage", trainer: "thalorin",
      price: 3800, manaCost: 19, level: 22, element: "dark", tier: 1,
      description: "A narrow lance of Dark energy that drains a fraction of the damage as health.",
    }),
    skill({
      id: "tidal-prison", name: "Tidal Prison", classId: "mage", trainer: "thalorin",
      price: 4200, manaCost: 22, level: 24, element: "water", tier: 1,
      description: "Raise a crushing ring of water that briefly roots enemies caught inside.",
    }),
    skill({
      id: "solar-lance", name: "Solar Lance", classId: "mage", trainer: "thalorin",
      price: 8000, manaCost: 27, level: 34, element: "light", tier: 2,
      description: "Concentrate Light into a piercing, radiant beam.",
    }),
    skill({
      id: "gale-scissors", name: "Gale Scissors", classId: "mage", trainer: "thalorin",
      price: 4200, manaCost: 21, level: 24, element: "wind", tier: 1,
      description: "Cross twin cutting fronts of Wind in a long line.",
    }),
    skill({
      id: "meteor-bloom", name: "Meteor Bloom", classId: "mage", trainer: "thalorin",
      price: 9000, manaCost: 30, level: 37, element: "fire", tier: 2,
      description: "Call down a fiery impact that burns everything caught in the blast.",
    }),
    /* Arcane cataclysm: deliberately beyond an ordinary tier spell. */
    skill({
      id: "disintegration",
      name: "Disintegration",
      classId: "mage",
      trainer: "thalorin",
      price: 75000,
      manaCost: 100,
      level: 60,
      rank: 6,
      description: "Unmake everything caught in a vast spell circle. Requires a long chant, drains at least 92% maximum Mana, and takes 3 minutes to recover. Bosses resist annihilation.",
    }),
    /* The Church (High Priestess Lyanna): healing and light for every Legend (canon) */
    skill({
      id: "mend",
      name: "Mend",
      classId: "any",
      trainer: "lyanna",
      price: 150,
      manaCost: 12,
      description: "Close your own wounds with a breath of healing light.",
    }),
    skill({
      id: "restoring-touch",
      name: "Restoring Touch",
      classId: "any",
      trainer: "lyanna",
      price: 400,
      manaCost: 18,
      level: 5,
      requires: "mend",
      description: "Heal the most wounded ally near you (or yourself, if no one else is hurt).",
    }),
    skill({
      id: "sanctuary",
      name: "Sanctuary",
      classId: "any",
      trainer: "lyanna",
      price: 900,
      manaCost: 26,
      level: 12,
      requires: "restoring-touch",
      description: "A small circle of healing: you and every ally close by are healed at once.",
    }),
    skill({
      id: "light-orb",
      name: "Light Orb",
      classId: "any",
      trainer: "lyanna",
      price: 60,
      manaCost: 4,
      description: "A floating orb of light that follows you and lights up the dark: nights, fog, the dungeon. Others see it too.",
    }),
    /* The Archer's Lodge (Elemental Sovereign Seraphina): archery for every Legend (canon) */
    skill({
      id: "aimed-shot",
      name: "Aimed Shot",
      classId: "any",
      trainer: "seraphina",
      price: 140,
      manaCost: 5,
      description: "Draw, hold, loose: a fast arrow that flies far and strikes weak points more often than not.",
    }),
    skill({
      id: "piercing-arrow",
      name: "Piercing Arrow",
      classId: "any",
      trainer: "seraphina",
      price: 380,
      manaCost: 8,
      level: 5,
      requires: "aimed-shot",
      description: "An arrow driven hard enough to pass through every foe in its line.",
    }),
    skill({
      id: "hawk-eye",
      name: "Hawk Eye",
      classId: "any",
      trainer: "seraphina",
      price: 600,
      manaCost: 10,
      level: 8,
      requires: "aimed-shot",
      description: "Steady your breath and your eye: for a while every strike finds a weak point more often.",
    }),
    skill({
      id: "arrow-volley",
      name: "Arrow Volley",
      classId: "any",
      trainer: "seraphina",
      price: 900,
      manaCost: 16,
      level: 12,
      requires: "piercing-arrow",
      description: "Loose a rain of arrows on a spot ahead: everything under it is struck again and again.",
    }),
    /* The Red Room (Zodiac Paragon Tyrian): infiltration, deception and assassination, for those let in (canon) */
    skill({
      id: "vanish",
      name: "Vanish",
      classId: "any",
      trainer: "tyrian",
      price: 450,
      manaCost: 8,
      secret: "red-room",
      description: "Slip a few steps aside and fade from sight: monsters lose you for a moment.",
    }),
    skill({
      id: "backstab",
      name: "Backstab",
      classId: "any",
      trainer: "tyrian",
      price: 700,
      manaCost: 7,
      level: 15,
      secret: "red-room",
      description: "A short, vicious blade to an exposed back: little reach, a great chance of a critical strike.",
    }),
    skill({
      id: "death-mark",
      name: "Death Mark",
      classId: "any",
      trainer: "tyrian",
      price: 1100,
      manaCost: 10,
      level: 18,
      requires: "vanish",
      secret: "red-room",
      description: "A thrown needle that marks its target: for a while it takes more damage from everyone.",
    }),
    // Canon's Special Powers: not tied to any class, never taught (powers.ts).
    ...POWER_LIST.flatMap((pw) =>
      pw.abilities.map((a) =>
        skill({ id: a.id, name: a.name, classId: "any", trainer: "reallocator", price: 0, manaCost: a.manaCost, description: a.description, power: pw.id, canon: true }),
      ),
    ),
    // Skill cores and Legendary Skills: no trainer teaches them (rareSkills.ts).
    ...RARE_SKILL_LIST.map((r) =>
      skill({ id: r.id, name: r.name, classId: r.classId, trainer: "reallocator", price: 0, manaCost: r.manaCost, description: r.description, rare: r.kind }),
    ),
  ].map((s) => [s.id, s]),
);

export const SKILL_LIST: SkillDefinition[] = Object.values(SKILLS);

/** Skills a Denizen still teaches (retired ones aren't). */
export function skillsTaughtBy(npc: NpcId): SkillDefinition[] {
  return SKILL_LIST.filter((s) => s.trainer === npc && !s.retired && !s.power && !s.rare);
}

/** Can this class use this skill (its own class's, or one open to all: the Church's, the Lodge's, the Red Room's)? */
export function skillForClass(skill: SkillDefinition, classId: ClassId): boolean {
  return skill.classId === "any" || skill.classId === classId;
}

/**
 * Canon "The Grace of the Boundless": a Legend so blessed "may learn every
 * skill across all classes, but only after fully mastering every skill within
 * their own class first". So: their own class's skills, plus any class's once
 * every skill their class's trainers teach (not path-, rank- or element-gated
 * ones they can't reach yet) is learned.
 */
export function ownClassMastered(classId: ClassId, learned: readonly string[]): boolean {
  const own = SKILL_LIST.filter((s) => s.classId === classId && !s.retired && !s.power && !s.rare && !s.subclass && !s.branch && !s.element && !s.rank);
  return own.every((s) => learned.includes(s.id));
}
export function skillAllowed(skill: SkillDefinition, classId: ClassId, p: { grace?: boolean; skills: readonly string[] }): boolean {
  return skillForClass(skill, classId) || (p.grace === true && ownClassMastered(classId, p.skills));
}
/** Roughly how rare the Grace is (canon: "only to an infinitesimal number"). Placeholder. */
export const GRACE_CHANCE = 1 / 5000;

/** The skills of an element, in the order they're taught. */
export function elementSpells(element: ElementId): SkillDefinition[] {
  return SKILL_LIST.filter((s) => s.element === element).sort((a, b) => (a.tier ?? 0) - (b.tier ?? 0));
}

const subclassLabel = (classId: ClassId, id: SubclassId) => CLASSES[classId].subclasses.find((x) => x.id === id)?.name ?? id;
const branchLabel = (classId: ClassId, id: BranchId) =>
  CLASSES[classId].subclasses.flatMap((x) => x.branches).find((b) => b.id === id)?.name ?? id;

/**
 * Why this Legend can't learn this skill yet (null: they can). Shared by the
 * server's check and the trainer's panel, so both say the same thing.
 */
export function learnBlock(
  skill: SkillDefinition,
  classId: ClassId,
  p: Pick<ProgressDoc, "skills" | "level" | "magic"> & Partial<Pick<ProgressDoc, "martialRank" | "subclass" | "branch" | "grace" | "redRoom">>,
  /** How it's learned: from a trainer, or by reading a Skill Book / absorbing a skill core (skillBooks.ts). */
  via: "trainer" | "book" = "trainer",
): string | null {
  if (skill.retired) return "That skill isn't taught any more.";
  if (skill.power) return "Special Powers can't be taught or bought. Attune Power Shards won from powerful bosses.";
  if (skill.rare === "legendary") return "Legendary Skills can't be taught, bought or read. The Nexus grants them to one Legend alone.";
  if (skill.rare === "core" && via !== "book") return "No one teaches this. Its core drops from strong monsters.";
  if (!skillAllowed(skill, classId, p))
    return (p as { grace?: boolean }).grace
      ? "The Grace of the Boundless opens other classes' skills only once you have mastered your own."
      : "Your mana circuit rejects skills from another class.";
  if (p.skills.includes(skill.id)) return "You already know this skill.";
  // Not from a trainer nor a book: the Red Room's arts go only to those it has let in.
  if (skill.secret === "red-room" && !p.redRoom) return "Only those let in may learn this.";
  if (skill.rank && (p.martialRank ?? 1) < skill.rank) return `Reach the rank of ${getMartialRank(skill.rank)?.name ?? skill.rank} first.`;
  if (skill.subclass && p.subclass !== skill.subclass) return `Only Legends on the ${subclassLabel(classId, skill.subclass)} path learn this.`;
  if (skill.branch && p.branch !== skill.branch) return `Only a ${branchLabel(classId, skill.branch)} learns this.`;
  if (skill.level && p.level < skill.level) return `Reach level ${skill.level} first.`;
  if (skill.requires && !p.skills.includes(skill.requires)) return `Learn ${SKILLS[skill.requires]?.name ?? skill.requires} first.`;
  if (skill.element) {
    const magic = p.magic ?? { affinities: [], mastery: {} };
    if (!magic.affinities.includes(skill.element)) return `Needs a ${ELEMENTS[skill.element].name} affinity.`;
    const need = skill.tier ?? 0;
    if (masteryTier(magic.mastery[skill.element] ?? 0) < need)
      return `Needs ${ELEMENTS[skill.element].name} mastery: ${MASTERY_TIERS[need]!.name}.`;
  }
  return null;
}

/* ---------- Items (market) ---------- */

// Gear lives in growth/gear.ts (instances with rarity and upgrades); materials
// for upgrades too. ITEMS here are the stackable consumables.

interface ItemBase {
  id: string;
  name: string;
  description: string;
  /** Base Nexium price before any Charisma discount. */
  price: number;
  /** Most a Legend can carry. */
  maxStack: number;
  seller: NpcId;
  /** Level needed to buy it. */
  level: number;
  placeholder?: true;
}

export interface PotionDefinition extends ItemBase {
  kind: "potion";
  restores: { hp?: number; mana?: number };
}

export type ItemDefinition = PotionDefinition;

const potion = (
  id: string,
  name: string,
  description: string,
  price: number,
  level: number,
  restores: PotionDefinition["restores"],
  placeholder?: true,
): PotionDefinition => ({
  id,
  kind: "potion",
  name,
  description,
  price,
  level,
  maxStack: 20,
  seller: "market-trader",
  restores,
  ...(placeholder ? { placeholder } : {}),
});

export const ITEMS: Record<string, ItemDefinition> = Object.fromEntries(
  [
    potion("health-potion", "Health Potion", "Replenishes lost HP. Single use.", 25, 1, { hp: 50 }),
    potion("mana-potion", "Mana Potion", "Replenishes depleted mana. Single use.", 25, 1, { mana: 50 }),
    // Canon: "high-tier potions restore larger amounts". Names, amounts and levels are placeholders.
    potion("greater-health-potion", "Greater Health Potion", "Replenishes a great deal of HP. Single use.", 90, 15, { hp: 250 }, true),
    potion("greater-mana-potion", "Greater Mana Potion", "Replenishes a great deal of mana. Single use.", 90, 15, { mana: 250 }, true),
    potion(
      "superior-health-potion",
      "Superior Health Potion",
      "Replenishes most of a seasoned Legend's HP. Single use.",
      260,
      35,
      { hp: 700 },
      true,
    ),
    potion(
      "superior-mana-potion",
      "Superior Mana Potion",
      "Replenishes most of a seasoned Legend's mana. Single use.",
      260,
      35,
      { mana: 700 },
      true,
    ),
  ].map((i) => [i.id, i]),
);

export const ITEM_LIST: ItemDefinition[] = Object.values(ITEMS);

export function itemsSoldBy(npc: NpcId): ItemDefinition[] {
  return ITEM_LIST.filter((i) => i.seller === npc);
}

/** Best potion of a kind a Legend carries (the dungeon's quick-drink buttons use it). */
export function bestPotion(inventory: Record<string, number>, restores: "hp" | "mana"): ItemDefinition | null {
  let best: ItemDefinition | null = null;
  for (const item of ITEM_LIST) {
    if (!inventory[item.id] || !item.restores[restores]) continue;
    if (!best || (item.restores[restores] ?? 0) > (best.restores[restores] ?? 0)) best = item;
  }
  return best;
}

/* ---------- Derived numbers ---------- */

/** Placeholder tuning for the hub economy. */
export const ECONOMY_TUNING = {
  /** Most potions or materials bought in one request. */
  maxPerPurchase: 10,
  /** Most pieces of gear a Legend can own. Loot past this is sold on the spot. */
  gearCapacity: 60,
} as const;

/* ---------- Nexium services (server-checked; docs/decisions.md "Nexium prices") ---------- */

/** Extra gear bag space, bought in steps from the Bag; each step costs more than the last. */
export const BAG_UPGRADE = {
  /** Slots added per step. */
  slots: 10,
  /** Most extra slots a Legend can buy (60 + 60 = 120 in all). */
  maxExtra: 60,
  /** Price of the first step; the nth step costs n times this. */
  price: 300,
} as const;

/** Gear pieces this Legend's bag holds. */
export function bagCapacity(p: { bagSlots?: number }): number {
  return ECONOMY_TUNING.gearCapacity + Math.min(BAG_UPGRADE.maxExtra, p.bagSlots ?? 0);
}

/** Price of the next bag step, or null once the bag is as big as it gets. */
export function bagUpgradePrice(p: { bagSlots?: number }): number | null {
  const bought = Math.floor((p.bagSlots ?? 0) / BAG_UPGRADE.slots);
  if ((bought + 1) * BAG_UPGRADE.slots > BAG_UPGRADE.maxExtra) return null;
  return BAG_UPGRADE.price * (bought + 1);
}

/**
 * Revival Charm: in Terra, a fallen Legend can get back up where they fell and
 * keep their uncollected rewards, once per run, if they pay before the run
 * ends for them. The price grows with depth (deeper floors put more at stake).
 */
export const REVIVAL_CHARM = {
  /** Share of max HP and mana restored. */
  restore: 0.5,
  /** Untouchable for this long after getting up, seconds. */
  invulnerableSeconds: 3,
  /** How long a solo Legend has to decide before the run ends, seconds. */
  decideSeconds: 20,
} as const;

/** Nexium for a Revival Charm on this floor (rounded to 10): 40 on floor 1, about 270 on floor 30, 1,610 on floor 99. */
export function revivalCost(floor: number): number {
  const f = Math.max(1, Math.floor(floor));
  return Math.max(40, Math.round((40 + 4 * f + 0.12 * f * f) / 10) * 10);
}

/** Swapping one of today's daily missions for another, once per mission per day. */
export const MISSION_REROLL_COST = 30;

export function maxVitals(stats: StatBlock): { hp: number; mana: number } {
  return maxVitalsOf(stats);
}

/**
 * A Denizen's price after the Charisma discount (Merchants grow Charisma
 * fastest, so they pay least). `extraDiscount`: a Trader's better prices
 * (paths.ts PathMods.prices).
 */
export function marketPrice(item: { price: number }, stats: StatBlock, extraDiscount = 0): number {
  return Math.max(1, Math.round(item.price * (1 - Math.min(0.6, priceDiscountOf(stats) + extraDiscount))));
}

export function isStatId(v: unknown): v is StatId {
  return typeof v === "string" && (STAT_IDS as readonly string[]).includes(v);
}
