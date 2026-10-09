// Nexium transfers between Legends: to a friend or a party member only, with
// a tax that is burned (it leaves the economy) and daily limits, so Nexium
// can't easily be farmed and sold off-platform (CLAUDE.md: "Player trades
// carry a tax and limits"). Nexium bought with real money can't be sent on
// for PURCHASE_LOCK_DAYS. The game server decides everything; every number
// here is a placeholder (docs/decisions.md).

import type { ProgressDoc } from "./legend";
import { watDay } from "./missions";

export const TRANSFER_RULES = {
  /** Share of each transfer that is burned (rounded up, at least 1 Nexium). */
  taxRate: 0.1,
  /** Smallest and largest single transfer (what the sender pays). */
  minAmount: 10,
  maxAmount: 2_000,
  /** Most a Legend can send, and receive, per day (midnight WAT to midnight WAT; what the sender pays). */
  dailySend: 3_000,
  dailyReceive: 3_000,
  /** Senders only: the account is at least this old… */
  minAccountAgeDays: 3,
  /** …and has reached this checkpoint floor. */
  minCheckpoint: 10,
  /** Nexium bought with real money can't be sent for this long after the purchase. */
  purchaseLockDays: 7,
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/** What a transfer of `amount` costs the sender, burns, and gives the receiver. */
export function transferQuote(amount: number): { amount: number; tax: number; received: number } {
  const a = Math.floor(amount);
  const tax = Math.max(1, Math.ceil(a * TRANSFER_RULES.taxRate));
  return { amount: a, tax, received: Math.max(0, a - tax) };
}

/** Today's (WAT) sent and received totals, in progress/{uid}.transfers. */
export interface TransferDay {
  day: string;
  sent: number;
  received: number;
  /** Items given and received today (ITEM_GIFT). */
  given?: number;
  got?: number;
}

/** Nexium bought with real money, kept in progress/{uid}.purchaseLots while it's still locked. */
export interface PurchaseLot {
  /** Paystack reference. */
  ref: string;
  nexium: number;
  /** When it was credited, epoch ms. */
  at: number;
}

export function transferDay(p: ProgressDoc, now: number): TransferDay {
  const day = watDay(now);
  return p.transfers?.day === day ? p.transfers : { day, sent: 0, received: 0 };
}

/** Bought Nexium still inside its lock (never more than the balance). */
export function lockedNexium(p: ProgressDoc, now: number): { locked: number; until: number | null } {
  const lockMs = TRANSFER_RULES.purchaseLockDays * DAY_MS;
  const live = (p.purchaseLots ?? []).filter((l) => now - l.at < lockMs);
  const sum = live.reduce((n, l) => n + l.nexium, 0);
  return { locked: Math.min(p.nexium, sum), until: live.length ? Math.max(...live.map((l) => l.at)) + lockMs : null };
}

export function normalizeTransferDay(raw: unknown): TransferDay | undefined {
  const d = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!d || typeof d.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d.day)) return undefined;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return { day: d.day, sent: n(d.sent), received: n(d.received), ...(n(d.given) ? { given: n(d.given) } : {}), ...(n(d.got) ? { got: n(d.got) } : {}) };
}

export function normalizePurchaseLots(raw: unknown): PurchaseLot[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const lots = raw
    .filter((l): l is PurchaseLot => typeof l?.ref === "string" && typeof l?.nexium === "number" && typeof l?.at === "number")
    .map((l) => ({ ref: l.ref.slice(0, 64), nexium: Math.max(0, Math.floor(l.nexium)), at: l.at }))
    .slice(-50);
  return lots.length ? lots : undefined;
}

/* ---------- Messages (room.request in Aetheria) ---------- */

export interface TransferView {
  id: string;
  at: number;
  /** From this Legend's point of view. */
  direction: "sent" | "received";
  /** The other Legend's name. */
  other: string;
  /** What the sender paid. */
  amount: number;
  /** Burned. */
  tax: number;
  /** What the receiver got. */
  received: number;
  /** Undone by the owner (admin tool). */
  reversed: boolean;
  /** A gift of a material rather than Nexium: `amount` and `tax` are then the fee. */
  item?: { id: string; count: number };
}

/** What this Legend can send right now. */
export interface NexiumStatus {
  balance: number;
  /** Balance minus bought Nexium that is still locked. */
  sendable: number;
  locked: number;
  /** When the newest locked purchase unlocks, epoch ms. */
  lockedUntil: number | null;
  sentToday: number;
  receivedToday: number;
  /** null: allowed to send; otherwise why not (account too new, floor 10 not reached). */
  blockedReason: string | null;
  /** Friends and party members they can send to (names). */
  recipients: string[];
}

export interface SendNexiumRequest {
  to: string;
  amount: number;
  /** Client-made id; repeating it never sends twice. */
  requestId: string;
}

export type SendNexiumResponse = { ok: true; note: string; transfer: TransferView; progress: ProgressDoc } | { ok: false; error: string };

export interface NexiumHistory {
  transfers: TransferView[];
  purchases: PurchaseView[];
}

/** One Nexium store purchase (the receipt). */
export interface PurchaseView {
  reference: string;
  bundleId: string;
  bundleName: string;
  /** Nexium credited (including any first-purchase bonus). */
  nexium: number;
  /** The first-purchase bonus included in `nexium`, if this was the Legend's first purchase. */
  firstPurchaseBonus?: number;
  amountKobo: number;
  /** pending: waiting for payment; paid: Nexium credited; failed / abandoned: nothing charged or credited; review: the payment didn't match and the owner must check it. */
  status: PurchaseStatus;
  createdAt: number;
  paidAt: number | null;
}

export type PurchaseStatus = "pending" | "paid" | "failed" | "abandoned" | "review";

/**
 * Giving a tradable material (the Eternium Ingot) to a friend or party member:
 * the same rules as sending Nexium (account age, floor 10, friends and party
 * only), a Nexium fee per item that is burned, and a daily limit, so the
 * ingot can change hands without becoming an easy off-platform trade.
 * Placeholders (decisions.md "Eternium").
 */
export const ITEM_GIFT = {
  /** Nexium burned per item given (paid by the giver). */
  feePerItem: 250,
  /** Most items in one gift. */
  maxCount: 3,
  /** Most items a Legend may give, and receive, per day (WAT). */
  dailyGive: 3,
  dailyReceive: 3,
} as const;

export interface GiftItemRequest {
  to: string;
  /** A tradable material id (growth/gear.ts MATERIALS[...].tradable). */
  item: string;
  count: number;
  /** Client-made id; repeating it never gives twice. */
  requestId: string;
}

export const NEXIUM_MESSAGES = {
  /** Client → server requests. */
  status: "nexium:status",
  send: "nexium:send",
  /** Give a tradable material (GiftItemRequest → SendNexiumResponse). */
  gift: "nexium:gift",
  history: "nexium:history",
  /** Server → client: your balance changed (a transfer arrived, a purchase was credited). */
  progress: "nexium:progress",
} as const;
