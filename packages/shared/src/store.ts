// Nexium bundles for the store (CLAUDE.md "Nexium and real-money purchases").
//
// Rules these bundles follow:
//  - prices are in naira and show exactly what the player gets;
//  - fixed amounts only: no paid random rewards, no loot boxes, no gambling;
//  - one way: Nexium can never be cashed out or withdrawn;
//  - money buys speed and options, never the top: 1-of-1 weapons and Legendary
//    Skills can never be bought.
// Payments go through Paystack: the game server creates each transaction from
// these bundles (the client only names a bundle), and credits Nexium only
// when Paystack's signed webhook confirms the amount and currency match.
// Earlier bundles (pouch, satchel, chest, vault) are no longer sold; their
// purchases keep the amounts recorded when they were bought (the server
// credits from the payment record, never from this table).

import type { PurchaseView } from "./transfers";

export interface NexiumBundle {
  id: string;
  name: string;
  /** Nexium credited, including the bundle's bonus (before any first-purchase doubling). */
  nexium: number;
  /** Bonus Nexium included in `nexium` (shown separately so it's clear). */
  bonus: number;
  /** Price in kobo (₦1 = 100 kobo), as Paystack expects. */
  priceKobo: number;
  /** A short label on the card. */
  tag?: string;
}

/** About 1 Nexium per naira, with more bonus the bigger the bundle. */
export const NEXIUM_BUNDLES: readonly NexiumBundle[] = [
  { id: "nx-500", name: "Pouch", nexium: 500, bonus: 0, priceKobo: 500_00, tag: "Starter" },
  { id: "nx-1000", name: "Satchel", nexium: 1_100, bonus: 100, priceKobo: 1_000_00 },
  { id: "nx-2500", name: "Chest", nexium: 3_000, bonus: 500, priceKobo: 2_500_00, tag: "Popular" },
  { id: "nx-5000", name: "Coffer", nexium: 6_500, bonus: 1_500, priceKobo: 5_000_00 },
  { id: "nx-10000", name: "Vault", nexium: 14_000, bonus: 4_000, priceKobo: 10_000_00, tag: "Best value" },
];

/** A Legend's first ever store purchase credits this many times the bundle's Nexium. */
export const FIRST_PURCHASE = { multiplier: 2 } as const;

/** Nexium a purchase credits: the bundle's amount, doubled on a Legend's first purchase. */
export function purchaseCredit(bundleNexium: number, firstPurchase: boolean): { nexium: number; firstPurchaseBonus: number } {
  const firstPurchaseBonus = firstPurchase ? bundleNexium * (FIRST_PURCHASE.multiplier - 1) : 0;
  return { nexium: bundleNexium + firstPurchaseBonus, firstPurchaseBonus };
}

/** The bundle's bonus as a share of its price, e.g. 40 for "+40%". */
export function bonusPercent(b: NexiumBundle): number {
  return Math.round((b.bonus / (b.nexium - b.bonus)) * 100);
}

export function bundleById(id: unknown): NexiumBundle | undefined {
  return typeof id === "string" ? NEXIUM_BUNDLES.find((b) => b.id === id) : undefined;
}

/** Payments are in naira only. */
export const STORE_CURRENCY = "NGN";

/* ---------- Game server HTTP API (apps/server/src/store/) ---------- */

/** GET /store/config: whether the store takes payments (the Paystack key is set on the server), and in which mode. */
export interface StoreConfig {
  open: boolean;
  /** Paystack test mode: no real money moves. */
  testMode: boolean;
}

/** POST /store/checkout (signed in, 18+): start paying for a bundle. */
export interface CheckoutRequest {
  bundleId: string;
}

/** GET /store/offer (signed in): offers this Legend can still get. */
export type StoreOfferResponse = { ok: true; firstPurchase: boolean } | { ok: false; error: string };

export type CheckoutResponse = { ok: true; reference: string; accessCode: string } | { ok: false; error: string };

/**
 * GET /store/purchases/:reference: where that payment stands (the owner's only).
 * `confirming`: Paystack says it's paid and the server is waiting for its
 * signed confirmation (the webhook) before crediting.
 */
export type PurchaseStatusResponse = { ok: true; purchase: PurchaseView; confirming: boolean } | { ok: false; error: string };

/** "₦1,000" from kobo. */
export function formatNaira(kobo: number): string {
  const naira = kobo / 100;
  return `₦${naira.toLocaleString("en-NG", { minimumFractionDigits: Number.isInteger(naira) ? 0 : 2, maximumFractionDigits: 2 })}`;
}
