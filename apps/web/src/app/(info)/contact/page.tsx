import Link from "next/link";
import { pageMeta } from "@/lib/share";
import { BUSINESS_LINE, SITE_INFO, registrationLine } from "@/lib/siteInfo";

export const metadata = pageMeta("/contact", "Contact — Eternal Nexus", "How to reach Console Villa about Eternal Nexus: Echoes.");

export default function ContactPage() {
  const email = SITE_INFO.contactEmail;
  return (
    <article className="doc">
      <div className="kicker">CONTACT</div>
      <h1>Contact us</h1>
      <p className="lede">Questions, account problems, purchases or another player? Write to us and a person will reply.</p>

      <div className="contact-card">
        <p className="meta">Email</p>
        <p className="contact-email">
          <a href={`mailto:${email}`}>{email}</a>
        </p>
        <p>We aim to reply within 3 working days.</p>
      </div>

      <h2>Help us help you</h2>
      <ul>
        <li>Write from the email address you sign in with, and include your Legend&apos;s name.</li>
        <li>Say what happened and when.</li>
        <li>For a purchase, include the Paystack reference (in the game: Bag → Purchases).</li>
        <li>For a problem with another player, include their Legend&apos;s name.</li>
      </ul>
      <p>We will never ask for your password, card number, PIN or one-time codes.</p>

      <h2>Reporting a player</h2>
      <p>
        The fastest way is in the game: tap or click the chat message and choose <b>Report</b>. You can also <b>Mute</b> or block a player.
      </p>

      <h2>More</h2>
      <ul>
        <li>
          Refunds: our <Link href="/refunds">refund policy</Link>.
        </li>
        <li>
          Your data, and deleting your account: our <Link href="/privacy">privacy policy</Link>.
        </li>
        <li>
          The rules: our <Link href="/terms">terms of service</Link>.
        </li>
      </ul>

      <h2>Who we are</h2>
      <p>
        {SITE_INFO.gameName} is run by {BUSINESS_LINE}. {registrationLine()}
        {SITE_INFO.address && (
          <>
            <br />
            {SITE_INFO.address}
          </>
        )}
      </p>
    </article>
  );
}
