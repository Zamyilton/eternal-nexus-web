// Ranking systems. Source: docs/canon.md → "Ranking Systems" and "Leveling System".

import { totalXpForLevel } from "./growth/leveling";

export type MartialRankTier = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export type MartialRankId =
  | "novice-channeler"
  | "primordial-adept"
  | "dual-force-sentinel"
  | "trium-ascendant"
  | "warden-of-the-guardians"
  | "elemental-sovereign"
  | "zodiac-paragon"
  | "stellar-monarch"
  | "eclipse-overlord"
  | "celestial-nexus-king";

export interface MartialRank {
  tier: MartialRankTier;
  id: MartialRankId;
  name: string;
}

/** Martial Arts ranks, lowest to highest. Available to all races. */
export const MARTIAL_RANKS: readonly MartialRank[] = [
  { tier: 1, id: "novice-channeler", name: "Novice Channeler" },
  { tier: 2, id: "primordial-adept", name: "Primordial Adept" },
  { tier: 3, id: "dual-force-sentinel", name: "Dual Force Sentinel" },
  { tier: 4, id: "trium-ascendant", name: "Trium Ascendant" },
  { tier: 5, id: "warden-of-the-guardians", name: "Warden of the Guardians" },
  { tier: 6, id: "elemental-sovereign", name: "Elemental Sovereign" },
  { tier: 7, id: "zodiac-paragon", name: "Zodiac Paragon" },
  { tier: 8, id: "stellar-monarch", name: "Stellar Monarch" },
  { tier: 9, id: "eclipse-overlord", name: "Eclipse Overlord" },
  { tier: 10, id: "celestial-nexus-king", name: "Celestial Nexus King" },
];

export const MARTIAL_RANK_DESCRIPTION =
  "These ranks cover all combatants — warriors with weapons (enchanted or otherwise), mages, and fighters of all disciplines. Martial Arts Ranks are available to all races.";

export interface AlchemyRank {
  tier: MartialRankTier;
  name: string;
}

/** Alchemy ranks, lowest to highest. A Legend may pursue both ladders at once. */
export const ALCHEMY_RANKS: readonly AlchemyRank[] = [
  { tier: 1, name: "Essence Crafter" },
  { tier: 2, name: "Arcane Infuser" },
  { tier: 3, name: "Runic Binder" },
  { tier: 4, name: "Sigil Adept" },
  { tier: 5, name: "Mystic Forgemaster" },
  { tier: 6, name: "Elementalist Alchemist" },
  { tier: 7, name: "Etheric Sage" },
  { tier: 8, name: "Astral Transmuter" },
  { tier: 9, name: "Void Enchanter" },
  { tier: 10, name: "Nexus Alchemist" },
];

export const ALCHEMY_RANK_DESCRIPTION =
  "Alchemists deal with the crafting of arcane — focusing majorly on spell creation, potion and drug synthesis, enchantment forging, and arcane engineering.";

/** Every Legend begins at the first Martial Arts rank. */
export const STARTING_MARTIAL_RANK: MartialRank = MARTIAL_RANKS[0]!;

export function getMartialRank(tier: number): MartialRank | undefined {
  return MARTIAL_RANKS.find((r) => r.tier === tier);
}

/**
 * Canon: leveling does not advance rank. Advancing one tier requires all three:
 * the XP threshold, the rank trial and the Nexium fee. Canon gives no numbers;
 * RANK_STEPS holds the placeholders (docs/decisions.md).
 */
export const RANK_ADVANCEMENT_REQUIREMENTS = [
  {
    id: "xp-threshold",
    name: "XP Threshold",
    description:
      "The Legend must have accumulated enough total XP to qualify for the rank tier. Each rank has a minimum XP gate that must be passed before the rank trial becomes available.",
  },
  {
    id: "rank-trial",
    name: "Rank Trial",
    description:
      "A formal challenge specific to the Legend's class and path. For Martial Artists, this may be a combat trial against a powerful NPC or a gauntlet of increasingly difficult enemies. Trials grow significantly harder with each rank tier.",
  },
  {
    id: "nexium-fee",
    name: "Nexium Fee",
    description:
      "A Nexium payment is required to register for and attempt the rank trial. The fee scales with the rank tier and is non-refundable regardless of trial outcome.",
  },
] as const;

/** Canon: failed trials can be retried after a cooldown that increases with each failed attempt. */
export const RANK_TRIAL_RETRY_COOLDOWN_ESCALATES = true;

/** One step up the ladder: what it takes to reach `tier`. */
export interface RankStep {
  tier: MartialRankTier;
  /** Canon's XP threshold, as total XP (the XP a Legend has on reaching `level`). */
  xp: number;
  /** The level that XP corresponds to, for display. */
  level: number;
  /** Canon's Nexium fee, paid to register for the trial, non-refundable (canon). */
  fee: number;
}

/**
 * Placeholder gates and fees. The XP gates sit at the levels the Terra
 * dungeon expects a Legend to have every ten or so floors deeper (so Celestial
 * Nexus King asks for about what floor 100 does); fees climb from what an
 * early run earns to more than the finest gear Denizens sell.
 */
const GATE_LEVELS = [0, 0, 5, 10, 16, 23, 30, 38, 46, 54, 62] as const;
const FEES = [0, 0, 200, 500, 1_200, 2_800, 6_000, 12_000, 25_000, 50_000, 100_000] as const;

export const RANK_STEPS: Record<number, RankStep> = Object.fromEntries(
  MARTIAL_RANKS.filter((r) => r.tier > 1).map((r) => [
    r.tier,
    { tier: r.tier, level: GATE_LEVELS[r.tier]!, xp: totalXpForLevel(GATE_LEVELS[r.tier]!), fee: FEES[r.tier]! },
  ]),
);

/** What it takes to reach the rank after `tier` (undefined at the top). */
export function nextRankStep(tier: number): RankStep | undefined {
  return RANK_STEPS[tier + 1];
}

/**
 * Canon: the retry cooldown grows with each failed attempt. Minutes after the
 * 1st, 2nd, 3rd, 4th and later failures in a row at the same rank (placeholders).
 */
export const TRIAL_COOLDOWN_MINUTES = [3, 10, 30, 60, 120] as const;

export function trialCooldownMs(failures: number): number {
  if (failures <= 0) return 0;
  return TRIAL_COOLDOWN_MINUTES[Math.min(failures, TRIAL_COOLDOWN_MINUTES.length) - 1]! * 60_000;
}
