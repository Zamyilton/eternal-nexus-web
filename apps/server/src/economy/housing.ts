// Player houses as pure functions on a Legend's saved progress (like
// economy/rules.ts): buying, upgrading, registering a wilds house in the
// capital, repairs, raid damage, and who may come in. The store runs them in
// a transaction, so Nexium and the house always change together. The numbers
// are in packages/shared/src/housing/prices.ts.

import {
  HOUSES,
  HOUSING_RULES,
  buyBlock,
  housePrice,
  houseRef,
  isHouseAccess,
  normalizeHouse,
  placeOf,
  refitDecor,
  registrationQuote,
  repairQuote,
  upgradeQuote,
  type HouseTypeId,
  type HousingZone,
  type OwnedHouse,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import type { Outcome } from "./rules";

const clone = (p: ProgressDoc): ProgressDoc => structuredClone(p);
const refuse = (error: string): Outcome => ({ ok: false, error });
const unchanged = (p: ProgressDoc): Outcome => ({ ok: true, progress: p, changed: false });

/** The Legend's house, tidied (undefined: they own none). */
export const houseOf = (p: ProgressDoc): OwnedHouse | undefined => normalizeHouse(p.house);

/** Buys a house at a plot in `zone` (capital or wilds price); it's registered where it was bought. */
export function buyHouseRule(current: ProgressDoc, type: HouseTypeId, zone: HousingZone, now: number): Outcome {
  if (!(type in HOUSES)) return refuse("There's no such house.");
  const why = buyBlock(houseOf(current), type, zone);
  if (why) return refuse(why);
  const place = placeOf(zone);
  const price = housePrice(type, place)!;
  if (current.nexium < price) return refuse(`Not enough Nexium: the ${HOUSES[type].name} costs ${price.toLocaleString()}.`);
  const p = clone(current);
  p.nexium -= price;
  p.house = { type, registered: place, condition: 100, access: "friends", invites: [], boughtAt: now };
  return { ok: true, progress: p, changed: true, entry: { kind: "house", ref: houseRef("buy", type), quantity: 1, nexium: -price, balanceAfter: p.nexium } };
}

/**
 * Upgrades to a bigger house at this zone's price, less part of the old
 * house's value. The new house is registered where it was bought (a wilds
 * upgrade of a capital house is a wilds house: it was sold at the wilds price).
 * Condition, access and invites carry over; the new house starts repaired.
 */
export function upgradeHouseRule(current: ProgressDoc, to: HouseTypeId, zone: HousingZone): Outcome {
  const owned = houseOf(current);
  if (!owned) return refuse("You don't own a house yet. Buy one first.");
  if (!(to in HOUSES)) return refuse("There's no such house.");
  const q = upgradeQuote(owned, to, zone);
  if ("error" in q) return refuse(q.error);
  if (current.nexium < q.cost) return refuse(`Not enough Nexium: the upgrade costs ${q.cost.toLocaleString()}.`);
  const p = clone(current);
  p.nexium -= q.cost;
  // Its furniture is rearranged for the new house: what was bought or gifted goes to storage.
  p.house = { ...owned, type: to, registered: placeOf(zone), condition: 100, ...(owned.decor ? { decor: refitDecor(owned.decor, to) } : {}) };
  return { ok: true, progress: p, changed: true, entry: { kind: "house", ref: houseRef("upgrade", to), quantity: 1, nexium: -q.cost, balanceAfter: p.nexium } };
}

/** Registers a wilds house in the capital (paying the difference between its prices): it can then stand anywhere. */
export function registerHouseRule(current: ProgressDoc): Outcome {
  const owned = houseOf(current);
  if (!owned) return refuse("You don't own a house.");
  const fee = registrationQuote(owned);
  if (fee === null) return refuse("Your house is already registered in the capital.");
  if (current.nexium < fee) return refuse(`Not enough Nexium: registering costs ${fee.toLocaleString()}.`);
  const p = clone(current);
  p.nexium -= fee;
  p.house = { ...owned, registered: "capital" };
  return { ok: true, progress: p, changed: true, entry: { kind: "house", ref: houseRef("register", owned.type), quantity: 1, nexium: -fee, balanceAfter: p.nexium } };
}

/** A full repair (raids in the wilds wear houses down). */
export function repairHouseRule(current: ProgressDoc): Outcome {
  const owned = houseOf(current);
  if (!owned) return refuse("You don't own a house.");
  const cost = repairQuote(owned);
  if (cost <= 0) return refuse("Your house doesn't need repairs.");
  if (current.nexium < cost) return refuse(`Not enough Nexium: repairs cost ${cost.toLocaleString()}.`);
  const p = clone(current);
  p.nexium -= cost;
  p.house = { ...owned, condition: 100 };
  return { ok: true, progress: p, changed: true, entry: { kind: "house", ref: houseRef("repair", owned.type), quantity: 1, nexium: -cost, balanceAfter: p.nexium } };
}

/** Raid damage: condition falls by `points`, never below HOUSING_RULES.minCondition (houses are never destroyed). */
export function damageHouseRule(current: ProgressDoc, points: number): Outcome {
  const owned = houseOf(current);
  if (!owned || !Number.isFinite(points) || points <= 0) return unchanged(current);
  const condition = Math.max(HOUSING_RULES.minCondition, owned.condition - Math.round(points));
  if (condition === owned.condition) return unchanged(current);
  const p = clone(current);
  p.house = { ...owned, condition };
  return { ok: true, progress: p, changed: true };
}

/** Who may come in. */
export function houseAccessRule(current: ProgressDoc, access: unknown): Outcome {
  const owned = houseOf(current);
  if (!owned) return refuse("You don't own a house.");
  if (!isHouseAccess(access)) return refuse("Bad request.");
  if (owned.access === access) return unchanged(current);
  const p = clone(current);
  p.house = { ...owned, access };
  return { ok: true, progress: p, changed: true };
}

/** Adds a Legend to the invite list (always allowed in). */
export function inviteRule(current: ProgressDoc, ownerUid: string, guest: { uid: string; name: string }): Outcome {
  const owned = houseOf(current);
  if (!owned) return refuse("You don't own a house.");
  if (guest.uid === ownerUid) return refuse("It's your own house.");
  if (owned.invites.some((i) => i.uid === guest.uid)) return refuse(`${guest.name} is already invited.`);
  if (owned.invites.length >= HOUSING_RULES.maxInvites) return refuse(`Your invite list is full (${HOUSING_RULES.maxInvites}). Take an invite back first.`);
  const p = clone(current);
  p.house = { ...owned, invites: [...owned.invites, { uid: guest.uid, name: guest.name }] };
  return { ok: true, progress: p, changed: true };
}

/** Takes an invite back (by name, as the list shows it). */
export function uninviteRule(current: ProgressDoc, name: string): Outcome {
  const owned = houseOf(current);
  if (!owned) return refuse("You don't own a house.");
  const key = name.trim().toLowerCase();
  if (!owned.invites.some((i) => i.name.toLowerCase() === key)) return refuse(`${name.trim()} isn't on your invite list.`);
  const p = clone(current);
  p.house = { ...owned, invites: owned.invites.filter((i) => i.name.toLowerCase() !== key) };
  return { ok: true, progress: p, changed: true };
}
