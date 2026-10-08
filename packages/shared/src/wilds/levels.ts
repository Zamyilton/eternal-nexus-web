// How strong a wilds monster is, and what it gives, at a level. Monster level
// rises with distance from the capital (wilds/zones.ts gives each camp its
// level). A level-L monster is about as strong as a Terra monster on the floor
// a level-L Legend would be fighting, made a little gentler (canon: Aetheria
// is the most accessible planet); night makes it stronger and richer
// (world/sky.ts NIGHT_BONUS, the same as Terra). Every number here is a
// placeholder (docs/decisions.md → "The wilds").

import { damageScaleFor, hpScaleFor, rewardScaleFor } from "../dungeon/floors";
import { MONSTERS } from "../dungeon/monsters";
import { expectedFloorForLevel, xpToNext, XP_MULTIPLIERS } from "../growth/leveling";
import { NIGHT_BONUS } from "../world/sky";

export const WILDS_TUNING = {
  /** Monster HP and damage, relative to a Terra floor of the same expected level. */
  gentle: 0.85,
  /** Nexium, relative to the same Terra floor. */
  reward: 0.8,
  /** Share of a level's XP an equal-level monster of 30 HP gives (about 30 kills a level). */
  killShare: 0.034,
  /** A Legend this many levels above a monster gets full XP; past it, less. */
  overLevelGrace: 4,
  overLevelStep: 0.18,
  overLevelMin: 0.05,
  /** Camp monsters vary by up to this many levels around the camp's level. */
  spread: 1,
  /** A monster wanders back home if it chases further than this from its camp (metres). */
  leash: 26,
  /** It notices Legends this close (metres); night makes it keener. */
  aggro: 9,
  aggroNight: 11,
} as const;

/** The Terra floor whose monsters match a level-L wilds monster. */
export function wildsFloor(level: number): number {
  return expectedFloorForLevel(Math.max(1, level));
}

export interface WildsScale {
  hp: number;
  damage: number;
  /** Nexium multiplier on the monster's base drop. */
  reward: number;
  /** Equivalent Terra floor (loot tables, mastery per hit). */
  floor: number;
}

export function wildsScale(level: number, night: boolean): WildsScale {
  const floor = wildsFloor(level);
  return {
    hp: hpScaleFor(floor) * WILDS_TUNING.gentle * (night ? NIGHT_BONUS.monsterHp : 1),
    damage: damageScaleFor(floor) * WILDS_TUNING.gentle * (night ? NIGHT_BONUS.monsterDamage : 1),
    reward: rewardScaleFor(floor) * WILDS_TUNING.reward * (night ? NIGHT_BONUS.nexium : 1),
    floor,
  };
}

const weightOf = (kind: string) => Math.max(0.5, (MONSTERS[kind]?.hp ?? 30) / 30);

/** Combat XP (×1.0) a Legend of `legendLevel` earns for a level-`level` monster of `kind`. */
export function wildsKillXp(level: number, kind: string, legendLevel: number, night: boolean): number {
  const base = xpToNext(level) * WILDS_TUNING.killShare * XP_MULTIPLIERS.combat * weightOf(kind) * (night ? NIGHT_BONUS.xp : 1);
  const over = legendLevel - level - WILDS_TUNING.overLevelGrace;
  const factor = over <= 0 ? 1 : Math.max(WILDS_TUNING.overLevelMin, 1 - over * WILDS_TUNING.overLevelStep);
  return Math.max(1, Math.round(base * factor));
}

/** The dragon's level when it lands (world/events.ts). */
export const DRAGON_LEVEL = 30;
