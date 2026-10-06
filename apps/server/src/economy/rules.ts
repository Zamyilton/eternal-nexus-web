// The hub's economy rules as pure functions: given a Legend's saved progress,
// return the new progress and a ledger entry, or a reason the request is
// refused. The store (Firestore or in-memory) runs them inside a transaction,
// so the check and the write can never interleave with another request.

import {
  ADMIN_GRANT_MAX,
  ITEMS,
  SKILLS,
  STARTING_NEXIUM,
  type ClassId,
  type LedgerEntry,
  type LootDrop,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import { addLoot, buyStackable } from "./growth";

export type LedgerDraft = Omit<LedgerEntry, "at">;

export type Outcome = { ok: true; progress: ProgressDoc; entry?: LedgerDraft; changed: boolean } | { ok: false; error: string };

const clone = (p: ProgressDoc): ProgressDoc => structuredClone(p);
const refuse = (error: string): Outcome => ({ ok: false, error });

/** Canon "Initial Spawn": every Legend gets the starting Nexium exactly once. */
export function grantStartingNexium(current: ProgressDoc): Outcome {
  if (current.grants.initialSpawn) return { ok: true, progress: current, changed: false };
  const p = clone(current);
  p.nexium += STARTING_NEXIUM;
  p.grants.initialSpawn = true;
  // A brand-new Legend: show the controls card on this first visit, until they close it.
  p.grants.controlsCard = false;
  return {
    ok: true,
    progress: p,
    changed: true,
    entry: { kind: "grant", ref: "initial-spawn", quantity: 1, nexium: STARTING_NEXIUM, balanceAfter: p.nexium },
  };
}

/** The first-visit controls card was closed: it never shows again. */
export function markControlsSeen(current: ProgressDoc): Outcome {
  if (current.grants.controlsCard !== false) return { ok: true, progress: current, changed: false };
  const p = clone(current);
  p.grants.controlsCard = true;
  return { ok: true, progress: p, changed: true };
}

export function learnSkill(current: ProgressDoc, classId: ClassId, skillId: string): Outcome {
  const skill = SKILLS[skillId];
  if (!skill) return refuse("That skill isn't taught here.");
  if (skill.classId !== classId) return refuse("Your mana circuit rejects skills from another class.");
  if (current.skills.includes(skillId)) return refuse("You already know this skill.");
  if (current.nexium < skill.price) return refuse("Not enough Nexium.");
  const p = clone(current);
  p.nexium -= skill.price;
  p.skills.push(skillId);
  return {
    ok: true,
    progress: p,
    changed: true,
    entry: { kind: "skill", ref: skillId, quantity: 1, nexium: -skill.price, balanceAfter: p.nexium },
  };
}

/** Potions and Rune Dust (growth.ts buyStackable). */
export function buyItem(current: ProgressDoc, itemId: string, quantity: number): Outcome {
  return buyStackable(current, itemId, quantity);
}

/* ---------- Terra dungeon ---------- */

/** Portal Gate fee to Terra (canon: portals charge Nexium). Waived when the Legend can't pay, so nobody is stranded. */
export function chargePortal(current: ProgressDoc, route: string, fee: number): Outcome & { charged?: number } {
  if (fee <= 0 || current.nexium < fee) return { ok: true, progress: current, changed: false, charged: 0 };
  const p = clone(current);
  p.nexium -= fee;
  return {
    ok: true,
    progress: p,
    changed: true,
    charged: fee,
    entry: { kind: "portal", ref: route, quantity: 1, nexium: -fee, balanceAfter: p.nexium },
  };
}

/**
 * Banks a run's uncollected Nexium and loot (leaving Terra, or reaching a
 * checkpoint floor, which is also saved). Loot that doesn't fit is sold on the spot.
 */
export function bankRun(current: ProgressDoc, runRef: string, amount: number, checkpointFloor = 0, loot: LootDrop[] = []): Outcome {
  if (!Number.isInteger(amount) || amount < 0) return refuse("Bad amount.");
  const newCheckpoint = Math.max(current.checkpointFloor, checkpointFloor);
  if (amount === 0 && !loot.length && newCheckpoint === current.checkpointFloor) return { ok: true, progress: current, changed: false };
  const p = clone(current);
  amount += addLoot(p, loot);
  p.nexium += amount;
  p.checkpointFloor = newCheckpoint;
  return {
    ok: true,
    progress: p,
    changed: true,
    ...(amount > 0 ? { entry: { kind: "run" as const, ref: runRef, quantity: 1, nexium: amount, balanceAfter: p.nexium } } : {}),
  };
}

/** Drinks one potion from the bag. */
export function consumePotion(current: ProgressDoc, itemId: string): Outcome {
  const item = ITEMS[itemId];
  if (item?.kind !== "potion") return refuse("That isn't a potion.");
  const owned = current.inventory[itemId] ?? 0;
  if (owned < 1) return refuse(`No ${item.name}s left.`);
  const p = clone(current);
  if (owned === 1) delete p.inventory[itemId];
  else p.inventory[itemId] = owned - 1;
  return { ok: true, progress: p, changed: true };
}

/** Owner tool: adds banked Nexium (logged in adminLog by the room, and in the ledger here). */
export function adminGrant(current: ProgressDoc, amount: number, byUid: string): Outcome {
  if (!Number.isInteger(amount) || amount < 1 || amount > ADMIN_GRANT_MAX)
    return refuse(`Grant 1 to ${ADMIN_GRANT_MAX.toLocaleString()} Nexium.`);
  const p = clone(current);
  p.nexium += amount;
  return {
    ok: true,
    progress: p,
    changed: true,
    entry: { kind: "admin", ref: `grant-by-${byUid}`, quantity: 1, nexium: amount, balanceAfter: p.nexium },
  };
}

/** Reads progress without changing it. */
export const readOnly = (current: ProgressDoc): Outcome => ({ ok: true, progress: current, changed: false });

/** A Revival Charm in Terra: its price comes out of the bank (economy.ts revivalCost). */
export function reviveRule(current: ProgressDoc, cost: number, ref: string): Outcome {
  if (current.nexium < cost)
    return refuse(`A Revival Charm costs ${cost.toLocaleString()} Nexium here; you have ${current.nexium.toLocaleString()} banked.`);
  const p = clone(current);
  p.nexium -= cost;
  return { ok: true, progress: p, changed: true, entry: { kind: "revive", ref, quantity: 1, nexium: -cost, balanceAfter: p.nexium } };
}

/** Gives a Revival Charm's price back (the Legend couldn't be got up after paying). */
export function refundRevive(current: ProgressDoc, cost: number, ref: string): Outcome {
  const p = clone(current);
  p.nexium += cost;
  return { ok: true, progress: p, changed: true, entry: { kind: "revive", ref: `${ref}:refund`, quantity: 1, nexium: cost, balanceAfter: p.nexium } };
}
