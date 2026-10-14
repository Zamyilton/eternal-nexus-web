// All apprentice charges and ownership changes are server-side progress mutations.
// A dead body keeps its death marker; its remaining hire time never yields refunds.
import {
  apprenticeActive, apprenticePrice, isApprenticeDays, isApprenticeRank,
  isApprenticeTrainer, apprenticeRankAllowed, validApprenticeName, buildOf, type ApprenticeState, type HireApprenticeRequest,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import type { Outcome } from "./rules";

export function hireApprenticeRule(
  hire: HireApprenticeRequest, now: number, id: string,
): (current: ProgressDoc) => Outcome & { price?: number } {
  return (current) => {
    if (!isApprenticeTrainer(hire.trainer) || !isApprenticeRank(hire.rank) || !isApprenticeDays(hire.days))
      return { ok: false, error: "Choose an available instructor, rank and hire period." };
    if (!apprenticeRankAllowed(current.martialRank, hire.rank))
      return { ok: false, error: "Only Legends above Novice Channeler can hire, and only an apprentice strictly below their own Martial Arts rank." };
    if (hire.name !== undefined && !validApprenticeName(hire.name))
      return { ok: false, error: "Name must be 2–22 letters, numbers, spaces, hyphens or apostrophes." };
    if (apprenticeActive(current.apprentice, now))
      return { ok: false, error: "You already have an active apprentice. Only one can accompany you." };
    const price = apprenticePrice(hire.rank, hire.days, buildOf(current).stats);
    if (current.nexium < price)
      return { ok: false, error: `Hiring this apprentice costs ${price.toLocaleString()} Nexium.` };
    const p = structuredClone(current);
    p.nexium -= price;
    const a: ApprenticeState = {
      id, trainer: hire.trainer, rank: hire.rank, hiredAt: now,
      ...(hire.name ? { name: hire.name.trim() } : {}),
      expiresAt: now + hire.days * 86_400_000,
    };
    p.apprentice = a;
    return { ok: true, progress: p, changed: true, price,
      entry: { kind: "apprentice", ref: `${a.trainer}:${a.rank}:${hire.days}`, quantity: 1, nexium: -price, balanceAfter: p.nexium } };
  };
}

/** The one permanent death transition; a stale defeated apprentice cannot kill a replacement. */
export function killApprenticeRule(id: string, now: number): (current: ProgressDoc) => Outcome {
  return (current) => {
    const currentHire = current.apprentice;
    if (!currentHire || currentHire.id !== id || currentHire.diedAt || currentHire.expiresAt <= now)
      return { ok: true, progress: current, changed: false };
    const p = structuredClone(current);
    p.apprentice = { ...currentHire, diedAt: now };
    return { ok: true, progress: p, changed: true };
  };
}

/** Owner-only rename: call through the authenticated session and one server
 * mutation. The stored name follows the same hire across all rooms. */
export function renameApprenticeRule(name: string, now = Date.now()): (current: ProgressDoc) => Outcome {
  return current => {
    if (!validApprenticeName(name)) return { ok: false, error: "Name must be 2–22 letters, numbers, spaces, hyphens or apostrophes." };
    if (!apprenticeActive(current.apprentice, now)) return { ok: false, error: "You have no living apprentice to name." };
    const next = structuredClone(current);
    next.apprentice = { ...current.apprentice, name: name.trim() };
    return { ok: true, changed: true, progress: next };
  };
}

/** Persist training awarded for a confirmed monster killing blow. A killed,
 * expired or replaced hire can never collect XP from a delayed room event. */
export function awardApprenticeXpRule(id: string, amount: number, now = Date.now()): (p: ProgressDoc) => Outcome {
  return current => {
    if (!apprenticeActive(current.apprentice, now) || current.apprentice.id !== id ||
        !Number.isSafeInteger(amount) || amount < 1 || amount > 1_000_000)
      return { ok: true, changed: false, progress: current };
    const next = structuredClone(current);
    next.apprentice = { ...current.apprentice, xp: Math.min(100_000_000, (current.apprentice.xp ?? 0) + amount) };
    return { ok: true, changed: true, progress: next };
  };
}
