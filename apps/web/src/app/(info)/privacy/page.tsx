import Link from "next/link";
import { MINIMUM_AGE } from "@eternal-nexus/shared";
import { pageMeta } from "@/lib/share";
import { BUSINESS_LINE, SITE_INFO, lastUpdatedText } from "@/lib/siteInfo";

export const metadata = pageMeta(
  "/privacy",
  "Privacy policy — Eternal Nexus",
  "What data Eternal Nexus: Echoes collects, why, and how to have it deleted.",
);

export default function PrivacyPage() {
  const email = SITE_INFO.contactEmail;
  return (
    <article className="doc">
      <div className="kicker">LEGAL</div>
      <h1>Privacy policy</h1>
      <p className="meta">Last updated: {lastUpdatedText()}</p>
      <p className="lede">
        {SITE_INFO.gameName} is run by {BUSINESS_LINE}. This page explains what we collect when you play, why, and how to have it deleted.
        We follow the Nigeria Data Protection Act 2023.
      </p>

      <h2>What we collect, and why</h2>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>What</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <b>Account:</b> your email address, an account ID and how you sign in (email or Google). If you use Google, Google also shares
                your name and profile picture link. We never see your password.
              </td>
              <td>To sign you in and keep your Legend yours.</td>
            </tr>
            <tr>
              <td>
                <b>Age:</b> the date of birth you declare when you sign up.
              </td>
              <td>To check you&apos;re {MINIMUM_AGE} or over. It&apos;s kept on our server and used for nothing else.</td>
            </tr>
            <tr>
              <td>
                <b>Your Legend:</b> name, class, appearance, friends, party, settings and controls, and where you last stood in Aetheria.
              </td>
              <td>To show your Legend to you and other players, and to bring you back where you left off.</td>
            </tr>
            <tr>
              <td>
                <b>Progress:</b> level, stats, Nexium balance, items and gear, missions, and a history of what you earned and spent.
              </td>
              <td>To save your game, and to keep the economy fair and fix mistakes.</td>
            </tr>
            <tr>
              <td>
                <b>Purchases:</b> the Paystack reference, bundle, amount, status and date. Your card or bank details go to Paystack only; we
                never receive them.
              </td>
              <td>To add the Nexium you bought, show your receipts, and handle refunds and fraud.</td>
            </tr>
            <tr>
              <td>
                <b>Chat reports:</b> when a player reports a chat message, we keep that message, both players&apos; Legend names and account IDs,
                the reason and the time. Other chat isn&apos;t stored.
              </td>
              <td>To deal with harassment and keep the game safe.</td>
            </tr>
            <tr>
              <td>
                <b>Technical data:</b> IP address, browser and device type, and error logs, handled by our hosting providers.
              </td>
              <td>To run the site and protect it from attacks.</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>We don&apos;t sell your data, show ads, or use advertising or analytics trackers.</p>

      <h2>Who else handles it</h2>
      <p>
        We use a few trusted services to run the game: Google Firebase (accounts and saves), Vercel (the website), Render (the game server)
        and Paystack (payments). Some of them store data outside Nigeria, under contracts that protect it. We share data with the
        authorities only when the law requires it.
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep your data while your account is open. When you ask us to delete it, we delete your account, Legend and progress. We keep
        purchase records for as long as tax and accounting law requires, and chat reports only as long as we need them to deal with the report.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>
          To see, correct or delete your data, or close your account, email <a href={`mailto:${email}`}>{email}</a> from the address you sign
          in with. We&apos;ll reply within 30 days.
        </li>
        <li>
          Settings like sound and graphics are kept in your browser; clearing your browser data removes them. We don&apos;t use cookies for
          tracking.
        </li>
        <li>
          If you&apos;re not happy with how we handled a request, you can complain to the Nigeria Data Protection Commission.
        </li>
      </ul>

      <h2>Adults only</h2>
      <p>
        The game is for people aged {MINIMUM_AGE} and over. We don&apos;t knowingly collect data from anyone younger; if we learn we have,
        we delete it.
      </p>

      <h2>Changes</h2>
      <p>
        If we change this policy, we&apos;ll update the date at the top and tell you in the game about important changes. See also our{" "}
        <Link href="/terms">terms of service</Link>.
      </p>
    </article>
  );
}
