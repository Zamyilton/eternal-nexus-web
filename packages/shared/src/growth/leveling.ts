// Levels and XP. Source: docs/canon.md → "Leveling System".
//
// Canon fixes the shape: one XP pool fed by every activity, no level cap, each
// level needs more XP than the last, and each activity has a base multiplier
// (combat ×1.0, quests ×1.5, crafting ×0.8, exploration ×1.2, social ×0.6,
// training ×0.9). Canon gives no XP amounts or curve: every number here is a
// placeholder recorded in docs/decisions.md.

/** Canon base multipliers per activity. */
export const XP_MULTIPLIERS = {
  combat: 1.0,
  quest: 1.5,
  crafting: 0.8,
  exploration: 1.2,
  social: 0.6,
  training: 0.9,
} as const;

export type XpSource = keyof typeof XP_MULTIPLIERS;

/** Placeholder curve constants. */
export const LEVEL_TUNING = {
  /** XP from level 1 to 2. */
  base: 100,
  /** How steeply each level's XP rises. */
  exponent: 1.6,
  /** Levels gained per floor of Terra, on average, for a Legend going steadily deeper. */
  levelsPerFloor: 0.62,
} as const;

/** XP needed to go from `level` to `level + 1`. There is no cap (canon). */
export function xpToNext(level: number): number {
  const l = Math.max(1, Math.floor(level));
  return Math.round(LEVEL_TUNING.base * Math.pow(l, LEVEL_TUNING.exponent));
}

const cumulative: number[] = [0, 0];
/** Total XP a Legend has when they first reach `level` (level 1 = 0). */
export function totalXpForLevel(level: number): number {
  const l = Math.max(1, Math.floor(level));
  while (cumulative.length <= l) {
    const prev = cumulative.length - 1;
    cumulative.push(cumulative[prev]! + xpToNext(prev));
  }
  return cumulative[l]!;
}

/** The level a total XP amount reaches. */
export function levelForXp(xp: number): number {
  let level = 1;
  while (totalXpForLevel(level + 1) <= xp) level++;
  return level;
}

/** Progress inside the current level, for XP bars. */
export function levelProgress(xp: number): { level: number; into: number; needed: number; fraction: number } {
  const level = levelForXp(xp);
  const into = xp - totalXpForLevel(level);
  const needed = xpToNext(level);
  return { level, into, needed, fraction: needed > 0 ? Math.min(1, into / needed) : 0 };
}

/** The level a Legend is expected to have when they first reach a Terra floor (balance and the one-time grant use it). */
export function expectedLevel(floor: number): number {
  return Math.max(1, Math.round(1 + LEVEL_TUNING.levelsPerFloor * (Math.max(1, floor) - 1)));
}

/** The deepest floor a Legend of this level is expected to be fighting on. */
export function expectedFloorForLevel(level: number): number {
  return Math.max(1, Math.round(1 + (level - 1) / LEVEL_TUNING.levelsPerFloor));
}

/**
 * One-time grant for Legends who played before levels existed: the level
 * they'd be expected to have at the deepest checkpoint they reached, with all
 * that level's stat points unspent. Nobody's progress is wasted.
 */
export function levelGrantFor(checkpointFloor: number): number {
  return checkpointFloor >= 10 ? expectedLevel(checkpointFloor) : 1;
}
