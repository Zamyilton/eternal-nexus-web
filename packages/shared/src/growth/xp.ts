// XP from Terra and daily missions, and how a party shares it.
//
// Canon: dungeons reward XP "scaled to dungeon tier and floor depth" on
// successful floor completion; combat is ×1.0, quests ×1.5, exploration
// (first discoveries) ×1.2. So kill XP builds up while a floor is fought and is
// awarded when the floor is cleared; a Legend who falls first loses that
// floor's XP along with the run's other uncollected rewards. Amounts and the
// party rules are placeholders (docs/decisions.md).

import { MONSTERS } from "../dungeon/monsters";
import { floorPlan } from "../dungeon/floors";
import { LEVEL_TUNING, XP_MULTIPLIERS, expectedLevel, xpToNext } from "./leveling";

/** Share of a floor's XP from kills (the rest is the clear). Boss floors pay a boss award instead. */
const KILL_SHARE = 0.65;
/** A boss is worth this many ordinary floors. */
const BOSS_FLOORS = 2;

/**
 * XP a Legend of the expected level earns for clearing a floor the first time:
 * sized so a steady descent gains LEVEL_TUNING.levelsPerFloor levels a floor,
 * allowing for some floors being run more than once.
 */
export function floorXpBudget(floor: number): number {
  return Math.round((LEVEL_TUNING.levelsPerFloor * xpToNext(expectedLevel(floor))) / 1.4);
}

const weightOf = (kind: string) => Math.max(0.5, (MONSTERS[kind]?.hp ?? 30) / 30);

const waveWeight = new Map<number, number>();
function floorWeight(floor: number): number {
  let w = waveWeight.get(floor);
  if (w === undefined) {
    w = 0;
    for (const wave of floorPlan(floor).waves) for (const [kind, n] of Object.entries(wave)) w += weightOf(kind) * (n ?? 0);
    waveWeight.set(floor, w);
  }
  return w;
}

/** Combat XP (×1.0) for one monster on a floor (before party sharing). Summoned monsters give none. */
export function killXp(floor: number, kind: string): number {
  const total = floorWeight(floor);
  if (total <= 0) return 0;
  return Math.max(1, Math.round((floorXpBudget(floor) * KILL_SHARE * XP_MULTIPLIERS.combat * weightOf(kind)) / total));
}

/** XP for clearing a non-boss floor. */
export function clearXp(floor: number): number {
  const plan = floorPlan(floor);
  if (plan.boss || plan.sealed) return 0;
  return Math.round(floorXpBudget(floor) * (1 - KILL_SHARE));
}

/** XP for each Legend present when a floor's boss falls. */
export function bossXp(floor: number): number {
  return Math.round(floorXpBudget(floor) * BOSS_FLOORS * XP_MULTIPLIERS.combat);
}

/** Exploration (×1.2): a one-time bonus the first time a Legend clears a floor deeper than any before. */
export function discoveryXp(floor: number): number {
  return Math.round(floorXpBudget(floor) * 0.2 * XP_MULTIPLIERS.exploration);
}

/** Quest XP (×1.5) for one daily mission, sized to the Legend's level so missions stay worth doing. */
export function missionXp(level: number): number {
  return Math.round(0.12 * xpToNext(level) * XP_MULTIPLIERS.quest);
}

/* ---------- Parties ---------- */

/**
 * Party XP (placeholders):
 *  - Each kill's XP goes to every member on the floor. A party meets more
 *    monsters (sim.ts PARTY_SCALING.monsterCount), so each member's cut is
 *    sized to give them `1 + bonusPerMember × (n − 1)` of what they'd earn
 *    solo: playing together pays more than playing alone.
 *  - Contribution: a member who dealt or soaked less than
 *    `fullContribution` of an even share earns less, down to `minFactor`.
 *  - Over-levelled: a Legend far above a floor's expected level earns less
 *    there, so strong Legends gain little by farming shallow floors.
 *  - Under-levelled: no floor can give a Legend more than `floorCap` of a
 *    level (twice that on a boss floor), so a strong friend can't drag a
 *    newcomer up dozens of levels in a run they barely fought in.
 */
export const PARTY_XP = {
  bonusPerMember: 0.1,
  /** Must match apps/server/src/dungeon/sim.ts PARTY_SCALING.monsterCount (a server test checks). */
  monsterCountScale: 0.35,
  fullContribution: 0.35,
  minFactor: 0.25,
  overLevelGrace: 8,
  overLevelStep: 0.1,
  overLevelMin: 0.1,
  /** Most of a level one floor can give (twice that on a boss floor). */
  floorCap: 0.6,
} as const;

/** Share of each kill's XP that each of `n` members on the floor receives. */
export function killShare(n: number): number {
  const extra = Math.max(0, n - 1);
  return (1 + PARTY_XP.bonusPerMember * extra) / (1 + PARTY_XP.monsterCountScale * extra);
}

/** XP factor for how much a member did: `part` of the party's `total` damage dealt and taken on the floor. */
export function contributionFactor(part: number, total: number, n: number): number {
  if (n <= 1 || total <= 0) return 1;
  const even = total / n;
  return Math.max(PARTY_XP.minFactor, Math.min(1, part / (even * PARTY_XP.fullContribution)));
}

/** XP factor for a Legend this far above the floor's expected level. */
export function levelFactor(level: number, floor: number): number {
  const over = level - expectedLevel(floor) - PARTY_XP.overLevelGrace;
  return over <= 0 ? 1 : Math.max(PARTY_XP.overLevelMin, 1 - over * PARTY_XP.overLevelStep);
}

/** A floor's XP for one Legend after contribution, level and the per-floor cap. */
export function floorAward(raw: number, level: number, floor: number, contribution: number, boss: boolean): number {
  const xp = raw * contribution * levelFactor(level, floor);
  return Math.max(0, Math.round(Math.min(xp, PARTY_XP.floorCap * (boss ? 2 : 1) * xpToNext(level))));
}
