// House prices and the housing economy: the one file to edit.
//
// Prices are in Nexium. `capital` is the price at a plot in the capital's
// Hearthward (every house is sold there). `wilds` is the price at a plot in
// the Old Forest or the Open Plains, where only the first ten are sold
// (null: not sold in the wilds). Change a number here and the game, the
// signs and the tests all follow; keep each house dearer than the one
// before it (a test checks).
//
// Balance (placeholders, docs/decisions.md → "Player housing"): prices
// climb about 27% a step from 1,000 to 100,000. A free player earns about
// 4,000 Nexium on a first pass of floors 1–30 and about 30,000 by floor 70,
// plus 150–330 a day from missions and whatever the wilds pay, so the first
// houses come early, the mid-tier ones (6–12) with steady play, and the
// castle is a long-term goal. The wilds sell the first ten for about 20%
// less: cheaper, but those houses only stand in the wilds until registered
// in the capital (paying the difference).

export const HOUSE_PRICES = {
  //  id                    capital     wilds
  hut: { capital: 1_000, wilds: 800 },
  cottage: { capital: 1_300, wilds: 1_050 },
  croft: { capital: 1_600, wilds: 1_300 },
  townhouse: { capital: 2_100, wilds: 1_700 },
  farmstead: { capital: 2_600, wilds: 2_100 },
  workshop: { capital: 3_400, wilds: 2_700 },
  millhouse: { capital: 4_300, wilds: 3_450 },
  lodge: { capital: 5_500, wilds: 4_400 },
  watermill: { capital: 7_000, wilds: 5_600 },
  longhouse: { capital: 8_900, wilds: 7_100 },
  "merchant-hall": { capital: 11_300, wilds: null },
  "watch-house": { capital: 14_400, wilds: null },
  guildhall: { capital: 18_300, wilds: null },
  "chapter-house": { capital: 23_400, wilds: null },
  manor: { capital: 29_800, wilds: null },
  spire: { capital: 37_900, wilds: null },
  "fortified-manor": { capital: 48_300, wilds: null },
  keep: { capital: 61_600, wilds: null },
  citadel: { capital: 78_500, wilds: null },
  castle: { capital: 100_000, wilds: null },
} as const satisfies Record<string, { capital: number; wilds: number | null }>;

export const HOUSING_RULES = {
  /** Upgrading to a bigger house: this share of the old house's price (where it's registered) counts towards the new one. */
  upgradeCredit: 0.5,
  /** A house's condition runs 0–100. Raids never take it below this: houses are battered, never destroyed. */
  minCondition: 10,
  /** Repairing costs this share of the house's capital price for each point of condition restored (at least 1 Nexium a point). */
  repairShare: 0.0008,
  /** How many Legends one house's invite list holds. */
  maxInvites: 20,
  /** A visitor the owner removed can't come back in for this long (unless invited again), minutes. */
  removedFor: 10,
} as const;

/** Monster raids on houses loaded in the wilds (wilds only: the capital is a Safe Zone). */
export const HOUSE_RAIDS = {
  /** Minutes between raids on one house: a random wait between these. */
  everyMin: 6,
  everyMax: 12,
  /** Monsters in a raid (more for bigger houses: +1 every 7 tiers). */
  monsters: 2,
  /** Condition lost per monster blow. */
  damagePerHit: 2,
  /** Seconds between a raider's blows on the house. */
  hitEvery: 2.4,
  /** Raiders who haven't been beaten wander off after this many seconds. */
  lasts: 150,
} as const;
