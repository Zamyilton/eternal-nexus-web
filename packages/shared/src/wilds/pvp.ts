// Legend-on-Legend combat in the wilds, karma and bounties.
//
// Canon (docs/canon.md → PvP Rules & Consequences), followed as written:
//  - Safe Zones (capital cities…): unsolicited attacks are nullified.
//  - Contested Zones ("wilderness regions… open fields"): any Legend may
//    attack any other without consent. Death drops "a random selection of
//    their carried items and a portion of their carried Nexium"; equipped
//    gear and items in "personal inventory vaults" are protected. Karma
//    applies in full.
//  - Death & respawn: respawn at the last checkpoint, or the capital of the
//    planet. No XP penalty, no rank regression.
//  - Karma is hidden (never shown as a number). Low-karma Legends are
//    "Marked": NPCs treat them with suspicion.
//  - Killing a neutral or good-karma Legend (no duel, no guild war) posts a
//    Bounty, galaxy-wide, scaling with the offender's unprovoked kills; a mark
//    appears above their name; Safe Zone guards refuse them service and may
//    detain them if they linger.
//  - Killing a Bounty Legend is sanctioned: the killer gets the bounty, a
//    karma boost, and no karma penalty, however it was done.
//  - A bounty clears by surviving a set time without unsanctioned kills (it
//    decays), or by paying a Redemption Fee at the Enforcers' Bureau (scales
//    with the bounty; removes the flag; karma recovers more slowly).
//
// Where canon is silent, these are our choices, every number a placeholder
// (docs/decisions.md → "The wilds"): the level below which Legends can't
// fight each other, spawn protection, PvP damage, who "provoked" a fight,
// combat logging, how karma moves, bounty sizes and decay, the fee, and
// what drops.

export const PVP_RULES = {
  /** New-player protection: below this level a Legend can't attack, or be attacked by, other Legends. */
  minLevel: 10,
  /** Untouchable by other Legends (and monsters) this long after entering a zone or getting up, unless they attack first. Seconds. */
  spawnProtection: 10,
  /** Damage between Legends is this share of what the same blow does to a monster (so fights last a few exchanges). */
  damageShare: 0.55,
  /** Dealing or taking damage from another Legend keeps a Legend "in combat" this long (seconds): combat logging. */
  combatTag: 20,
  /** A Legend who disconnects while in combat stays in the world, defenceless, this long before vanishing (seconds). */
  logoutLinger: 10,
  /** Who struck first: an attacker stays the aggressor against their victim this long (seconds). Fighting back isn't a crime. */
  aggressor: 60,
  /** Killing the same Legend again within this many minutes doesn't add to a bounty. */
  sameVictimMinutes: 30,
} as const;

export const KARMA = {
  /** Every Legend starts neutral. */
  start: 0,
  min: -1000,
  max: 1000,
  /** At or below: Marked. */
  marked: -150,
  /** At or above: honoured (NPCs warm to them). */
  noble: 250,
  /** An unprovoked kill of a neutral or good-karma Legend. */
  unprovokedKill: -150,
  /** An unprovoked kill of a Marked Legend without a bounty (canon is silent: still wrong, less so). */
  markedKill: -40,
  /** Bringing in a Bounty Legend. */
  bountyKill: 80,
  /** Positive actions, slowly: each wild monster defeated and each heal of another Legend. */
  monsterKill: 1,
  healOther: 2,
  /** At most this much karma a day from monsters and heals (recovery is slow, canon). */
  dailyGainCap: 60,
} as const;

export const BOUNTY = {
  /** Nexium for the first unprovoked kill; each further kill adds more (scales with kills, canon). */
  base: 150,
  perKillGrowth: 1.6,
  /** Most a bounty can be. */
  max: 20_000,
  /** Without further unsanctioned kills it decays to nothing over this many real hours (from the last kill). */
  decayHours: 3,
  /** The Redemption Fee: this share of what's left on the bounty (at least `feeMin`). */
  feeShare: 1.25,
  feeMin: 100,
  /** A bounty Legend who lingers in a Safe Zone this long is detained by the guards (escorted to the Enforcers' Bureau). Seconds. */
  lingerSeconds: 120,
} as const;

/** What drops when a Legend falls in a Contested Zone (carried things only; banked and equipped things are safe). */
export const DEATH_DROP = {
  /** Share of carried (unbanked) Nexium that drops. */
  nexiumShare: 0.4,
  /** Each carried item drops with this chance (at least one, if they carry any). */
  itemChance: 0.5,
  /** A dropped pouch lies on the ground this long (seconds) before it fades. */
  pouchSeconds: 120,
  /** Walking within this distance picks a pouch up (metres). */
  pickupReach: 1.6,
} as const;

export type Standing = "noble" | "neutral" | "marked";

export function standingOf(karma: number): Standing {
  return karma <= KARMA.marked ? "marked" : karma >= KARMA.noble ? "noble" : "neutral";
}

export const clampKarma = (k: number) => Math.max(KARMA.min, Math.min(KARMA.max, Math.round(k)));

/** A Legend's bounty, saved with their progress (progress/{uid}.bounty). */
export interface BountyState {
  /** Nexium posted at the last unprovoked kill (decays from then: bountyNow). */
  amount: number;
  /** Unprovoked kills since the bounty was first posted. */
  kills: number;
  /** Server ms: first posted, and the last unprovoked kill. */
  since: number;
  lastKillAt: number;
}

/** What a bounty is worth now (decayed), 0 when it has run out. */
export function bountyNow(b: BountyState | null | undefined, now: number): number {
  if (!b || b.amount <= 0) return 0;
  const left = 1 - (now - b.lastKillAt) / (BOUNTY.decayHours * 3_600_000);
  return left <= 0 ? 0 : Math.max(0, Math.round(b.amount * left));
}

/** The bounty after `kills` unprovoked kills. */
export function bountyFor(kills: number): number {
  return Math.min(BOUNTY.max, Math.round(BOUNTY.base * Math.pow(Math.max(1, kills), BOUNTY.perKillGrowth)));
}

/** The Redemption Fee for a bounty worth `amount` now. */
export function redemptionFee(amount: number): number {
  return amount <= 0 ? 0 : Math.max(BOUNTY.feeMin, Math.round(amount * BOUNTY.feeShare));
}

/** Why an attack on another Legend was nullified (or null if it lands). */
export type PvpBlock = "safe-zone" | "newcomer" | "target-newcomer" | "protected" | "party" | "friend" | "self" | "duel";

export const PVP_BLOCK_TEXT: Record<PvpBlock, string> = {
  "safe-zone": "The Nexus nullifies attacks in a Safe Zone.",
  newcomer: `Legends below level ${PVP_RULES.minLevel} can't fight other Legends yet.`,
  "target-newcomer": `They're below level ${PVP_RULES.minLevel}: the Nexus protects new Legends.`,
  protected: "They've only just arrived: the Nexus shields them for a moment.",
  party: "You can't hurt your own party.",
  friend: "You can't hurt a friend.",
  self: "",
  duel: "A duel is under way: the Nexus keeps everyone else out of it.",
};

export interface PvpParticipant {
  uid: string;
  level: number;
  /** Server seconds (sim time) until spawn protection ends. */
  protectedUntil: number;
}

/**
 * Whether `a` may hurt `b` (both in a Contested Zone): the rules that don't
 * depend on the server's records. Party and friends are checked by the server.
 */
export function pvpBlock(a: PvpParticipant, b: PvpParticipant, now: number): PvpBlock | null {
  if (a.uid === b.uid) return "self";
  if (a.level < PVP_RULES.minLevel) return "newcomer";
  if (b.level < PVP_RULES.minLevel) return "target-newcomer";
  if (now < b.protectedUntil) return "protected";
  return null;
}

/* ---------- The Enforcers' Bureau and the bounty board ---------- */

/** One line on the bounty board (galaxy-wide, canon). */
export interface BountyNotice {
  name: string;
  /** Nexium for bringing them in, right now. */
  amount: number;
  kills: number;
  /** Where they were last seen ("The Old Forest"), if online. */
  seen: string | null;
}
