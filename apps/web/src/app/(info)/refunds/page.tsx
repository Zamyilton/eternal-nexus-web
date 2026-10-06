import Link from "next/link";
import { NexiumNotice } from "@/components/site/InfoBits";
import { pageMeta } from "@/lib/share";
import { SITE_INFO, lastUpdatedText } from "@/lib/siteInfo";

export const metadata = pageMeta(
  "/refunds",
  "Refund policy — Eternal Nexus",
  "When a Nexium purchase in Eternal Nexus: Echoes can be refunded, and how to ask.",
);

export default function RefundsPage() {
  const email = SITE_INFO.contactEmail;
  return (
    <article className="doc">
      <div className="kicker">LEGAL</div>
      <h1>Refund policy</h1>
      <p className="meta">Last updated: {lastUpdatedText()}</p>
      <p className="lede">
        This covers Nexium bought with money in the <Link href="/store">Nexium store</Link>.
      </p>

      <h2>Purchases are final once delivered</h2>
      <p>
        Nexium is added to your Legend within seconds of Paystack confirming your payment. Once it&apos;s there, the purchase is final: we
        don&apos;t refund Nexium you&apos;ve received because you changed your mind or spent it.
      </p>

      <h2>When something goes wrong, we fix it</h2>
      <ul>
        <li>
          <b>You paid but no Nexium arrived:</b> we add the Nexium to your Legend, or refund the payment in full if you prefer.
        </li>
        <li>
          <b>You were charged twice or the wrong amount:</b> we refund the extra.
        </li>
        <li>
          <b>Someone used your card or account without permission:</b> tell us straight away and we&apos;ll look into it with Paystack.
        </li>
      </ul>
      <p>Refunds go back to the card or account you paid with. Your bank may take a few working days to show it.</p>

      <h2>How to ask</h2>
      <p>
        Email <a href={`mailto:${email}`}>{email}</a> from the address you sign in with. Include your Legend&apos;s name, the date and
        amount, and the Paystack reference (it&apos;s on your Paystack receipt and in the game, in your Bag under Purchases). We reply within
        3 working days.
      </p>
      <p>
        Please write to us before asking your bank for a chargeback: it&apos;s faster, and a chargeback pauses the account while it&apos;s
        checked.
      </p>

      <NexiumNotice />
    </article>
  );
}
