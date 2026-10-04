// The hub's economy rules as pure functions: given a Legend's saved progress,
// return the new progress and a ledger entry, or a reason the request is
// refused. The store (Firestore or in-memory) runs them inside a transaction,
// so the check and the write can never interleave with another request.

import {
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
