// Apprentices hired through capital instructors. Canon: Charisma recruits companions,
// and Martial Arts ranks are the established power ladder. Prices and AI tuning
// are provisional web-edition rules (docs/decisions.md), not lore.
import { MARTIAL_RANKS, type MartialRankTier } from "./ranks";
import { priceDiscountOf } from "./growth/statMath";
import type { StatBlock } from "./stats";
import type { ProgressDoc } from "./legend";
import type { ClassId } from "./classes";

export const APPRENTICE_TRAINERS = ["kaelan", "thalorin", "rorik"] as const;
export type ApprenticeTrainer = (typeof APPRENTICE_TRAINERS)[number];
/** The trainer determines vocation, not the buyer's class.
 * Rorik trains merchants in the canon game skills catalogue. */
export const apprenticeClassOf = (trainer: ApprenticeTrainer): ClassId =>
  trainer === "thalorin" ? "mage" : trainer === "rorik" ? "merchant" : "swordsman";
/** Uses animation clips already installed on the shared rig. Rank decides
 * how varied/aggressive the attack presentation is, not extra damage. */
export const apprenticeStrikeOf = (trainer: ApprenticeTrainer, rank: number, sequence: number) =>
  trainer === "thalorin" ? (rank >= 5 && sequence % 3 === 0 ? "magicRaise" : rank >= 3 ? "magicShoot" : "cast")
    : trainer === "rorik" ? (rank >= 5 && sequence % 3 === 0 ? "luckyShot" : "shoot")
    : rank >= 6 && sequence % 4 === 0 ? "leap"
    : rank >= 4 && sequence % 3 === 0 ? "spin"
    : rank >= 2 && sequence % 2 === 0 ? "thrust" : "slash";
export const APPRENTICE_DAYS = [1, 5, 10] as const;
export type ApprenticeDays = (typeof APPRENTICE_DAYS)[number];
export type ApprenticeState = {
  /** Random server-issued identifier; clients cannot write or choose it. */
  id: string;
  rank: MartialRankTier;
  /** Custom, player-chosen name, safe for every client to display. */
  name?: string;
  /** Persistent earned experience (never modifies Martial Arts rank). */
  xp?: number;
  trainer: ApprenticeTrainer;
  hiredAt: number;
  expiresAt: number;
  /** A dead apprentice can't be hired again or refunded. */
  diedAt?: number;
};

export const APPRENTICE_RULES = {
  maxRank: 10 as MartialRankTier,
  dayMs: 86_400_000,
  /** About a day's play at the hiring rank: 200 a day at rank 1, about 31,700 at rank 10. */
  baseDayPrice: 200,
  rankPriceExponent: 2.2,
  ownerXpShare: 0.3,
  daysDiscount: { 1: 1, 5: 0.9, 10: 0.8 } as Record<ApprenticeDays, number>,
  /** PvP cannot become a contest of purchased guards. */
  pvpDamageShare: 0.13,
  monsterDamage: 9,
  hitEverySeconds: 1.6,
  followDistance: 2.3,
  teleportDistance: 33,
  guardingReach: 22,
} as const;

export const APPRENTICE_NAME_MAX = 22;
export const validApprenticeName = (v: unknown): v is string =>
  typeof v === "string" && v.trim().length >= 2 && v.trim().length <= APPRENTICE_NAME_MAX &&
  /^[\p{L}][\p{L}\p{N} '-]*$/u.test(v.trim());
export const apprenticeName = (a: ApprenticeState, owner: string) =>
  a.name ?? `Apprentice · ${owner}`;
/** Apprentices are strictly BELOW the owner's rank; Novice Channelers
 * therefore have no rank available to hire. */
export const apprenticeRankAllowed = (ownerRank: number, hireRank: number) =>
  Number.isInteger(ownerRank) && Number.isInteger(hireRank) &&
  ownerRank >= 2 && hireRank >= 1 && hireRank < ownerRank;

/** Earned experience never increases Martial Arts rank, only training level. */
export function apprenticeLevel(rank: number, xp = 0): number {
  const earned = Number.isFinite(xp) ? Math.max(0, xp) : 0;
  return Math.max(1, rank * 8) + Math.min(60, Math.floor(Math.sqrt(earned / (120 * Math.max(1, rank)))));
}
export function apprenticeXpSplit(killXp: number): { owner: number; apprentice: number } {
  const earned = Math.max(0, Math.floor(Number.isFinite(killXp) ? killXp : 0));
  const owner = Math.floor(earned * APPRENTICE_RULES.ownerXpShare);
  return { owner, apprentice: earned - owner };
}

export const apprenticeReach = (trainer: ApprenticeTrainer) =>
  trainer === "thalorin" ? 10 : trainer === "rorik" ? 8 : 3;
export const apprenticeAttackId = (trainer: ApprenticeTrainer) =>
  trainer === "thalorin" ? "staff-bolt" : trainer === "rorik" ? "crossbow-bolt" : "sword";
export const apprenticeRankName = (rank: number) => MARTIAL_RANKS[rank - 1]?.name ?? "Unknown";
export const isApprenticeTrainer = (id: unknown): id is ApprenticeTrainer => APPRENTICE_TRAINERS.includes(id as ApprenticeTrainer);
export const isApprenticeDays = (v: unknown): v is ApprenticeDays => APPRENTICE_DAYS.includes(v as ApprenticeDays);
export const isApprenticeRank = (v: unknown): v is MartialRankTier =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= APPRENTICE_RULES.maxRank;

export function normalizeApprentice(v: unknown): ApprenticeState | undefined {
  if (!v || typeof v !== "object") return;
  const d = v as Record<string, unknown>;
  if (typeof d.id !== "string" || !/^ap-[a-zA-Z0-9_-]{8,64}$/.test(d.id) ||
    !isApprenticeRank(d.rank) || !isApprenticeTrainer(d.trainer) ||
    typeof d.hiredAt !== "number" || !Number.isSafeInteger(d.hiredAt) || d.hiredAt < 0 ||
    typeof d.expiresAt !== "number" || !Number.isSafeInteger(d.expiresAt) || d.expiresAt <= d.hiredAt) return;
  const diedAt = typeof d.diedAt === "number" && Number.isSafeInteger(d.diedAt) && d.diedAt >= d.hiredAt && d.diedAt <= d.expiresAt ? d.diedAt : undefined;
  return { id: d.id, rank: d.rank, trainer: d.trainer, hiredAt: d.hiredAt, expiresAt: d.expiresAt,
    ...(validApprenticeName(d.name) ? { name: d.name.trim() } : {}),
    ...(Number.isSafeInteger(d.xp) && (d.xp as number) >= 0 ? { xp: d.xp as number } : {}),
    ...(diedAt ? { diedAt } : {}) };
}

export const apprenticeActive = (a: ApprenticeState | undefined, now = Date.now()): a is ApprenticeState =>
  !!a && !a.diedAt && a.expiresAt > now;
export const apprenticeRemains = (a: ApprenticeState | undefined, now = Date.now()) =>
  a && !a.diedAt ? Math.max(0, a.expiresAt - now) : 0;

/** Charisma is computed from server-derived *effective stats*, including class affinities. */
export function apprenticePrice(rank: MartialRankTier, days: ApprenticeDays, stats: StatBlock): number {
  const base = APPRENTICE_RULES.baseDayPrice * rank ** APPRENTICE_RULES.rankPriceExponent * days * APPRENTICE_RULES.daysDiscount[days];
  return Math.max(1, Math.ceil(base * (1 - priceDiscountOf(stats))));
}

/** Flat scaling: high ranks can fight wild monsters, low ranks die quickly. */
export function apprenticeVitals(rank: number, xp = 0) {
  const training = Math.max(0, apprenticeLevel(rank, xp) - Math.max(1, rank * 8));
  return {
    hp: Math.round(30 + 22 * rank * rank + training * 12),
    damage: Math.round(APPRENTICE_RULES.monsterDamage * (0.4 + rank * rank * 0.22) * (1 + training * .016)),
    speed: 2.6 + rank * 0.13,
  };
}
export interface HireApprenticeRequest { trainer: ApprenticeTrainer; rank: MartialRankTier; days: ApprenticeDays; name?: string; requestId: string }
export interface RenameApprenticeRequest { name: string; requestId: string }
export type HireApprenticeResponse =
  | { ok: true; progress: ProgressDoc; price: number; duplicate?: boolean }
  | { ok: false; error: string };
export const APPRENTICE_MESSAGES = {
  hire: "apprentice:hire",
  rename: "apprentice:rename",
  /** Server → room; clients render a real, sync'd body. */
  death: "apprentice:death",
} as const;

/** Weapon draw state is server-owned and replicated; capital duels remain separate. */
export const WEAPON_RULES = { sheatheAfterMs: 6500 } as const;
/** Simulation timestamps are in seconds; never use a client-side time to determine drawing. */
export const weaponOutInCombat = (simSeconds: number, combatUntil: number, alive: boolean) =>
  alive && Number.isFinite(simSeconds) && Number.isFinite(combatUntil) && simSeconds < combatUntil;
/** Capital combat timestamps are epoch milliseconds; the server expires the draw flag. */
export const weaponOutInCapital = (nowMs: number, untilMs: number) =>
  Number.isFinite(nowMs) && Number.isFinite(untilMs) && nowMs < untilMs;
