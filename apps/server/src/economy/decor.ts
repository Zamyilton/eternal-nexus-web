// Interior decorating as pure functions on a Legend's saved progress (like
// economy/housing.ts): writing a house's decor (with Nexium for buying and
// selling back), decor gifts, the house chest, resting in a bed and eating
// in a kitchen. The store runs them in a transaction. While a house is
// loaded its decor lives in the room's memory (housing/decorDesk.ts) and
// every write saves the whole of it; numbers are in
// packages/shared/src/housing/decorCatalogue.ts.

import {
  DECOR,
  DECOR_RULES,
  bagCapacity,
  normalizeHouse,
  type DecorGift,
  type GearInstance,
  type HouseDecor,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import type { Outcome } from "./rules";

const clone = (p: ProgressDoc): ProgressDoc => structuredClone(p);
const refuse = (error: string): Outcome => ({ ok: false, error });

/**
 * Saves the house's decor as it is in the room's memory (`decor` is read
 * when the rule runs), with `nexium` added (negative: spent). Refused if
 * the house is gone or has changed shape since (an upgrade elsewhere).
 */
export function writeDecorRule(decor: () => HouseDecor, nexium = 0, ref = ""): (current: ProgressDoc) => Outcome {
  return (current) => {
    const house = normalizeHouse(current.house);
    const d = decor();
    if (!house || house.type !== d.layout) return refuse("Your house has changed. Go in again.");
    if (nexium < 0 && current.nexium < -nexium) return refuse(`Not enough Nexium: that costs ${(-nexium).toLocaleString()}.`);
    const p = clone(current);
    p.nexium += nexium;
    p.house = { ...house, decor: structuredClone(d) };
    return {
      ok: true,
      progress: p,
      changed: true,
      ...(nexium !== 0 ? { entry: { kind: "decor" as const, ref, quantity: 1, nexium, balanceAfter: p.nexium } } : {}),
    };
  };
}

/** Saves the decor and moves waiting gifts into storage (`take` turns them into stored items with fresh ids). */
export function saveDecorRule(decor: () => HouseDecor, take: (gifts: DecorGift[]) => HouseDecor): (current: ProgressDoc) => Outcome {
  return (current) => {
    const house = normalizeHouse(current.house);
    const d = decor();
    if (!house || house.type !== d.layout) return { ok: true, progress: current, changed: false };
    const p = clone(current);
    const { gifts: _gifts, ...rest } = house;
    p.house = { ...rest, decor: structuredClone(house.gifts?.length ? take(house.gifts) : d) };
    return { ok: true, progress: p, changed: true };
  };
}

/** A decor gift lands with a Legend (they must own a house; it waits until their house is next loaded). */
export function receiveGiftRule(gift: DecorGift): (current: ProgressDoc) => Outcome {
  return (current) => {
    const house = normalizeHouse(current.house);
    if (!house) return refuse("They don't own a house yet, so there's nowhere to put it.");
    const waiting = house.gifts ?? [];
    const stored = (house.decor?.stored.length ?? 0) + waiting.length;
    if (stored >= DECOR_RULES.maxStored) return refuse("Their house storage is full.");
    const p = clone(current);
    p.house = { ...house, gifts: [...waiting, gift] };
    return { ok: true, progress: p, changed: true };
  };
}

/** Counts a gift sent today (DECOR_RULES.giftsPerDay) and saves the giver's decor without it. */
export function sendGiftRule(decor: () => HouseDecor, day: number): (current: ProgressDoc) => Outcome {
  return (current) => {
    const sent = current.decorGifts?.day === day ? current.decorGifts.sent : 0;
    if (sent >= DECOR_RULES.giftsPerDay) return refuse(`You've sent ${DECOR_RULES.giftsPerDay} gifts today. Try again tomorrow.`);
    const out = writeDecorRule(decor)(current);
    if (!out.ok) return out;
    out.progress.decorGifts = { day, sent: sent + 1 };
    return out;
  };
}

/** Decor gifts the owner can still send today. */
export const giftsLeft = (p: ProgressDoc, day: number) => DECOR_RULES.giftsPerDay - (p.decorGifts?.day === day ? p.decorGifts.sent : 0);

/**
 * Into the house chest from the bag (`count` of a stackable, or one piece of
 * gear that isn't worn). The decor already holds it (memory); this takes it
 * from the bag and saves both together.
 */
export function chestPutRule(decor: () => HouseDecor, what: { item?: string; gearId?: string; count?: number }): (current: ProgressDoc) => Outcome {
  return (current) => {
    const p = clone(current);
    if (what.gearId) {
      const i = p.gear.findIndex((g) => g.id === what.gearId);
      if (i < 0) return refuse("That isn't in your bag.");
      if (Object.values(p.equipped).includes(what.gearId)) return refuse("Take it off first.");
      p.gear.splice(i, 1);
    } else if (what.item) {
      const have = p.inventory[what.item] ?? 0;
      const n = what.count ?? 1;
      if (have < n) return refuse("You don't have that many.");
      if (have === n) delete p.inventory[what.item];
      else p.inventory[what.item] = have - n;
    } else return refuse("Bad request.");
    return writeDecorRule(decor)(p);
  };
}

/** Out of the house chest into the bag (gear needs room in the bag). */
export function chestTakeRule(decor: () => HouseDecor, what: { item?: string; gear?: GearInstance; count?: number }): (current: ProgressDoc) => Outcome {
  return (current) => {
    const p = clone(current);
    if (what.gear) {
      if (p.gear.length >= bagCapacity(p)) return refuse("Your gear bag is full.");
      if (p.gear.some((g) => g.id === what.gear!.id)) return refuse("That's already in your bag.");
      p.gear.push(what.gear);
    } else if (what.item) {
      p.inventory[what.item] = (p.inventory[what.item] ?? 0) + (what.count ?? 1);
    } else return refuse("Bad request.");
    return writeDecorRule(decor)(p);
  };
}

/**
 * Slept in a bed: the checkpoint (their own house only), and the well-rested
 * bonus once a game day. `owner`: the house's owner's uid.
 */
export function restRule(uid: string, owner: string, itemId: string, pct: number, now: number, day: number, granted: { rested: boolean }): (current: ProgressDoc) => Outcome {
  return (current) => {
    const p = clone(current);
    if (owner === uid) p.rest = { owner, itemId, at: now };
    granted.rested = p.homeBuffs?.rested?.day !== day;
    if (granted.rested) p.homeBuffs = { ...p.homeBuffs, rested: { pct, until: now + DECOR_RULES.restedMinutes * 60_000, day } };
    return { ok: true, progress: p, changed: true };
  };
}

/** Ate in a furnished kitchen: well fed, once a game day. */
export function fedRule(now: number, day: number): (current: ProgressDoc) => Outcome {
  return (current) => {
    if (current.homeBuffs?.fed?.day === day) return refuse("You've already eaten well today.");
    const p = clone(current);
    p.homeBuffs = { ...p.homeBuffs, fed: { until: now + DECOR_RULES.fedMinutes * 60_000, day } };
    return { ok: true, progress: p, changed: true };
  };
}

/** Is this a catalogue item that can be bought? */
export const buyable = (kind: string) => DECOR[kind]?.price != null;
