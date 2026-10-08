// Karma, bounties and the wilds' banking as pure functions on a Legend's saved
// progress (like economy/rules.ts). Canon (docs/canon.md → PvP Rules &
// Consequences) decides what happens; wilds/pvp.ts holds the numbers.

import {
  KARMA,
  PVP_RULES,
  bountyFor,
  bountyNow,
  clampKarma,
  redemptionFee,
  standingOf,
  watDay,
  type LootDrop,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import { addLoot } from "./growth";
import type { Outcome } from "./rules";

const clone = (p: ProgressDoc): ProgressDoc => structuredClone(p);
const refuse = (error: string): Outcome => ({ ok: false, error });

/** A bounty that has decayed away is gone. */
function tidyBounty(p: ProgressDoc, now: number) {
  if (p.bounty && bountyNow(p.bounty, now) <= 0) delete p.bounty;
}

/** What the wilds carried out (Nexium and loot) is banked: walking back through the gate, falling, or leaving. */
export function bankWilds(current: ProgressDoc, ref: string, nexium: number, loot: LootDrop[]): Outcome {
  if (!Number.isInteger(nexium) || nexium < 0) return refuse("Bad amount.");
  if (nexium === 0 && !loot.length) return { ok: true, progress: current, changed: false };
  const p = clone(current);
  const amount = nexium + addLoot(p, loot);
  p.nexium += amount;
  return {
    ok: true,
    progress: p,
    changed: true,
    ...(amount > 0 ? { entry: { kind: "wilds" as const, ref, quantity: 1, nexium: amount, balanceAfter: p.nexium } } : {}),
  };
}

/** How the killer's standing changes for a kill (canon: Karma & Bounty System). */
export type KillVerdict =
  /** The victim had a bounty: sanctioned, the killer collects it. */
  | { kind: "bounty"; amount: number }
  /** The victim struck first: self-defence, nothing changes. */
  | { kind: "provoked" }
  /** An unprovoked kill of a Marked Legend without a bounty (canon is silent: still wrong, less so). */
  | { kind: "marked" }
  /** An unprovoked kill of a neutral or good-karma Legend: a bounty (unless it's the same victim again soon). */
  | { kind: "unprovoked"; repeat: boolean };

export function judgeKill(victim: ProgressDoc, provoked: boolean, repeat: boolean, now: number): KillVerdict {
  const bounty = bountyNow(victim.bounty, now);
  if (bounty > 0) return { kind: "bounty", amount: bounty };
  if (provoked) return { kind: "provoked" };
  if (standingOf(victim.karma ?? 0) === "marked") return { kind: "marked" };
  return { kind: "unprovoked", repeat };
}

/** The killer's side of a kill. */
export function killerRule(current: ProgressDoc, verdict: KillVerdict, victimName: string, now: number): Outcome {
  const p = clone(current);
  tidyBounty(p, now);
  let entry: Extract<Outcome, { ok: true }>["entry"];
  switch (verdict.kind) {
    case "bounty":
      // Canon: the posted reward, a karma boost, no penalty however it was done.
      p.nexium += verdict.amount;
      p.karma = clampKarma((p.karma ?? 0) + KARMA.bountyKill);
      // The bounties-claimed board (leaderboards.ts).
      p.records = { ...p.records, bounties: (p.records?.bounties ?? 0) + 1 };
      entry = { kind: "bounty", ref: `bounty-on-${victimName}`, quantity: 1, nexium: verdict.amount, balanceAfter: p.nexium };
      break;
    case "provoked":
      return { ok: true, progress: current, changed: false };
    case "marked":
      p.karma = clampKarma((p.karma ?? 0) + KARMA.markedKill);
      break;
    case "unprovoked": {
      p.karma = clampKarma((p.karma ?? 0) + KARMA.unprovokedKill);
      if (!verdict.repeat || !p.bounty) {
        const kills = (p.bounty?.kills ?? 0) + 1;
        p.bounty = { amount: bountyFor(kills), kills, since: p.bounty?.since ?? now, lastKillAt: now };
      } else {
        // Same victim again soon: no bigger bounty, but the clock on it starts again.
        p.bounty = { ...p.bounty, lastKillAt: now };
      }
      break;
    }
  }
  return { ok: true, progress: p, changed: true, ...(entry ? { entry } : {}) };
}

/** The victim's side: a bounty on them is claimed (it's gone). */
export function bountyClaimedRule(current: ProgressDoc): Outcome {
  if (!current.bounty) return { ok: true, progress: current, changed: false };
  const p = clone(current);
  delete p.bounty;
  return { ok: true, progress: p, changed: true };
}

/** Canon: the Redemption Fee at the Enforcers' Bureau removes the bounty (karma recovers only slowly). */
export function redeemRule(current: ProgressDoc, now: number): Outcome & { fee?: number } {
  const amount = bountyNow(current.bounty, now);
  if (amount <= 0) return refuse("There's no bounty on you.");
  const fee = redemptionFee(amount);
  if (current.nexium < fee) return refuse(`The Redemption Fee is ${fee.toLocaleString()} Nexium; you have ${current.nexium.toLocaleString()} banked.`);
  const p = clone(current);
  p.nexium -= fee;
  delete p.bounty;
  return { ok: true, progress: p, changed: true, fee, entry: { kind: "redemption", ref: "enforcers-bureau", quantity: 1, nexium: -fee, balanceAfter: p.nexium } };
}

/** Karma from positive actions (monsters defeated, others healed), capped per day (canon: recovery is slow). */
export function karmaGainRule(current: ProgressDoc, amount: number, now: number): Outcome {
  if (amount <= 0) return { ok: true, progress: current, changed: false };
  const day = watDay(now);
  const gained = current.karmaDay?.day === day ? current.karmaDay.gained : 0;
  const room = Math.max(0, KARMA.dailyGainCap - gained);
  const add = Math.min(room, amount);
  if (add <= 0 || (current.karma ?? 0) >= KARMA.max) return { ok: true, progress: current, changed: false };
  const p = clone(current);
  p.karma = clampKarma((p.karma ?? 0) + add);
  p.karmaDay = { day, gained: gained + add };
  return { ok: true, progress: p, changed: true };
}

/** Is this Legend protected as a newcomer (can't fight other Legends)? */
export const isNewcomer = (level: number) => level < PVP_RULES.minLevel;
