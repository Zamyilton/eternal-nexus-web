// The hub's economy rules as pure functions: given a Legend's saved progress,
// return the new progress and a ledger entry, or a reason the request is
// refused. The store (Firestore or in-memory) runs them inside a transaction,
// so the check and the write can never interleave with another request.

import {
  ADMIN_GRANT_MAX,
  GEAR_SLOTS,
  ITEMS,
  SKILLS,
  STARTING_NEXIUM,
  ECONOMY_TUNING,
  effectiveStats,
  marketPrice,
  type ClassId,
  type GearSlot,
  type LedgerEntry,
  type ProgressDoc,
} from "@eternal-nexus/shared";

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
  return {
    ok: true,
    progress: p,
    changed: true,
    entry: { kind: "grant", ref: "initial-spawn", quantity: 1, nexium: STARTING_NEXIUM, balanceAfter: p.nexium },
  };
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

export function buyItem(current: ProgressDoc, itemId: string, quantity: number): Outcome {
  const item = ITEMS[itemId];
  if (!item) return refuse("That item isn't sold here.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > ECONOMY_TUNING.maxPerPurchase)
    return refuse("Choose a quantity from 1 to 10.");
  const owned = current.inventory[itemId] ?? 0;
  if (owned + quantity > item.maxStack) {
    return refuse(item.maxStack === 1 ? "You already own this." : `You can carry at most ${item.maxStack}.`);
  }
  // Price uses the Legend's own stats plus equipped gear (Charisma discount).
  const unit = marketPrice(item, effectiveStats(current.stats, current.equipped));
  const total = unit * quantity;
  if (current.nexium < total) return refuse("Not enough Nexium.");
  const p = clone(current);
  p.nexium -= total;
  p.inventory[itemId] = owned + quantity;
  return {
    ok: true,
    progress: p,
    changed: true,
    entry: { kind: "item", ref: itemId, quantity, nexium: -total, balanceAfter: p.nexium },
  };
}

/** Equip an owned piece of gear (its slot comes from the item), or empty a slot with itemId null. */
export function equip(current: ProgressDoc, request: { itemId: string } | { slot: GearSlot; itemId: null }): Outcome {
  const p = clone(current);
  if (request.itemId === null) {
    if (!("slot" in request) || !GEAR_SLOTS.includes(request.slot)) return refuse("Unknown gear slot.");
    if (!p.equipped[request.slot]) return { ok: true, progress: current, changed: false };
    delete p.equipped[request.slot];
    return { ok: true, progress: p, changed: true };
  }
  const item = ITEMS[request.itemId];
  if (item?.kind !== "gear") return refuse("That can't be equipped.");
  if (!current.inventory[item.id]) return refuse("You don't own that.");
  if (p.equipped[item.slot] === item.id) return { ok: true, progress: current, changed: false };
  p.equipped[item.slot] = item.id;
  return { ok: true, progress: p, changed: true };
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

/** Banks a run's uncollected Nexium (leaving Terra, or reaching a checkpoint floor, which is also saved). */
export function bankRun(current: ProgressDoc, runRef: string, amount: number, checkpointFloor = 0): Outcome {
  if (!Number.isInteger(amount) || amount < 0) return refuse("Bad amount.");
  const newCheckpoint = Math.max(current.checkpointFloor, checkpointFloor);
  if (amount === 0 && newCheckpoint === current.checkpointFloor) return { ok: true, progress: current, changed: false };
  const p = clone(current);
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
