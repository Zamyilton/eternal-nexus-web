import Link from "next/link";
import { MINIMUM_AGE } from "@eternal-nexus/shared";
import { NexiumNotice } from "@/components/site/InfoBits";
import { pageMeta } from "@/lib/share";
import { BUSINESS_LINE, SITE_INFO, lastUpdatedText, registrationLine } from "@/lib/siteInfo";

export const metadata = pageMeta(
  "/terms",
  "Terms of service — Eternal Nexus",
  "The rules for playing Eternal Nexus: Echoes and buying Nexium, in plain language.",
);

export default function TermsPage() {
  const email = SITE_INFO.contactEmail;
  return (
    <article className="doc">
      <div className="kicker">LEGAL</div>
      <h1>Terms of service</h1>
      <p className="meta">Last updated: {lastUpdatedText()}</p>
      <p className="lede">
        These are the rules for playing {SITE_INFO.gameName} at {SITE_INFO.url.replace("https://", "")}. By creating an account you agree
        to them.
      </p>

      <h2>Who runs the game</h2>
      <p>
        {SITE_INFO.gameName} is run by {BUSINESS_LINE}. {registrationLine()} You can reach us at <a href={`mailto:${email}`}>{email}</a>.
      </p>

      <h2>Adults only</h2>
      <p>
        The game is for people aged {MINIMUM_AGE} and over. You confirm your age yourself when you sign up. If you&apos;re under{" "}
        {MINIMUM_AGE}, please don&apos;t use the game; if we learn an account belongs to someone under {MINIMUM_AGE}, we close it.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>One person per account. Keep your sign-in details to yourself; you&apos;re responsible for what happens on your account.</li>
        <li>Your Legend&apos;s name must not be offensive, impersonate someone or include contact details.</li>
        <li>You can ask us to close your account and delete your data at any time by emailing us from the address you sign in with.</li>
      </ul>

      <h2>Nexium</h2>
      <NexiumNotice />
      <ul>
        <li>
          Nexium is earned by playing and can also be bought in the <Link href="/store">Nexium store</Link>. Prices are in naira and show
          exactly how much Nexium you get. Payments are handled by Paystack.
        </li>
        <li>
          Nexium is a licence to use a game feature, not money or property. It can&apos;t be withdrawn, cashed out, sold or exchanged for
          anything outside the game.
        </li>
        <li>
          Money buys speed and options, never the top: the best gear drops only in the dungeon, and 1-of-1 weapons and Legendary Skills can
          never be bought, traded or transferred.
        </li>
        <li>
          Purchases are final once the Nexium is in your account. If a payment goes through but the Nexium doesn&apos;t arrive, we&apos;ll
          credit it or refund you. Our <Link href="/refunds">refund policy</Link> has the details.
        </li>
      </ul>

      <h2>Play fair</h2>
      <p>These can get an account suspended or banned, and Nexium or items gained from them removed:</p>
      <ul>
        <li>cheating: bots, hacks, modified clients, or exploiting bugs instead of reporting them;</li>
        <li>harassing, threatening or abusing other players, hate speech, or sharing someone&apos;s personal details;</li>
        <li>
          real-money trading: buying or selling Nexium, items, Legends or accounts for money or anything outside the game, or offering to;
        </li>
        <li>payment fraud, including chargebacks for purchases you made;</li>
        <li>attacking or overloading the game&apos;s servers.</li>
      </ul>
      <p>
        If we take action on your account, we&apos;ll tell you why. If you think we got it wrong, email us and a person will look at it
        again.
      </p>

      <h2>The game changes</h2>
      <p>
        Eternal Nexus is a live game: we add, balance and sometimes remove features, prices and items. If we ever shut the game down, we
        will announce it on this site at least 30 days before and stop selling Nexium from that day.
      </p>

      <h2>Our responsibility</h2>
      <p>
        We work hard to keep the game running, but it&apos;s provided as it is and may sometimes be unavailable. To the extent the law
        allows, we aren&apos;t responsible for losses caused by things outside our control. Nothing in these terms limits your rights under
        Nigerian consumer law.
      </p>

      <h2>The legal bits</h2>
      <ul>
        <li>
          These terms are governed by the laws of {SITE_INFO.country}. If we disagree about something, let&apos;s try to sort it out by
          email first.
        </li>
        <li>
          If we change these terms, we&apos;ll update the date at the top and, for important changes, tell you in the game before they
          apply.
        </li>
        <li>
          Our <Link href="/privacy">privacy policy</Link> explains how we handle your data.
        </li>
      </ul>
    </article>
  );
}
