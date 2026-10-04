import type { Metadata } from "next";
import Link from "next/link";
import { DraftNotice, Fill, NexiumNotice, OwnerNote } from "@/components/site/InfoBits";
import { SITE_INFO } from "@/lib/siteInfo";

export const metadata: Metadata = {
  title: "Refund policy (draft) — Eternal Nexus",
  description: "When Nexium purchases in Eternal Nexus: Echoes can be refunded, and how to ask.",
};

export default function RefundsPage() {
  const email = SITE_INFO.contactEmail;
  return (
    <article className="doc">
      <div className="kicker">LEGAL · DRAFT</div>
      <h1>Refund policy</h1>
      <p className="meta">
        Last updated: <Fill value={SITE_INFO.lastUpdated} />
      </p>
      <DraftNotice />
      <p className="lede">
        This policy covers Nexium bought with real money in Eternal Nexus: Echoes. The <Link href="/store">Nexium store</Link> isn&apos;t
        open yet; this policy will apply from the day it opens.
      </p>

      <NexiumNotice />

      <h2>The basics</h2>
      <ul>
        <li>
          Nexium is a digital item that is added to your account straight away. Because of that, purchases are generally final once the
          Nexium has been added.
        </li>
        <li>
          A refund always goes back to the card or account you paid with, through Paystack. Nexium itself is never paid out, cashed out or
          converted to money.
        </li>
        <li>
          Nothing in this policy takes away your rights under the Federal Competition and Consumer Protection Act 2018 or other Nigerian
          law.
        </li>
      </ul>

      <h2>When we will refund</h2>
      <ol>
        <li>
          <b>You were charged but no Nexium arrived</b> and we can&apos;t add it within 3 working days of you telling us: we refund the
          payment in full.
        </li>
        <li>
          <b>You were charged twice, or the wrong amount</b>, for the same purchase: we refund the duplicate or the difference.
        </li>
        <li>
          <b>A purchase you didn&apos;t make or allow</b> (for example, a child bought Nexium without a parent or guardian&apos;s
          permission, or your account was used by someone else): tell us within <mark className="placeholder">[14 days]</mark> of the
          charge. If the Nexium from that purchase hasn&apos;t been spent, we refund it in full; if some has been spent, we refund the
          unspent part.
        </li>
        <li>
          <b>The game is permanently shut down</b> within <mark className="placeholder">[90 days]</mark> of your purchase: we refund the
          Nexium from that purchase that you hadn&apos;t spent.
        </li>
        <li>
          <b>Anything else the law requires</b>, or where we decide a refund is fair.
        </li>
      </ol>
      <p>
        <OwnerNote>the time limits in brackets above.</OwnerNote>
      </p>

      <h2>When we won&apos;t refund</h2>
      <ul>
        <li>Nexium that has already been spent in the game, except in the cases above.</li>
        <li>Changing your mind after the Nexium has been added.</li>
        <li>
          Nexium removed or an account closed because the <Link href="/terms">terms of service</Link> were broken (for example cheating or
          selling Nexium for money), except where the law requires a refund.
        </li>
        <li>Nexium earned by playing, or given to you free.</li>
      </ul>

      <h2>What happens to the Nexium</h2>
      <p>
        When we refund a purchase, we remove the Nexium from that purchase from your account. If it has already been spent, we may remove
        items or Nexium bought with it, or reduce your balance by the same amount.
      </p>

      <h2>How to ask for a refund</h2>
      <ol>
        <li>
          Email <Fill value={email} href={`mailto:${email}`} /> from the address you sign in with.
        </li>
        <li>
          Include your Legend&apos;s name, the date of the purchase, the amount, and the Paystack transaction reference from your receipt.
        </li>
        <li>Tell us what went wrong.</li>
      </ol>
      <p>
        We will reply within 3 working days and give you a decision within 10 working days. Once approved, Paystack returns the money to
        your original payment method; your bank may take a further 5 to 10 working days to show it.
      </p>
      <p>
        Please contact us before asking your bank for a chargeback: it is usually faster, and a chargeback may lead to the account being
        paused while it is investigated.
      </p>

      <h2>Questions</h2>
      <p>
        See our <Link href="/contact">contact page</Link>.
      </p>
    </article>
  );
}
