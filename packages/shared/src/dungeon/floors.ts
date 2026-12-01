// The Terra dungeon: 100 floors (CLAUDE.md), canon difficulty tiers by floor,
// a boss every 10 floors, checkpoints on boss floors, and the sealed door on
// floor 100 (canon). Each stretch of ten floors belongs to one or two canon
// monster types, so every band has its own identity.
//
// Wave make-up, scaling and reward amounts are placeholders (docs/decisions.md).
// Floors 1–10 keep their hand-made waves from Phase 3a.

import { growthRatios } from "../growth/balance";
import { MONSTERS, type CanonMonsterType, type MonsterKind } from "./monsters";
import { NIGHT_BONUS } from "../world/sky";

export const DUNGEON_FLOORS = 100;
/** Floors playable in this build. */
export const BUILT_FLOORS = 100;
/** The deepest floor: the Architect's sealed door (canon). */
export const SEALED_FLOOR = 100;

export type DungeonTier = "Common" | "Rare" | "Elite" | "Legendary";

/** Canon tiers by floor band (CLAUDE.md): 1–25 Common, 26–50 Rare, 51–75 Elite, 76–100 Legendary. */
export function tierOf(floor: number): DungeonTier {
  if (floor <= 25) return "Common";
  if (floor <= 50) return "Rare";
  if (floor <= 75) return "Elite";
  return "Legendary";
}

export const TIER_INDEX: Record<DungeonTier, number> = { Common: 0, Rare: 1, Elite: 2, Legendary: 3 };

export const isBossFloor = (floor: number) => floor % 10 === 0 && floor < SEALED_FLOOR;
/** Every tenth floor is a checkpoint: arriving banks the run and saves the floor. */
export const isCheckpointFloor = (floor: number) => floor % 10 === 0;

/** Floors a Legend may start a run on: floor 1, or any checkpoint they've reached. */
export function allowedStartFloors(checkpointFloor: number): number[] {
  const floors = [1];
  for (let f = 10; f <= Math.min(checkpointFloor, BUILT_FLOORS); f += 10) floors.push(f);
  return floors;
}

/* ---------- Bands: each stretch of floors and its monsters ---------- */

/** Look of a band's floors (lighting, torches, banners); read by the 3D and 2D views. */
export interface BandTheme {
  /** Hemisphere light sky/ground colours and the key light. */
  sky: string;
  ground: string;
  sun: string;
  /** Fog and background. */
  fog: string;
  /** Torch flame colour. */
  torch: string;
  /** Banner model on the walls (dungeon.glb). */
  banner: string;
  /** 2D view floor colour. */
  floor2d: string;
}

export interface DungeonBand {
  /** First and last floor. */
  from: number;
  to: number;
  /** Placeholder name for the stretch (canon names none). */
  name: string;
  canonTypes: CanonMonsterType[];
  /** Monster kinds that appear on its ordinary floors, with how often. */
  roster: Array<[MonsterKind, number]>;
  /** The guardian of its last floor (null: floor 100, the sealed door). */
  boss: MonsterKind | null;
  theme: BandTheme;
  /** Banner subtitles for its floors (placeholder flavour, not canon). */
  intros: string[];
}

export const BANDS: DungeonBand[] = [
  {
    from: 1,
    to: 10,
    name: "The First Gate",
    canonTypes: ["Spirits", "Constructs"],
    roster: [
      ["shade", 3],
      ["sentinel", 2],
      ["brute", 1],
    ],
    boss: "warden",
    theme: {
      sky: "#B8A6E8",
      ground: "#3A2C3E",
      sun: "#FFD9A8",
      fog: "#0E0B1A",
      torch: "#FFB070",
      banner: "banner_patternA_red",
      floor2d: "#211A35",
    },
    intros: [],
  },
  {
    from: 11,
    to: 20,
    name: "The Ossuary",
    canonTypes: ["Undead"],
    roster: [
      ["thrall", 4],
      ["bone-archer", 2],
      ["grave-knight", 1],
      ["bone-caller", 1],
    ],
    boss: "bone-marshal",
    theme: {
      sky: "#C8BFA8",
      ground: "#2E2A24",
      sun: "#FFE6B8",
      fog: "#120F0C",
      torch: "#FFC27A",
      banner: "banner_shield_brown",
      floor2d: "#262016",
    },
    intros: ["Bones line the walls", "Something rattles in the dark", "The dead keep their posts", "Arrows from the shadows"],
  },
  {
    from: 21,
    to: 30,
    name: "The Hollow Field",
    canonTypes: ["Spirits"],
    roster: [
      ["wraith", 4],
      ["wailer", 2],
      ["wisp", 2],
      ["revenant", 1],
    ],
    boss: "weeping-herald",
    theme: {
      sky: "#9FD8F0",
      ground: "#1A2A38",
      sun: "#CFF4FF",
      fog: "#081420",
      torch: "#7FE8FF",
      banner: "banner_patternB_blue",
      floor2d: "#14222E",
    },
    intros: ["An old battle never ended here", "The veil is thin", "Cold voices drift between the pillars", "Lights that aren't torches"],
  },
  {
    from: 31,
    to: 40,
    name: "The Architect's Workshop",
    canonTypes: ["Constructs"],
    roster: [
      ["clockwork", 4],
      ["sentinel", 2],
      ["spark-mine", 2],
      ["iron-colossus", 1],
    ],
    boss: "forge-engine",
    theme: {
      sky: "#E8C890",
      ground: "#3A2A1A",
      sun: "#FFD9A0",
      fog: "#140C06",
      torch: "#FFB04A",
      banner: "banner_thin_yellow",
      floor2d: "#2A1E12",
    },
    intros: ["Gears turn somewhere below", "Unfinished things wake up", "The workbenches are still warm", "Sparks in the dark"],
  },
  {
    from: 41,
    to: 50,
    name: "The Ley Wells",
    canonTypes: ["Elementals"],
    roster: [
      ["ember", 3],
      ["frost-caller", 2],
      ["storm-lancer", 2],
      ["magma-brute", 1],
    ],
    boss: "storm-conduit",
    theme: {
      sky: "#C0A8FF",
      ground: "#2A1830",
      sun: "#FFC890",
      fog: "#100818",
      torch: "#C9B8FF",
      banner: "banner_white",
      floor2d: "#221630",
    },
    intros: ["The mana here is thick enough to taste", "Fire and frost, side by side", "The air crackles", "Raw power pools on the floor"],
  },
  {
    from: 51,
    to: 60,
    name: "The Vivisectory",
    canonTypes: ["Monstrosities"],
    roster: [
      ["stitched", 4],
      ["bile-spitter", 2],
      ["brood-mother", 1],
      ["abomination", 1],
    ],
    boss: "the-grafted",
    theme: {
      sky: "#A8C890",
      ground: "#1A2614",
      sun: "#D8F0A8",
      fog: "#081006",
      torch: "#9CF25A",
      banner: "banner_patternC_green",
      floor2d: "#18220F",
    },
    intros: ["Someone experimented here", "The tables are not empty", "It smells of bile and old magic", "Something was stitched together"],
  },
  {
    from: 61,
    to: 70,
    name: "The Titan's Stair",
    canonTypes: ["Giants"],
    roster: [
      ["hill-runt", 3],
      ["rock-hurler", 2],
      ["giantkin", 2],
    ],
    boss: "titan",
    theme: {
      sky: "#C8B8A0",
      ground: "#2A2018",
      sun: "#FFE0B0",
      fog: "#0E0A08",
      torch: "#FFA860",
      banner: "banner_shield_brown",
      floor2d: "#241C14",
    },
    intros: [
      "The steps are too big for anyone you know",
      "The ceiling shakes with footsteps",
      "Boulders, thrown not fallen",
      "Giants once lived here",
    ],
  },
  {
    from: 71,
    to: 80,
    name: "The Thin Veil",
    canonTypes: ["Demons"],
    roster: [
      ["imp", 4],
      ["hellcaller", 2],
      ["veil-summoner", 1],
      ["veil-brute", 1],
    ],
    boss: "veil-render",
    theme: {
      sky: "#E89080",
      ground: "#300C0C",
      sun: "#FF9A6A",
      fog: "#140404",
      torch: "#FF5A3A",
      banner: "banner_triple_red",
      floor2d: "#2A0E0E",
    },
    intros: ["The walls between worlds wear thin", "Heat with no fire", "Something claws from the other side", "The floor glows red"],
  },
  {
    from: 81,
    to: 90,
    name: "The Last Crypt",
    canonTypes: ["Undead"],
    roster: [
      ["death-knight", 2],
      ["lich-adept", 2],
      ["crypt-stalker", 2],
      ["thrall", 3],
    ],
    boss: "lich-sovereign",
    theme: {
      sky: "#9A90C8",
      ground: "#14101E",
      sun: "#C9B8FF",
      fog: "#06040C",
      torch: "#A98BFF",
      banner: "banner_patternB_blue",
      floor2d: "#151024",
    },
    intros: ["The oldest dead keep the deepest halls", "Crowned bones", "Death here has rules", "No Legend's footprints this deep"],
  },
  {
    from: 91,
    to: 100,
    name: "The Remnant Deep",
    canonTypes: ["Undead", "Spirits", "Constructs", "Elementals", "Monstrosities", "Giants", "Demons"],
    roster: [
      ["revenant", 2],
      ["magma-brute", 1],
      ["abomination", 1],
      ["giantkin", 1],
      ["hellcaller", 2],
      ["lich-adept", 2],
      ["wraith", 3],
      ["storm-lancer", 2],
      ["death-knight", 1],
    ],
    boss: null,
    theme: {
      sky: "#B0A0D8",
      ground: "#0C0A14",
      sun: "#E8C46A",
      fog: "#04030A",
      torch: "#E8C46A",
      banner: "banner_white",
      floor2d: "#0F0C1A",
    },
    intros: ["Mana behaves strangely here", "Everything you've fought, waiting", "The dungeon is watching", "Close to the bottom now"],
  },
];

export function bandOf(floor: number): DungeonBand {
  return BANDS.find((b) => floor >= b.from && floor <= b.to) ?? BANDS[0]!;
}

/* ---------- Scaling ---------- */

// Monsters scale with the Legend each floor is tuned for (growth/balance.ts:
// the expected level and gear at that depth), times a gentle difficulty ramp
// so deeper floors stay harder even for a Legend who keeps pace. Past floor
// 50 the waves themselves get much denser (three waves, more shooters, traps),
// so the per-monster numbers ease off there to keep fights the same length.
// Tuned with the scripted Legend (apps/server/src/balance.test.ts). Placeholders.
const TIER_HP = [1, 1.08, 1.15, 1.25];
const TIER_DAMAGE = [1, 1.05, 1.1, 1.18];
const TIER_REWARD = [1, 1.25, 1.6, 2];
/** The floor 10 Warden's HP: deeper bosses' HP entries are compressed towards it (see bossHpScaleFor). */
const REFERENCE_BOSS_HP = 900;

const tierIndex = (floor: number) => TIER_INDEX[tierOf(floor)];
/** Past floor 50 the waves get denser; per-monster numbers rise more slowly to make up for it. */
const deepRelief = (floor: number, perFloor: number) => Math.pow(1 - perFloor, Math.max(0, floor - 50));

const rawHpScale = (floor: number) =>
  growthRatios(floor).hp * (1 + (floor - 1) * 0.006) * deepRelief(floor, 0.01) * TIER_HP[tierIndex(floor)]!;
const rawDamageScale = (floor: number) => growthRatios(floor).damage * deepRelief(floor, 0.015) * TIER_DAMAGE[tierIndex(floor)]!;

/** Never lower than the floor above it (a little higher, in fact): deeper is always at least as hard. */
function rising(cache: number[], raw: (floor: number) => number, floor: number): number {
  for (let f = cache.length; f <= floor; f++) cache[f] = f <= 1 ? raw(1) : Math.max(raw(f), cache[f - 1]! * 1.002);
  return cache[floor]!;
}
const hpCache: number[] = [];
const damageCache: number[] = [];

/** Monster HP multiplier for a floor (floor 1 = 1). */
export function hpScaleFor(floor: number): number {
  return rising(hpCache, rawHpScale, Math.max(1, floor));
}

/** Monster damage multiplier for a floor (floor 1 = 1). Bosses use it too. */
export function damageScaleFor(floor: number): number {
  return rising(damageCache, rawDamageScale, Math.max(1, floor));
}

/**
 * A boss's HP multiplier. Boss entries rise from 900 (Warden) to several
 * thousand; at matched strength that would make deep fights drag, so the
 * entry is compressed towards the Warden's ((900 / entry)^0.75), then
 * scales like every other monster.
 */
export function bossHpScaleFor(floor: number, entryHp: number): number {
  return (
    growthRatios(floor).hp *
    Math.pow(REFERENCE_BOSS_HP / Math.max(1, entryHp), 0.75) *
    (1 + (floor - 10) * 0.002) *
    TIER_HP[tierIndex(floor)]!
  );
}

/** Nexium multiplier for drops, chests and clears. Floors 1–10 match Phase 3a. */
export function rewardScaleFor(floor: number): number {
  if (floor <= 10) return 1;
  return (1 + (floor - 10) * 0.04) * TIER_REWARD[tierIndex(floor)]!;
}

/* ---------- Floor plans ---------- */

export interface FloorPlan {
  floor: number;
  tier: DungeonTier;
  band: DungeonBand;
  boss: MonsterKind | null;
  /** The sealed door (floor 100): no monsters, no way on. */
  sealed: boolean;
  /** Each wave spawns once the previous one is cleared. */
  waves: Array<Partial<Record<MonsterKind, number>>>;
  /** Monster HP and damage multipliers for this depth. */
  hpScale: number;
  /** The boss's HP multiplier (bossHpScaleFor), 1 on floors without one. */
  bossHpScale: number;
  damageScale: number;
  /** Multiplier on monster Nexium drops. */
  rewardScale: number;
  /** Nexium for clearing the floor, and in the chest that appears when it's cleared. */
  clearNexium: number;
  chestNexium: number;
  /** Bonus Nexium for a boss's killing blow (canon's "bonus drop roll", fixed until loot tables exist). */
  killingBlowBonus: number;
  /** Banner subtitle. */
  intro: string;
  /** Floor traps (spike tiles) per tier: how many, and seconds between springs (0 = none). Canon: deeper floors have deadlier traps. */
  traps: { count: number; every: number };
}

const WAVES: Record<number, FloorPlan["waves"]> = {
  1: [{ shade: 4 }],
  2: [{ shade: 4 }, { shade: 2, sentinel: 1 }],
  3: [{ shade: 3, sentinel: 2 }],
  4: [{ shade: 3 }, { brute: 1, shade: 2 }],
  5: [{ shade: 4, sentinel: 2 }, { brute: 1 }],
  6: [{ shade: 5 }, { sentinel: 2, brute: 1 }],
  7: [
    { shade: 4, sentinel: 2 },
    { shade: 3, sentinel: 2 },
  ],
  8: [{ brute: 2 }, { shade: 4, sentinel: 1 }],
  9: [
    { shade: 5, sentinel: 2 },
    { brute: 2, shade: 2 },
  ],
  10: [],
};

const INTROS: Record<number, string> = {
  1: "Shades stir in the dark",
  2: "Something watches from the far wall",
  3: "Sentinels guard the way down",
  4: "Something heavy approaches",
  5: "The stone remembers intruders",
  6: "Hold the line",
  7: "The walls are full of eyes",
  8: "The ground shakes",
  9: "The gate is close",
};

/** How much of a wave's budget each fighting style costs. */
const COST: Record<string, number> = { chaser: 1, exploder: 1, ranged: 1.5, archer: 1.5, caster: 1.5, summoner: 2.5, heavy: 3 };

function rng(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Seeded waves for floors 11–99: more and stronger monsters deeper, more waves in higher tiers. */
function generatedWaves(floor: number, band: DungeonBand): FloorPlan["waves"] {
  const rand = rng(floor * 131 + 7);
  const tier = TIER_INDEX[tierOf(floor)];
  const waveCount = [2, 2, 3, 3][tier]! + (tier === 1 && floor % 2 === 0 ? 1 : 0);
  const inBand = floor - band.from; // 0 for a band's first floor
  const total = band.roster.reduce((n, [, w]) => n + w, 0);
  const pick = () => {
    let r = rand() * total;
    for (const [kind, w] of band.roster) if ((r -= w) <= 0) return kind;
    return band.roster[0]![0];
  };
  const waves: FloorPlan["waves"] = [];
  for (let w = 0; w < waveCount; w++) {
    // Budget grows through the band and with depth; capped so phones never draw a crowd.
    let budget = Math.min(10, 4 + inBand * 0.4 + tier * 0.8 + w * 0.6);
    const wave: Partial<Record<MonsterKind, number>> = {};
    let count = 0;
    // At most 3 shooters (ranged, archers, casters) and 2 summoners in a wave, so it can't become a bullet wall.
    let shooters = 0;
    let summoners = 0;
    for (let tries = 0; budget > 0.9 && count < 9 && tries < 40; tries++) {
      const kind = pick();
      const ai = MONSTERS[kind]?.ai ?? "chaser";
      const cost = COST[ai] ?? 1;
      if (cost > budget + 0.5) continue;
      const shooter = ai === "ranged" || ai === "archer" || ai === "caster";
      if ((shooter && shooters >= 3) || (ai === "summoner" && summoners >= 2)) continue;
      if (shooter) shooters++;
      if (ai === "summoner") summoners++;
      wave[kind] = (wave[kind] ?? 0) + 1;
      budget -= cost;
      count++;
    }
    waves.push(wave);
  }
  return waves;
}

export function floorPlan(floor: number): FloorPlan {
  if (floor < 1 || floor > BUILT_FLOORS) throw new Error(`Floor ${floor} isn't built yet`);
  const band = bandOf(floor);
  const tier = tierOf(floor);
  const t = TIER_INDEX[tier];
  const boss = isBossFloor(floor) ? band.boss : null;
  const sealed = floor === SEALED_FLOOR;
  const reward = rewardScaleFor(floor);
  const early = floor <= 10;
  return {
    floor,
    tier,
    band,
    boss,
    sealed,
    waves: early ? (WAVES[floor] ?? []) : boss || sealed ? [] : generatedWaves(floor, band),
    hpScale: hpScaleFor(floor),
    bossHpScale: boss ? bossHpScaleFor(floor, MONSTERS[boss]!.hp) : 1,
    damageScale: damageScaleFor(floor),
    rewardScale: reward,
    clearNexium: boss || sealed ? 0 : Math.round((5 + floor) * (early ? 1 : TIER_REWARD[t]!)),
    chestNexium: sealed
      ? 0
      : boss
        ? Math.round(50 * (floor / 10) * (early ? 1 : TIER_REWARD[t]!))
        : Math.round((10 + floor * 2) * (early ? 1 : TIER_REWARD[t]!)),
    killingBlowBonus: Math.round(KILLING_BLOW_BONUS * (floor / 10)),
    intro: sealed
      ? "The deepest floor"
      : boss
        ? MONSTERS[boss]!.name
        : early
          ? (INTROS[floor] ?? "")
          : band.intros[(floor - band.from) % Math.max(1, band.intros.length)]!,
    // Spike traps from the Rare tier on, but not on boss floors (the boss's own telegraphs need the floor).
    traps: boss || sealed ? { count: 0, every: 0 } : { count: [0, 2, 4, 6][t]!, every: [0, 7, 5.5, 4.5][t]! },
  };
}

/** Extra Nexium for the Legend who lands the killing blow on the floor 10 boss (scaled by floor deeper down). */
export const KILLING_BLOW_BONUS = 25;

/** Portal Gate fee from Aetheria to Terra (canon: portals charge a Nexium fee). Waived if the Legend can't pay. */
export const PORTAL_FEE_TERRA = 10;
/** The Portal Gate's fee to Planet Arcadia (placeholder; docs/decisions.md "Planet Arcadia"). */
export const PORTAL_FEE_ARCADIA = 120;
/** Arcadia's monsters start around this level: the gate says so before anyone goes. */
export const ARCADIA_RECOMMENDED_LEVEL = 20;

/** Share of max HP restored when a floor is cleared (a breather before the next). */
export const CLEAR_HEAL = 0.25;

/** A floor begun at night (the wilds grow stronger and pay better: world/sky.ts NIGHT_BONUS). */
export function nightPlan(plan: FloorPlan): FloorPlan {
  if (plan.sealed) return plan;
  return {
    ...plan,
    hpScale: plan.hpScale * NIGHT_BONUS.monsterHp,
    bossHpScale: plan.bossHpScale * NIGHT_BONUS.monsterHp,
    damageScale: plan.damageScale * NIGHT_BONUS.monsterDamage,
    rewardScale: plan.rewardScale * NIGHT_BONUS.nexium,
    clearNexium: Math.round(plan.clearNexium * NIGHT_BONUS.nexium),
    chestNexium: Math.round(plan.chestNexium * NIGHT_BONUS.nexium),
    killingBlowBonus: Math.round(plan.killingBlowBonus * NIGHT_BONUS.nexium),
  };
}
