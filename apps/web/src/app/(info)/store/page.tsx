import type { Metadata } from "next";
import Link from "next/link";
import { AuthProvider } from "@/components/play/AuthProvider";
import { AdultsOnly, NexiumNotice } from "@/components/site/InfoBits";
import { StoreCheckout } from "@/components/site/StoreCheckout";

export const metadata: Metadata = {
  title: "Nexium store — Eternal Nexus",
  description: "Nexium bundles for Eternal Nexus: Echoes, priced in naira, paid securely through Paystack.",
};

// The store page. Bundles come from packages/shared/src/store.ts; buying goes
// through the game server and Paystack (StoreCheckout). While the server has
// no Paystack key, the store shows "Coming soon" and takes no payments.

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
      <AuthProvider>
        <StoreCheckout />
      </AuthProvider>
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

      <h2>How paying works</h2>
      <ul>
        <li>Payments are handled by Paystack, in naira. Your card or bank details go to Paystack, never to us.</li>
        <li>
          Nexium is added to your Legend only after Paystack confirms the payment to our game server, usually within seconds. If you close
          the checkout or the payment fails, nothing is charged and nothing is added.
        </li>
        <li>Every purchase is listed with its reference in your Bag (in the game) under Purchases.</li>
        <li>
          The store is for adults (18+) only, signed in with a Legend. See our <Link href="/terms">terms of service</Link>.
        </li>
        <li>
          Nexium you buy can&apos;t be sent to another Legend for 7 days after the purchase. This protects you and other players from stolen
          cards and resellers.
        </li>
        <li>
          If something goes wrong with a purchase, our <Link href="/refunds">refund policy</Link> explains what we&apos;ll do, and you can{" "}
          <Link href="/contact">contact us</Link>.
        </li>
      </ul>
    </article>
  );
}
