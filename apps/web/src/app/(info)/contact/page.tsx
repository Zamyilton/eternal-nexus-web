import type { Metadata } from "next";
import Link from "next/link";
import { Fill, NexiumNotice } from "@/components/site/InfoBits";
import { isPlaceholder, SITE_INFO } from "@/lib/siteInfo";

export const metadata: Metadata = {
  title: "Contact — Eternal Nexus",
  description: "How to reach Console Villa about Eternal Nexus: Echoes.",
};

export default function ContactPage() {
  const email = SITE_INFO.contactEmail;
  const privacy = SITE_INFO.privacyEmail;
  return (
    <article className="doc">
      <div className="kicker">CONTACT</div>
      <h1>Contact us</h1>
      <p className="lede">Questions, problems with your account, purchases or another player? Write to us and a person will reply.</p>

      <div className="contact-card">
        <p className="meta">Email</p>
        <p className="contact-email">
          <Fill value={email} href={isPlaceholder(email) ? undefined : `mailto:${email}`} />
        </p>
        <p>We aim to reply within 3 working days (Monday to Friday, Nigerian public holidays excepted).</p>
      </div>

      <h2>Help us help you</h2>
      <p>Please include:</p>
      <ul>
        <li>the email address you sign in with, and your Legend&apos;s name;</li>
        <li>what happened, and when (date and roughly what time);</li>
        <li>for a purchase: the Paystack transaction reference from your receipt;</li>
        <li>for a problem with another player: their Legend name and what they said or did.</li>
      </ul>
      <p>
        Never send your password, card number, PIN or one-time codes. Console Villa staff will never ask for them, in or out of the game.
      </p>

      <h2>Reporting another player</h2>
      <p>
        The fastest way to report something said in chat is in the game: tap or click the message and choose <b>Report</b>. You can also{" "}
        <b>Mute</b> a player so you no longer see their messages.
      </p>

      <h2>Your personal data</h2>
      <p>
        To see, correct or delete the personal data we hold about you, write to <Fill value={privacy} href={`mailto:${privacy}`} />. Our{" "}
        <Link href="/privacy">privacy policy</Link> explains your rights.
      </p>

      <h2>Refunds</h2>
      <p>
        Our <Link href="/refunds">refund policy</Link> explains when a Nexium purchase can be refunded and how to ask.
      </p>

      <h2>Business details</h2>
      <p>
        {SITE_INFO.businessName} (<Fill value={SITE_INFO.legalName} />, <Fill value={SITE_INFO.registrationNumber} />)
        <br />
        <Fill value={SITE_INFO.address} />
      </p>

      <NexiumNotice />
    </article>
  );
}
