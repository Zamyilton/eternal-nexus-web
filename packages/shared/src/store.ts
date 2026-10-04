// Nexium bundles for the store (CLAUDE.md "Nexium and real-money purchases").
//
// Rules these bundles follow:
//  - prices are in naira and show exactly what the player gets;
//  - fixed amounts only: no paid random rewards, no loot boxes, no gambling;
//  - one way: Nexium can never be cashed out or withdrawn;
//  - money buys speed and options, never the top: 1-of-1 weapons and Legendary
//    Skills can never be bought.
// The store isn't open yet. When Paystack is added, the game server reads
// these same bundles to check what a payment was for (never the client).
// Amounts and prices are placeholders for the owner to set.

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

/** The store is not taking payments yet. */
export const STORE_OPEN = false;

/** "₦1,000" from kobo. */
export function formatNaira(kobo: number): string {
  const naira = kobo / 100;
  return `₦${naira.toLocaleString("en-NG", { minimumFractionDigits: Number.isInteger(naira) ? 0 : 2, maximumFractionDigits: 2 })}`;
}
