import type { Metadata } from "next";
import Link from "next/link";
import { DraftNotice, Fill, NexiumNotice, OwnerNote } from "@/components/site/InfoBits";
import { SITE_INFO } from "@/lib/siteInfo";

export const metadata: Metadata = {
  title: "Privacy policy (draft) — Eternal Nexus",
  description: "How Console Villa collects and uses personal data in Eternal Nexus: Echoes.",
};

// DRAFT. Written to describe what this codebase actually does today. Update it
// whenever the data the game collects changes (e.g. when Paystack goes live).

const SECTIONS = [
  ["who", "Who we are"],
  ["collect", "What we collect"],
  ["why", "Why we use it, and our lawful bases"],
  ["age", "Adults only (18+)"],
  ["share", "Who we share it with"],
  ["transfers", "Data stored outside Nigeria"],
  ["keep", "How long we keep it"],
  ["rights", "Your rights"],
  ["security", "How we protect it"],
  ["device", "Storage on your device"],
  ["changes", "Changes to this policy"],
  ["contact", "Contact and complaints"],
] as const;

export default function PrivacyPage() {
  const privacyEmail = SITE_INFO.privacyEmail;
  return (
    <article className="doc">
      <div className="kicker">LEGAL · DRAFT</div>
      <h1>Privacy policy</h1>
      <p className="meta">
        Last updated: <Fill value={SITE_INFO.lastUpdated} />
      </p>
      <DraftNotice />
      <p className="lede">
        This policy explains what personal data {SITE_INFO.businessName} collects when you play Eternal Nexus: Echoes, why, and the rights
        you have under the Nigeria Data Protection Act 2023 (NDPA) and the rules of the Nigeria Data Protection Commission (NDPC).
      </p>

      <nav className="toc" aria-label="Contents">
        <ol>
          {SECTIONS.map(([id, title]) => (
            <li key={id}>
              <a href={`#${id}`}>{title}</a>
            </li>
          ))}
        </ol>
      </nav>

      <h2 id="who">1. Who we are</h2>
      <p>
        Eternal Nexus: Echoes is made by {SITE_INFO.businessName} (<Fill value={SITE_INFO.legalName} />, registered with the Corporate
        Affairs Commission under <Fill value={SITE_INFO.registrationNumber} />, of <Fill value={SITE_INFO.address} />
        ). We are the data controller for the personal data described here. You can reach us about privacy at{" "}
        <Fill value={privacyEmail} href={`mailto:${privacyEmail}`} />.
      </p>
      <p>
        <OwnerNote>
          whether Console Villa must register with the NDPC as a data controller of major importance and appoint a Data Protection Officer,
          and if so add the DPO&apos;s name and contact here.
        </OwnerNote>
      </p>

      <h2 id="collect">2. What we collect</h2>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>Where it comes from</th>
              <th>Examples</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Account data</td>
              <td>You, when you sign up or sign in, through Firebase Authentication (a Google service)</td>
              <td>
                Email address; an account ID; sign-in method. If you sign in with Google, Google also shares your name and profile photo
                link with Firebase. Passwords are handled by Firebase: we never see or store them.
              </td>
            </tr>
            <tr>
              <td>Date of birth</td>
              <td>You, when you sign up (or the first time you sign in after we started asking)</td>
              <td>
                The date of birth you declare, and the date and time you declared it. Kept on our server only (your browser can&apos;t read
                it back), and used only to confirm you&apos;re 18 or over.
              </td>
            </tr>
            <tr>
              <td>Your Legend</td>
              <td>You, in the character creator</td>
              <td>Legend name, class, race and appearance choices</td>
            </tr>
            <tr>
              <td>Game progress</td>
              <td>Our game server, as you play</td>
              <td>Level, rank, stats, Nexium balance, skills, items and gear, and a record of each Nexium credit and spend</td>
            </tr>
            <tr>
              <td>Chat</td>
              <td>You, when you chat in the game</td>
              <td>
                Messages pass through our game server, which filters them and shows them to players nearby. They are held only in the
                server&apos;s memory and are not saved, except when a player reports one (see below).
              </td>
            </tr>
            <tr>
              <td>Reports</td>
              <td>Players who report a chat message</td>
              <td>
                The reported message as shown and as typed, the sender&apos;s and reporter&apos;s Legend names and account IDs, the reason
                and the time
              </td>
            </tr>
            <tr>
              <td>Technical data</td>
              <td>Your browser and our hosting providers</td>
              <td>
                IP address, browser and device type, and error logs, which our hosting providers process to deliver the site and keep it
                secure
              </td>
            </tr>
            <tr>
              <td>Purchase data</td>
              <td>You and Paystack, our payment provider</td>
              <td>
                Transaction reference, bundle, amount, status, date and the email used. Card and bank details go to Paystack only; we never
                receive them. You can see your own purchase receipts in the game.
              </td>
            </tr>
            <tr>
              <td>Nexium transfers</td>
              <td>You, when you send Nexium to another Legend</td>
              <td>Who sent it to whom (Legend names and account IDs), the amount, the tax and the time, in both players&apos; histories</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        We do not use advertising trackers, sell personal data, or build advertising profiles. We do not currently use analytics cookies.
      </p>

      <h2 id="why">3. Why we use it, and our lawful bases</h2>
      <ul>
        <li>
          <b>To run your account and the game</b> (sign-in, saving your Legend and progress, showing your Legend to other players):
          necessary to perform our agreement with you, our <Link href="/terms">terms of service</Link>.
        </li>
        <li>
          <b>To keep the game fair and safe</b> (checking movement and purchases on our server, filtering chat, handling reports, preventing
          cheating, fraud and abuse): our legitimate interests in a safe, fair game, and protecting other players.
        </li>
        <li>
          <b>To process purchases</b> (when the store opens) and keep financial records: to perform our agreement with you, and to meet our
          legal obligations.
        </li>
        <li>
          <b>To reply when you contact us</b>: our legitimate interest in helping you, or performing our agreement with you.
        </li>
        <li>
          <b>To keep the game for adults</b> (your date of birth, and the short-term records that stop an under-18 signing straight back
          up): our legitimate interest in, and legal responsibility for, not processing children&apos;s data without the safeguards the NDPA
          requires.
        </li>
        <li>
          <b>Where we rely on consent</b>: you can withdraw it at any time by contacting us.
        </li>
      </ul>

      <h2 id="age">4. Adults only (18+)</h2>
      <p>
        Eternal Nexus: Echoes is for adults aged 18 and over. Under the NDPA a child is anyone under 18, and we do not knowingly collect or
        keep children&apos;s personal data.
      </p>
      <ul>
        <li>
          <b>Age is self-declared.</b> We ask for your date of birth when you sign up (or once, the next time you sign in, if your account
          is older than this rule). We store it on our server with the date and time you declared it, and use it only to confirm you&apos;re
          18 or over. We don&apos;t ask for identity documents.
        </li>
        <li>
          <b>If you declare you&apos;re under 18</b>, we don&apos;t create an account for you. If an account already exists (for example
          after signing in with Google), we close it straight away and delete its data, including the date of birth you entered. To stop an
          immediate re-signup, we keep only:
          <ul>
            <li>
              a one-way scrambled code (a &quot;hash&quot;) made from the email address, for 30 days, which can&apos;t be turned back into
              the address; and
            </li>
            <li>a note in that browser, for 24 hours.</li>
          </ul>
        </li>
        <li>
          <b>If we learn an account belongs to someone under 18</b>, we close it and delete its data: the sign-in account, the date of
          birth, the Legend, game progress and Nexium, and chat reports they sent or that quote them. A parent or guardian who believes
          their child has an account can tell us through the <Link href="/contact">contact page</Link>, and we will act on it.
        </li>
      </ul>
      <p>Chat also blocks links and hides email addresses and phone numbers, and players can mute and report others.</p>

      <h2 id="share">5. Who we share it with</h2>
      <p>We share personal data only with service providers that help us run the game, under contracts that protect it:</p>
      <ul>
        <li>
          <b>Google (Firebase Authentication and Cloud Firestore)</b>: sign-in and storing accounts, Legends, progress and reports.
        </li>
        <li>
          <b>Vercel</b>: hosting the website.
        </li>
        <li>
          <b>Render</b>: hosting the game server that runs the multiplayer town, chat and purchases.
        </li>
        <li>
          <b>Paystack</b>: processing payments.
        </li>
      </ul>
      <p>
        Other players see your Legend&apos;s name, class, appearance and what you say in chat, but never your email address or account ID.
        We may also disclose data where Nigerian law requires it, or to protect players&apos; safety.
      </p>

      <h2 id="transfers">6. Data stored outside Nigeria</h2>
      <p>
        Some of our providers store or process data on servers outside Nigeria (for example in Europe or the United States). Where we
        transfer personal data out of Nigeria, we do so as the NDPA allows, relying on the protections those providers offer (such as their
        data processing terms and standard contractual clauses).
      </p>
      <p>
        <OwnerNote>list the Firestore database location chosen in the Firebase console, and the Render region.</OwnerNote>
      </p>

      <h2 id="keep">7. How long we keep it</h2>
      <ul>
        <li>
          Account, Legend and progress data, and your declared date of birth: while your account is open. If you ask us to delete your
          account, we delete it within <mark className="placeholder">[30 days]</mark>.
        </li>
        <li>
          Accounts of under-18s: closed and deleted as soon as we know. The scrambled email code that stops an immediate re-signup is
          deleted after 30 days.
        </li>
        <li>
          Chat: not stored, except reported messages, which we keep for up to <mark className="placeholder">[12 months]</mark> to handle the
          report and any repeat behaviour.
        </li>
        <li>
          Purchase records: for as long as Nigerian tax and company law requires (<mark className="placeholder">[6 years]</mark>).
        </li>
        <li>Server logs: kept by our hosting providers for their standard periods, usually a few weeks.</li>
      </ul>

      <h2 id="rights">8. Your rights</h2>
      <p>Under the NDPA you have the right to:</p>
      <ul>
        <li>be told how your data is used (this policy);</li>
        <li>get a copy of the personal data we hold about you;</li>
        <li>have inaccurate data corrected;</li>
        <li>have your data deleted, or its use restricted, in the cases the law allows;</li>
        <li>object to processing based on our legitimate interests;</li>
        <li>receive your data in a common machine-readable format, and have it sent to another controller where technically feasible;</li>
        <li>withdraw consent at any time, where we rely on consent;</li>
        <li>not be subject to decisions based solely on automated processing that significantly affect you.</li>
      </ul>
      <p>
        To use any of these rights, email <Fill value={privacyEmail} href={`mailto:${privacyEmail}`} /> from the address you sign in with.
        We may need to confirm it&apos;s you. We will respond within the time the law requires, and without charge in most cases.
      </p>

      <h2 id="security">9. How we protect it</h2>
      <ul>
        <li>All traffic to the site and the game server is encrypted (HTTPS and secure WebSockets).</li>
        <li>
          Your Nexium, items and progress can only be changed by our game server; database security rules stop anyone else, including your
          own browser, from changing them.
        </li>
        <li>Chat reports, purchase records and dates of birth can only be read by Console Villa.</li>
        <li>Secret keys are kept out of our code, in our hosting providers&apos; protected settings.</li>
      </ul>
      <p>
        If a personal data breach puts your rights at risk, we will notify the NDPC within 72 hours of becoming aware of it, and tell you
        without delay where the law requires.
      </p>

      <h2 id="device">10. Storage on your device</h2>
      <p>The game stores a few things in your browser so it works properly. These are not used for advertising or tracking:</p>
      <ul>
        <li>Firebase sign-in data, so you stay signed in;</li>
        <li>whether you&apos;ve already seen the opening gate in this visit;</li>
        <li>the list of players you&apos;ve muted in chat;</li>
        <li>for 24 hours, a note that someone in this browser said they were under 18 (no personal details).</li>
      </ul>

      <h2 id="changes">11. Changes to this policy</h2>
      <p>
        We will update this policy when what we collect changes (for example when the Nexium store opens), and show the date at the top. If
        a change significantly affects you, we will tell you in the game or by email.
      </p>

      <h2 id="contact">12. Contact and complaints</h2>
      <p>
        Questions or requests: <Fill value={privacyEmail} href={`mailto:${privacyEmail}`} />, or see our{" "}
        <Link href="/contact">contact page</Link>.
      </p>
      <p>
        If you&apos;re unhappy with how we handle your data, please tell us first so we can put it right. You also have the right to
        complain to the Nigeria Data Protection Commission (NDPC), at{" "}
        <a href="https://ndpc.gov.ng" rel="noopener noreferrer" target="_blank">
          ndpc.gov.ng
        </a>
        .
      </p>

      <NexiumNotice />
    </article>
  );
}
