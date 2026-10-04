import type { Metadata } from "next";
import Link from "next/link";
import { NEXIUM_BUNDLES, STORE_OPEN, formatNaira } from "@eternal-nexus/shared";
import { AdultsOnly, NexiumNotice } from "@/components/site/InfoBits";

export const metadata: Metadata = {
  title: "Nexium store — Eternal Nexus",
  description: "Nexium bundles for Eternal Nexus: Echoes, priced in naira. Coming soon.",
};

// The store page. No payment code exists yet: the buttons are disabled and
// nothing here talks to Paystack. Bundles come from packages/shared/src/store.ts.

export default function StorePage() {
  return (
    <article className="doc">
      <div className="kicker">NEXIUM STORE</div>
      <h1>
        Nexium bundles <AdultsOnly />
      </h1>
      <AdultsOnly text />
      <p className="lede">
        Nexium is the universal currency of the Nexus. Earn it in the game by clearing floors, defeating bosses and finishing quests, or top
        up here to train and gear up faster.
      </p>
      <p>
        <span className="coming-soon">Coming soon</span> The store isn&apos;t open yet. Nothing can be bought and no payment details are
        collected on this page.
      </p>

      <ul className="bundles" aria-label="Nexium bundles">
        {NEXIUM_BUNDLES.map((b) => (
          <li key={b.id} className="bundle">
            <span className="coming-soon badge">Coming soon</span>
            <span className="bundle-name">{b.name}</span>
            <span className="bundle-amount">{b.nexium.toLocaleString("en-NG")}</span>
            <span className="bundle-unit">Nexium</span>
            <span className="bundle-bonus">{b.bonus > 0 ? `includes ${b.bonus.toLocaleString("en-NG")} bonus` : " "}</span>
            <span className="bundle-price">{formatNaira(b.priceKobo)}</span>
            <button type="button" className="btn btn-small" disabled={!STORE_OPEN} aria-disabled="true">
              Coming soon
            </button>
          </li>
        ))}
      </ul>
      <p className="meta">Bundle sizes and prices are not final and may change before the store opens.</p>

      <NexiumNotice />

      <h2>What you can and can&apos;t buy</h2>
      <ul>
        <li>Every bundle is a fixed amount of Nexium. You see exactly what you get, in naira, before you pay. Nothing is random.</li>
        <li>
          Nexium buys speed and options: training at the training grounds, potions, gear and other things sold for Nexium in the game.
        </li>
        <li>
          Money never buys the top. The best gear drops only from deep floors and bosses, and 1-of-1 weapons and Legendary Skills can never
          be bought, traded or transferred.
        </li>
        <li>Nexium stays in your account. It can&apos;t be withdrawn, cashed out or sold for money.</li>
      </ul>

      <h2>When the store opens</h2>
      <ul>
        <li>Payments will be handled by Paystack. Your card or bank details go to Paystack, never to us.</li>
        <li>Nexium is added to your Legend only after our game server confirms the payment with Paystack.</li>
        <li>
          Players under 18 will need a parent or guardian&apos;s permission to buy Nexium. See our{" "}
          <Link href="/terms">terms of service</Link>.
        </li>
        <li>
          If something goes wrong with a purchase, our <Link href="/refunds">refund policy</Link> explains what we&apos;ll do, and you can{" "}
          <Link href="/contact">contact us</Link>.
        </li>
      </ul>
    </article>
  );
}
