// Player houses: what a Legend owns (saved in their progress, written by the
// server only), the rules the server applies, and the messages between the
// game and the rooms that host plots (the capital and each wilds zone).

import { HOUSING_RULES } from "./prices";
import {
  HOUSES,
  housePrice,
  isHouseTypeId,
  registrationFee,
  repairPerPoint,
  upgradeCredit,
  type HouseTypeId,
} from "./catalogue";
import { DOOR_REACH } from "./interiors";
import { normalizeDecor, normalizeGifts, type DecorGift, type HouseDecor } from "./decor";
import { placeOf, plotFrame, type HousingPlace, type HousingZone, type Plot } from "./plots";
import type { ProgressDoc } from "../legend";

/** Who may come in: only the owner and invited Legends, friends too, or everyone. */
export type HouseAccess = "locked" | "friends" | "public";
export const HOUSE_ACCESS: readonly HouseAccess[] = ["locked", "friends", "public"];
export const isHouseAccess = (v: unknown): v is HouseAccess => v === "locked" || v === "friends" || v === "public";
export const ACCESS_LABEL: Record<HouseAccess, string> = {
  locked: "Locked (you and invited Legends)",
  friends: "Friends (and invited Legends)",
  public: "Open to everyone",
};

/** A Legend's house (one per Legend). Server only. */
export interface OwnedHouse {
  type: HouseTypeId;
  /** Where it's registered: "capital" houses stand anywhere; "wilds" houses only in the wilds until registered in the capital. */
  registered: HousingPlace;
  /** 0–100: raids in the wilds wear it down (never below HOUSING_RULES.minCondition); repairs restore it. */
  condition: number;
  access: HouseAccess;
  /** Legends who may always come in (by uid; name kept for display). */
  invites: Array<{ uid: string; name: string }>;
  boughtAt: number;
  /** Its furniture, storage, room purposes, doors, chest and decorators (housing/decor.ts); absent until first loaded. */
  decor?: HouseDecor;
  /** Decor gifts from other Legends, waiting to go into storage when the house is next loaded. */
  gifts?: DecorGift[];
}

export function normalizeHouse(v: unknown): OwnedHouse | undefined {
  if (!v || typeof v !== "object") return undefined;
  const h = v as Record<string, unknown>;
  if (!isHouseTypeId(h.type)) return undefined;
  const invites = Array.isArray(h.invites)
    ? (h.invites as unknown[])
        .filter((i): i is { uid: string; name: string } => !!i && typeof (i as { uid?: unknown }).uid === "string" && typeof (i as { name?: unknown }).name === "string")
        .slice(0, HOUSING_RULES.maxInvites)
        .map((i) => ({ uid: i.uid, name: i.name }))
    : [];
  const condition = typeof h.condition === "number" && Number.isFinite(h.condition) ? Math.max(HOUSING_RULES.minCondition, Math.min(100, Math.round(h.condition))) : 100;
  const decor = normalizeDecor(h.decor, h.type);
  const gifts = normalizeGifts(h.gifts);
  return {
    type: h.type,
    registered: h.registered === "wilds" ? "wilds" : "capital",
    condition,
    access: isHouseAccess(h.access) ? h.access : "friends",
    invites,
    boughtAt: typeof h.boughtAt === "number" ? h.boughtAt : 0,
    ...(decor ? { decor } : {}),
    ...(gifts.length ? { gifts } : {}),
  };
}

/** Can this house be loaded at a plot in this zone? */
export function canLoadIn(house: Pick<OwnedHouse, "registered">, zone: HousingZone): boolean {
  return house.registered === "capital" || zone !== "aetheria";
}

/** Why a house can't be bought here (null: it can), before Nexium is checked. */
export function buyBlock(owned: OwnedHouse | undefined, type: HouseTypeId, zone: HousingZone): string | null {
  if (owned) return "You already own a house. Load it, or upgrade it.";
  if (housePrice(type, placeOf(zone)) === null) return `${HOUSES[type].name}s are only sold in the capital.`;
  return null;
}

/** What upgrading to `to` costs here: its price here, less the credit for the old house (null: not possible). */
export function upgradeQuote(owned: OwnedHouse, to: HouseTypeId, zone: HousingZone): { cost: number; credit: number; price: number } | { error: string } {
  if (HOUSES[to].tier <= HOUSES[owned.type].tier) return { error: "Pick a bigger house to upgrade to." };
  const place = placeOf(zone);
  const price = housePrice(to, place);
  if (price === null) return { error: `${HOUSES[to].name}s are only sold in the capital.` };
  const credit = upgradeCredit(owned.type, owned.registered);
  return { cost: Math.max(0, price - credit), credit, price };
}

/** Registering a wilds house in the capital (null: already registered there). */
export function registrationQuote(owned: OwnedHouse): number | null {
  return owned.registered === "capital" ? null : registrationFee(owned.type);
}

/** What a full repair costs now (0: nothing to repair). */
export function repairQuote(owned: OwnedHouse): number {
  return Math.max(0, 100 - owned.condition) * repairPerPoint(owned.type);
}

/* ---------- Where things are on a plot ---------- */

/** How close to a plot's sign a Legend must stand to use it, metres. */
export const SIGN_REACH = 2.6;

/** The front door of the house on a plot (outside), and the way out of it. */
export function houseDoor(plot: Plot, type: HouseTypeId): { x: number; z: number; rotY: number } {
  const { fx, fz } = plotFrame(plot.rotY);
  const d = HOUSES[type].footprint + 0.6;
  return { x: plot.x + fx * d, z: plot.z + fz * d, rotY: plot.rotY };
}

export const nearSign = (plot: Plot, x: number, z: number) => Math.hypot(x - plot.sign.x, z - plot.sign.z) <= SIGN_REACH;
export const nearDoor = (plot: Plot, type: HouseTypeId, x: number, z: number) => {
  const d = houseDoor(plot, type);
  return Math.hypot(x - d.x, z - d.z) <= DOOR_REACH + 0.6;
};

/* ---------- Messages ---------- */

export const HOUSE_MESSAGES = {
  /** Client → room: buy a house at the plot whose sign they stand at (it's loaded there). Answer: HouseResponse. */
  buy: "house:buy",
  /** Client → room: load their house at a free plot (they stand at its sign). */
  load: "house:load",
  /** Client → room: take their house down (the plot is free again). */
  unload: "house:unload",
  /** Client → room: upgrade their house to a bigger one (at a sign: their own loaded plot, or any plot). */
  upgrade: "house:upgrade",
  /** Client → capital: register a wilds house in the capital, paying the difference. */
  register: "house:register",
  /** Client → room: repair their loaded house (wilds raids wear houses down). */
  repair: "house:repair",
  /** Client → room: go in through the door they stand at. Answer: HouseMoveResponse. */
  enter: "house:enter",
  /** Client → room: leave the house they're in (out through its front door). */
  exit: "house:exit",
  /** Client → room: walk to a room of the house they're in (the 2D view's way through the rooms). */
  room: "house:room",
  /** Owner → room: who may come in. */
  access: "house:access",
  /** Owner → room: invite a Legend by name (always allowed in), or take an invite back. */
  invite: "house:invite",
  uninvite: "house:uninvite",
  /** Owner → room: send a visitor out (they can't come back in for a while). */
  remove: "house:remove",
  /** Client → room: other copies of this zone with free plots (when every plot here is taken). Answer: CopiesResponse. */
  copies: "house:copies",
  /** Client → room: move to another copy to claim a plot there. Answer: MoveCopyResponse. */
  moveCopy: "house:moveCopy",
  /** Room → client: news about their house (a raid, a visitor removed, an invite). */
  notice: "house:notice",
} as const;

export interface HouseBuyRequest {
  plotId: string;
  type: HouseTypeId;
  requestId: string;
}
export interface HouseLoadRequest {
  plotId: string;
  requestId: string;
}
export interface HouseUpgradeRequest {
  type: HouseTypeId;
  requestId: string;
}
export interface HouseRequestId {
  requestId: string;
}
export interface HouseEnterRequest {
  plotId: string;
}
export interface HouseRoomRequest {
  room: number;
}
export interface HouseAccessRequest {
  access: HouseAccess;
}
export interface HouseNameRequest {
  name: string;
}
export interface MoveCopyRequest {
  copyId: string;
}

export type HouseResponse = { ok: true; progress: ProgressDoc; note?: string } | { ok: false; error: string };
/** Showing a visitor out. */
export type HouseNoteResponse = { ok: true; note: string } | { ok: false; error: string };
/** Entering, leaving or walking to a room: where the Legend is now. */
export type HouseMoveResponse = { ok: true; x: number; z: number; rotY: number; inside: string } | { ok: false; error: string };
export interface CopyInfo {
  copyId: string;
  /** "Copy 2". */
  label: string;
  freePlots: number;
  /** Legends in it now. */
  legends: number;
}
export type CopiesResponse = { ok: true; here: { label: string; freePlots: number }; others: CopyInfo[] } | { ok: false; error: string };
/** The capital: join this copy (the page reloads into it). The wilds: a ticket for it. */
export type MoveCopyResponse = { ok: true; copyId: string; ticket?: string; plotId?: string } | { ok: false; error: string };

export interface HouseNotice {
  text: string;
  kind: "raid" | "removed" | "invited" | "info" | "gift";
  /** An invite: where the house is. */
  zone?: HousingZone;
  copyId?: string;
  plotId?: string;
}

/** A plot as everyone in the room sees it (room state). */
export interface PlotView {
  /** The owner's Legend name ("" while free). */
  owner: string;
  type: string;
  condition: number;
  access: string;
  /** Monsters are attacking it right now. */
  raided: boolean;
  /** Legends inside. */
  visitors: number;
}

/** Ledger reference for house purchases. */
export const houseRef = (what: "buy" | "upgrade" | "register" | "repair", type: HouseTypeId) => `house:${what}:${type}`;
