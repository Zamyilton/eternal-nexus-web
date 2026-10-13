// Monsters of the Terra dungeon, floors 1–100.
//
// Canon (docs/canon.md → Types of Monsters, Dungeon System) gives the monster
// *types* and where each lives; it names no individual monsters, bosses (other
// than the floor 10 Warden, CLAUDE.md) or numbers. Every name, role and stat
// below is a placeholder (docs/decisions.md). floors.ts assigns each type to a
// stretch of floors.
//
// Looks: all monsters are built from the KayKit Skeletons pack (four bodies,
// their weapons). Undead use it as it is; the other types are re-tinted and
// re-scaled stand-ins until models made for them exist (decisions.md lists each
// one). `look` is the only thing to change when real models arrive.

import { WILD_MONSTERS } from "../wilds/monsters";
import { TRIAL_MONSTERS } from "./trialMonsters";

export type CanonMonsterType = "Undead" | "Spirits" | "Constructs" | "Elementals" | "Monstrosities" | "Giants" | "Demons" | "Beasts" | "Dragons";

/**
 * How a monster fights (sim.ts):
 *  chaser   runs at the nearest Legend and hits on contact
 *  ranged   keeps its distance and fires one telegraphed shot
 *  archer   keeps its distance and fires a telegraphed fan of shots
 *  caster   keeps its distance and drops a telegraphed blast where a Legend stands
 *  heavy    slow; telegraphed slam or charge
 *  exploder runs in, telegraphs, and blows itself up
 *  summoner keeps its distance and raises others
 *  anchor   doesn't move; shields its boss while it stands
 *  boss     a floor guardian with its own script (bosses.ts in the server)
 */
export type MonsterAi = "chaser" | "ranged" | "archer" | "caster" | "heavy" | "exploder" | "summoner" | "anchor" | "boss";

export type SkeletonBody = "warrior" | "mage" | "minion" | "rogue";
export type SkeletonGear =
  | "axe"
  | "blade"
  | "crossbow"
  | "staff"
  | "shield_large_a"
  | "shield_large_b"
  | "shield_small_a"
  | "shield_small_b";

export interface MonsterLook {
  /**
   * A KayKit skeleton body, a glowing crystal (anchors), a creature model
   * (wilds/creatures.json), or a trainer's echo (a see-through copy of a Denizen).
   */
  body: SkeletonBody | "crystal" | "creature" | "echo";
  /** Echoes: the Denizen (economy.ts NpcId) whose look it copies. */
  echo?: string;
  /** Creatures: which model in creatures.glb (or "dragon": dragon.glb). */
  creature?: string;
  /** Right hand first, then left. */
  gear: SkeletonGear[];
  /** Size relative to a Legend. */
  scale: number;
  /** Body tint and glow (hex), and opacity for ghostly monsters. */
  tint: string;
  glow: string;
  opacity: number;
}

/** Lingering ground hazard (fire, poison…) some attacks leave behind. */
export interface PoolSpec {
  radius: number;
  /** Damage per second at floor 1 (scaled by depth like other damage). */
  dps: number;
  seconds: number;
}

export interface MonsterDef {
  kind: string;
  name: string;
  canonType: CanonMonsterType;
  ai: MonsterAi;
  /** Base HP at floor 1; deeper floors scale it (floors.ts). Bosses and anchors: their HP as given. */
  hp: number;
  /** Metres per second. */
  speed: number;
  /** Body radius, metres. */
  radius: number;
  /** Damage of its contact or attack, at floor 1. */
  damage: number;
  /** Nexium it drops on death, at floor 1 (scaled by depth and tier). */
  nexium: number;
  look: MonsterLook;
  /** Seconds between attacks (ranged, archer, caster, summoner, anchor). */
  cooldown?: number;
  /** Shots in an archer's fan, and the fan's width (radians). */
  shots?: number;
  spread?: number;
  /** Caster and exploder blast radius, metres. */
  blast?: number;
  /** What a summoner raises (and how many at a time). */
  summons?: string;
  summonCount?: number;
  /** A pool left by its blast (casters, exploders) or slam (heavies). */
  pool?: PoolSpec;
  placeholder: true;
}

const BONE = "#E9E2D0";
const look = (body: MonsterLook["body"], gear: SkeletonGear[], scale: number, tint: string, glow: string, opacity = 1): MonsterLook => ({
  body,
  gear,
  scale,
  tint,
  glow,
  opacity,
});

function m(d: Omit<MonsterDef, "placeholder">): MonsterDef {
  return { ...d, placeholder: true };
}

const LIST: MonsterDef[] = [
  /* ---------- Floors 1–10: the First Gate (Spirits, Constructs) ---------- */
  m({
    kind: "shade",
    name: "Gate Shade",
    canonType: "Spirits",
    ai: "chaser",
    hp: 30,
    speed: 3.1,
    radius: 0.45,
    damage: 7,
    nexium: 2,
    look: look("minion", [], 0.95, "#C9B8FF", "#6A45FF", 0.72),
  }),
  m({
    kind: "sentinel",
    name: "Rune Sentinel",
    canonType: "Constructs",
    ai: "ranged",
    hp: 44,
    speed: 2.0,
    radius: 0.5,
    damage: 9,
    nexium: 3,
    cooldown: 2.4,
    look: look("mage", ["staff"], 1.05, "#B9AE9A", "#5A4210"),
  }),
  m({
    kind: "brute",
    name: "Rubble Brute",
    canonType: "Constructs",
    ai: "heavy",
    hp: 130,
    speed: 1.8,
    radius: 0.8,
    damage: 20,
    nexium: 8,
    look: look("warrior", ["axe", "shield_large_a"], 1.45, "#8F8475", "#4A1C0E"),
  }),
  m({
    kind: "warden",
    name: "Warden of the First Gate",
    canonType: "Constructs",
    ai: "boss",
    hp: 900,
    speed: 1.6,
    radius: 1.3,
    damage: 18,
    nexium: 100,
    look: look("warrior", ["blade", "shield_large_b"], 2.5, "#C9B48A", "#6B4A0E"),
  }),

  /* ---------- Floors 11–20: the Ossuary (Undead) ---------- */
  m({
    kind: "thrall",
    name: "Bone Thrall",
    canonType: "Undead",
    ai: "chaser",
    hp: 34,
    speed: 2.9,
    radius: 0.45,
    damage: 8,
    nexium: 2,
    look: look("minion", ["axe"], 1, BONE, "#3A3020"),
  }),
  m({
    kind: "bone-archer",
    name: "Bone Archer",
    canonType: "Undead",
    ai: "archer",
    hp: 40,
    speed: 2.1,
    radius: 0.45,
    damage: 6,
    nexium: 3,
    cooldown: 3.2,
    shots: 3,
    spread: 0.32,
    look: look("rogue", ["crossbow"], 1, BONE, "#3A3020"),
  }),
  m({
    kind: "grave-knight",
    name: "Grave Knight",
    canonType: "Undead",
    ai: "heavy",
    hp: 150,
    speed: 1.7,
    radius: 0.75,
    damage: 18,
    nexium: 8,
    look: look("warrior", ["axe", "shield_small_a"], 1.35, BONE, "#2A2430"),
  }),
  m({
    kind: "bone-caller",
    name: "Bone Caller",
    canonType: "Undead",
    ai: "summoner",
    hp: 60,
    speed: 1.9,
    radius: 0.5,
    damage: 6,
    nexium: 5,
    cooldown: 7,
    summons: "thrall",
    summonCount: 2,
    look: look("mage", ["staff"], 1, BONE, "#40306A"),
  }),
  m({
    kind: "bone-marshal",
    name: "The Bone Marshal",
    canonType: "Undead",
    ai: "boss",
    hp: 1500,
    speed: 1.8,
    radius: 1.25,
    damage: 20,
    nexium: 140,
    look: look("warrior", ["blade", "shield_large_a"], 2.4, "#F2EBDA", "#5A2A1A"),
  }),

  /* ---------- Floors 21–30: the Hollow Field (Spirits) ---------- */
  m({
    kind: "wraith",
    name: "Field Wraith",
    canonType: "Spirits",
    ai: "chaser",
    hp: 30,
    speed: 3.6,
    radius: 0.45,
    damage: 9,
    nexium: 3,
    look: look("minion", ["blade"], 1, "#A8F0FF", "#2BB6D9", 0.62),
  }),
  m({
    kind: "wailer",
    name: "Wailing Shade",
    canonType: "Spirits",
    ai: "caster",
    hp: 45,
    speed: 2.0,
    radius: 0.5,
    damage: 10,
    nexium: 4,
    cooldown: 3,
    blast: 1.6,
    look: look("mage", ["staff"], 1, "#C8F4FF", "#2BB6D9", 0.66),
  }),
  m({
    kind: "wisp",
    name: "Grave Wisp",
    canonType: "Spirits",
    ai: "exploder",
    hp: 20,
    speed: 4.0,
    radius: 0.4,
    damage: 22,
    nexium: 3,
    blast: 2.0,
    look: look("minion", [], 0.7, "#E0FFFF", "#7FF8FF", 0.55),
  }),
  m({
    kind: "revenant",
    name: "Revenant",
    canonType: "Spirits",
    ai: "heavy",
    hp: 160,
    speed: 1.9,
    radius: 0.75,
    damage: 20,
    nexium: 9,
    look: look("warrior", ["blade"], 1.35, "#B6E8F5", "#2B8CB0", 0.7),
  }),
  m({
    kind: "weeping-herald",
    name: "The Weeping Herald",
    canonType: "Spirits",
    ai: "boss",
    hp: 1900,
    speed: 2.0,
    radius: 1.15,
    damage: 20,
    nexium: 170,
    look: look("mage", ["staff"], 2.3, "#D8F8FF", "#40C8F0", 0.7),
  }),

  /* ---------- Floors 31–40: the Architect's Workshop (Constructs) ---------- */
  m({
    kind: "clockwork",
    name: "Clockwork Thrall",
    canonType: "Constructs",
    ai: "chaser",
    hp: 40,
    speed: 3.0,
    radius: 0.5,
    damage: 9,
    nexium: 3,
    look: look("minion", ["blade"], 1.05, "#C99A5A", "#6B3A0E"),
  }),
  m({
    kind: "spark-mine",
    name: "Spark Mine",
    canonType: "Constructs",
    ai: "exploder",
    hp: 26,
    speed: 3.4,
    radius: 0.4,
    damage: 24,
    nexium: 3,
    blast: 2.1,
    look: look("minion", [], 0.7, "#E8C46A", "#FFD24A"),
  }),
  m({
    kind: "iron-colossus",
    name: "Iron Colossus",
    canonType: "Constructs",
    ai: "heavy",
    hp: 200,
    speed: 1.5,
    radius: 0.9,
    damage: 24,
    nexium: 10,
    look: look("warrior", ["axe", "shield_large_b"], 1.6, "#8A93A0", "#2A3A5A"),
  }),
  m({
    kind: "forge-engine",
    name: "The Forge Engine",
    canonType: "Constructs",
    ai: "boss",
    hp: 2600,
    speed: 1.2,
    radius: 1.5,
    damage: 22,
    nexium: 200,
    look: look("warrior", ["axe", "shield_large_b"], 2.9, "#A8783A", "#FF8A3D"),
  }),

  /* ---------- Floors 41–50: the Ley Wells (Elementals) ---------- */
  m({
    kind: "ember",
    name: "Ember Wisp",
    canonType: "Elementals",
    ai: "exploder",
    hp: 28,
    speed: 3.8,
    radius: 0.45,
    damage: 26,
    nexium: 3,
    blast: 2.0,
    pool: { radius: 1.6, dps: 8, seconds: 5 },
    look: look("minion", [], 0.8, "#FFB070", "#FF5A1A", 0.85),
  }),
  m({
    kind: "frost-caller",
    name: "Frost Caller",
    canonType: "Elementals",
    ai: "caster",
    hp: 55,
    speed: 2.0,
    radius: 0.5,
    damage: 12,
    nexium: 5,
    cooldown: 2.8,
    blast: 1.8,
    look: look("mage", ["staff"], 1.05, "#BFE6FF", "#3A8CFF"),
  }),
  m({
    kind: "storm-lancer",
    name: "Storm Lancer",
    canonType: "Elementals",
    ai: "archer",
    hp: 50,
    speed: 2.3,
    radius: 0.5,
    damage: 9,
    nexium: 4,
    cooldown: 2.4,
    shots: 5,
    spread: 0.6,
    look: look("rogue", ["crossbow"], 1, "#E8E0FF", "#A98BFF"),
  }),
  m({
    kind: "magma-brute",
    name: "Magma Brute",
    canonType: "Elementals",
    ai: "heavy",
    hp: 190,
    speed: 1.7,
    radius: 0.85,
    damage: 24,
    nexium: 10,
    pool: { radius: 2.0, dps: 10, seconds: 5 },
    look: look("warrior", ["axe"], 1.55, "#B05A30", "#FF5A1A"),
  }),
  m({
    kind: "storm-conduit",
    name: "The Storm Conduit",
    canonType: "Elementals",
    ai: "boss",
    hp: 3000,
    speed: 2.0,
    radius: 1.2,
    damage: 22,
    nexium: 240,
    look: look("mage", ["staff"], 2.5, "#D6CCFF", "#8A6BFF"),
  }),

  /* ---------- Floors 51–60: the Vivisectory (Monstrosities) ---------- */
  m({
    kind: "stitched",
    name: "Stitched Horror",
    canonType: "Monstrosities",
    ai: "chaser",
    hp: 50,
    speed: 3.2,
    radius: 0.55,
    damage: 12,
    nexium: 4,
    look: look("minion", ["axe"], 1.15, "#A7B98A", "#3A5A1A"),
  }),
  m({
    kind: "spawnling",
    name: "Spawnling",
    canonType: "Monstrosities",
    ai: "chaser",
    hp: 16,
    speed: 4.0,
    radius: 0.35,
    damage: 6,
    nexium: 1,
    look: look("minion", [], 0.6, "#B8D08A", "#5A8A1A"),
  }),
  m({
    kind: "bile-spitter",
    name: "Bile Spitter",
    canonType: "Monstrosities",
    ai: "caster",
    hp: 55,
    speed: 2.2,
    radius: 0.5,
    damage: 11,
    nexium: 5,
    cooldown: 3,
    blast: 1.6,
    pool: { radius: 1.5, dps: 9, seconds: 6 },
    look: look("rogue", [], 1.05, "#9CC46A", "#7CF23A"),
  }),
  m({
    kind: "abomination",
    name: "Abomination",
    canonType: "Monstrosities",
    ai: "heavy",
    hp: 260,
    speed: 1.6,
    radius: 1.0,
    damage: 28,
    nexium: 12,
    look: look("warrior", ["axe", "axe"], 1.85, "#8FA070", "#3A4A1A"),
  }),
  m({
    kind: "brood-mother",
    name: "Brood Mother",
    canonType: "Monstrosities",
    ai: "summoner",
    hp: 90,
    speed: 1.6,
    radius: 0.6,
    damage: 8,
    nexium: 7,
    cooldown: 6,
    summons: "spawnling",
    summonCount: 3,
    look: look("mage", [], 1.2, "#A8C080", "#7CF23A"),
  }),
  m({
    kind: "the-grafted",
    name: "The Grafted",
    canonType: "Monstrosities",
    ai: "boss",
    hp: 3400,
    speed: 2.6,
    radius: 1.2,
    damage: 26,
    nexium: 280,
    look: look("rogue", ["blade", "axe"], 2.4, "#9CB070", "#7CF23A"),
  }),
  m({
    kind: "graft-spawn",
    name: "Graft-Spawn",
    canonType: "Monstrosities",
    ai: "heavy",
    hp: 600,
    speed: 2.4,
    radius: 0.85,
    damage: 22,
    nexium: 20,
    look: look("rogue", ["blade"], 1.5, "#9CB070", "#7CF23A"),
  }),

  /* ---------- Floors 61–70: the Titan's Stair (Giants) ---------- */
  m({
    kind: "hill-runt",
    name: "Hill Runt",
    canonType: "Giants",
    ai: "chaser",
    hp: 90,
    speed: 2.8,
    radius: 0.7,
    damage: 16,
    nexium: 6,
    look: look("minion", ["axe"], 1.45, "#B89A78", "#4A3020"),
  }),
  m({
    kind: "rock-hurler",
    name: "Rock Hurler",
    canonType: "Giants",
    ai: "caster",
    hp: 120,
    speed: 1.6,
    radius: 0.9,
    damage: 22,
    nexium: 10,
    cooldown: 3.2,
    blast: 2.2,
    look: look("rogue", [], 1.7, "#A88A68", "#4A3020"),
  }),
  m({
    kind: "giantkin",
    name: "Giantkin Brute",
    canonType: "Giants",
    ai: "heavy",
    hp: 300,
    speed: 1.7,
    radius: 1.1,
    damage: 30,
    nexium: 13,
    look: look("warrior", ["axe", "shield_large_a"], 2.0, "#A08060", "#3A2010"),
  }),
  m({
    kind: "titan",
    name: "The Titan of the Stair",
    canonType: "Giants",
    ai: "boss",
    hp: 4200,
    speed: 1.4,
    radius: 1.8,
    damage: 30,
    nexium: 320,
    look: look("warrior", ["axe", "shield_large_b"], 3.4, "#B08A60", "#5A3010"),
  }),

  /* ---------- Floors 71–80: the Thin Veil (Demons) ---------- */
  m({
    kind: "imp",
    name: "Veil Imp",
    canonType: "Demons",
    ai: "chaser",
    hp: 40,
    speed: 3.6,
    radius: 0.4,
    damage: 12,
    nexium: 4,
    look: look("minion", ["blade"], 0.8, "#E87060", "#E5484D"),
  }),
  m({
    kind: "hellcaller",
    name: "Hellcaller",
    canonType: "Demons",
    ai: "caster",
    hp: 70,
    speed: 2.0,
    radius: 0.5,
    damage: 16,
    nexium: 7,
    cooldown: 2.8,
    blast: 1.8,
    pool: { radius: 1.6, dps: 12, seconds: 5 },
    look: look("mage", ["staff"], 1.05, "#D0584A", "#FF5A1A"),
  }),
  m({
    kind: "veil-brute",
    name: "Veil Brute",
    canonType: "Demons",
    ai: "heavy",
    hp: 280,
    speed: 1.9,
    radius: 0.95,
    damage: 30,
    nexium: 13,
    look: look("warrior", ["axe", "blade"], 1.7, "#B04038", "#E5484D"),
  }),
  m({
    kind: "veil-summoner",
    name: "Veil Summoner",
    canonType: "Demons",
    ai: "summoner",
    hp: 90,
    speed: 1.8,
    radius: 0.55,
    damage: 10,
    nexium: 8,
    cooldown: 6,
    summons: "imp",
    summonCount: 2,
    look: look("rogue", ["staff"], 1.05, "#A03838", "#FF5A1A"),
  }),
  m({
    kind: "veil-render",
    name: "The Veil Render",
    canonType: "Demons",
    ai: "boss",
    hp: 4800,
    speed: 2.2,
    radius: 1.3,
    damage: 32,
    nexium: 360,
    look: look("warrior", ["blade", "blade"], 2.6, "#C8483A", "#FF3A1A"),
  }),

  /* ---------- Floors 81–90: the Last Crypt (Undead lords) ---------- */
  m({
    kind: "death-knight",
    name: "Death Knight",
    canonType: "Undead",
    ai: "heavy",
    hp: 320,
    speed: 2.0,
    radius: 0.85,
    damage: 32,
    nexium: 14,
    look: look("warrior", ["blade", "shield_large_b"], 1.5, "#6A6278", "#A98BFF"),
  }),
  m({
    kind: "lich-adept",
    name: "Lich Adept",
    canonType: "Undead",
    ai: "caster",
    hp: 90,
    speed: 2.0,
    radius: 0.5,
    damage: 18,
    nexium: 8,
    cooldown: 2.6,
    blast: 1.9,
    look: look("mage", ["staff"], 1.05, "#9A90B0", "#A98BFF"),
  }),
  m({
    kind: "crypt-stalker",
    name: "Crypt Stalker",
    canonType: "Undead",
    ai: "archer",
    hp: 80,
    speed: 2.6,
    radius: 0.45,
    damage: 14,
    nexium: 7,
    cooldown: 2.2,
    shots: 3,
    spread: 0.28,
    look: look("rogue", ["crossbow"], 1, "#8A8298", "#A98BFF"),
  }),
  m({
    kind: "phylactery",
    name: "Phylactery",
    canonType: "Undead",
    ai: "anchor",
    hp: 700,
    speed: 0,
    radius: 0.6,
    damage: 12,
    nexium: 10,
    cooldown: 5,
    look: look("crystal", [], 1, "#C9B8FF", "#A98BFF", 0.85),
  }),
  m({
    kind: "lich-sovereign",
    name: "The Lich Sovereign",
    canonType: "Undead",
    ai: "boss",
    hp: 5600,
    speed: 1.8,
    radius: 1.25,
    damage: 34,
    nexium: 420,
    look: look("mage", ["staff"], 2.6, "#7A7090", "#C9B8FF"),
  }),
  /* Floor 100: the final trial. This is NOT the Architect himself. */
  m({
    kind: "nexus-arbiter",
    name: "The Nexus Arbiter",
    canonType: "Constructs",
    ai: "boss",
    hp: 9000,
    speed: 2.5,
    radius: 1.9,
    damage: 65,
    nexium: 1700,
    look: look("warrior", ["blade", "shield_large_b"], 3.65, "#1C0A35", "#B77BFF"),
  }),
];

export type MonsterKind = string;

export const MONSTERS: Record<string, MonsterDef> = Object.fromEntries([...LIST, ...WILD_MONSTERS, ...TRIAL_MONSTERS].map((d) => [d.kind, d]));

export function monsterDef(kind: string): MonsterDef {
  return MONSTERS[kind] ?? MONSTERS.shade!;
}
