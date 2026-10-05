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
// Amounts and prices are placeholders for the owner to set.

import type { PurchaseView } from "./transfers";

export interface NexiumBundle {
  id: string;
  name: string;
  /** Nexium credited, including any bonus. */
  nexium: number;
  /** Bonus Nexium included in `nexium` (shown separately so it's clear). */
  bonus: number;
  /** Price in kobo (₦1 = 100 kobo), as Paystack expects. */
  priceKobo: number;
}

export const NEXIUM_BUNDLES: readonly NexiumBundle[] = [
  { id: "pouch", name: "Pouch of Nexium", nexium: 500, bonus: 0, priceKobo: 500_00 },
  { id: "satchel", name: "Satchel of Nexium", nexium: 1_100, bonus: 100, priceKobo: 1_000_00 },
  { id: "chest", name: "Chest of Nexium", nexium: 2_400, bonus: 400, priceKobo: 2_000_00 },
  { id: "vault", name: "Vault of Nexium", nexium: 6_500, bonus: 1_500, priceKobo: 5_000_00 },
];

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
