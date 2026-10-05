import type { Metadata } from "next";
import Link from "next/link";
import { DraftNotice, Fill, NexiumNotice, OwnerNote } from "@/components/site/InfoBits";
import { SITE_INFO } from "@/lib/siteInfo";

export const metadata: Metadata = {
  title: "Terms of service (draft) — Eternal Nexus",
  description: "The rules for playing Eternal Nexus: Echoes.",
};

const SECTIONS = [
  ["agreement", "This agreement"],
  ["who", "Who can play: adults 18 and over"],
  ["account", "Your account"],
  ["nexium", "Nexium"],
  ["purchases", "Buying Nexium"],
  ["random", "No gambling or paid random rewards"],
  ["conduct", "Playing fairly and safely"],
  ["enforcement", "What we can do if the rules are broken"],
  ["development", "A game in development"],
  ["ip", "Ownership of the game"],
  ["liability", "Our responsibility to you"],
  ["ending", "Closing your account"],
  ["law", "Law and disputes"],
  ["changes", "Changes to these terms"],
  ["contact", "Contact"],
] as const;

export default function TermsPage() {
  return (
    <article className="doc">
      <div className="kicker">LEGAL · DRAFT</div>
      <h1>Terms of service</h1>
      <p className="meta">
        Last updated: <Fill value={SITE_INFO.lastUpdated} />
      </p>
      <DraftNotice />

      <nav className="toc" aria-label="Contents">
        <ol>
          {SECTIONS.map(([id, title]) => (
            <li key={id}>
              <a href={`#${id}`}>{title}</a>
            </li>
          ))}
        </ol>
      </nav>

      <h2 id="agreement">1. This agreement</h2>
      <p>
        These terms are an agreement between you and {SITE_INFO.businessName} (<Fill value={SITE_INFO.legalName} />,{" "}
        <Fill value={SITE_INFO.registrationNumber} />, <Fill value={SITE_INFO.address} />
        ), the maker of Eternal Nexus: Echoes (&quot;the game&quot;), including this website, the game client and our game servers. By
        creating an account or playing, you agree to these terms and to our <Link href="/privacy">privacy policy</Link> and{" "}
        <Link href="/refunds">refund policy</Link>.
      </p>

      <h2 id="who">2. Who can play: adults 18 and over</h2>
      <ul>
        <li>
          <b>The game is for adults only.</b> You must be 18 or older to create an account, play or buy Nexium. If you are under 18, you may
          not use the game, even with a parent or guardian&apos;s permission.
        </li>
        <li>
          <b>Your age is self-declared.</b> When you sign up (or, for accounts made before this rule, the next time you sign in) we ask for
          your date of birth. By giving it, you confirm it is true. We do not ask for identity documents.
        </li>
        <li>Giving a false date of birth breaks these terms.</li>
        <li>
          <b>Accounts of under-18s are closed.</b> If someone declares they are under 18, we do not create their account (or we close it at
          once). If we learn, or have good reason to believe, that an account belongs to someone under 18, we will close it and delete its
          data, as described in section 12 and our <Link href="/privacy#age">privacy policy</Link>.
        </li>
      </ul>
      <p>
        <OwnerNote>
          whether to add stronger age checks later (for example for buying Nexium), and how to handle money already spent by an account
          later found to belong to someone under 18 (for example, refunding the payer).
        </OwnerNote>
      </p>

      <h2 id="account">3. Your account</h2>
      <ul>
        <li>
          Give accurate sign-up details, and keep your password and sign-in methods safe. You are responsible for activity on your account.
        </li>
        <li>One account per person. Accounts are personal: you may not sell, share, lend or transfer your account or your Legend.</li>
        <li>Legend names must not impersonate others or be offensive. We may change a name that breaks these terms.</li>
        <li>Tell us straight away if you think someone else has used your account.</li>
      </ul>

      <h2 id="nexium">4. Nexium</h2>
      <p>Nexium is the in-game currency of Eternal Nexus. You can earn it by playing and, once the store opens, buy it. In either case:</p>
      <ul>
        <li>
          <b>Nexium has no cash value.</b> It is not money, e-money, a deposit, a cryptocurrency or a financial product, and it does not
          earn interest.
        </li>
        <li>
          <b>Nexium cannot be withdrawn, cashed out, refunded for cash</b> (except as our <Link href="/refunds">refund policy</Link> or the
          law requires) <b>or exchanged</b> for money, goods or services outside the game.
        </li>
        <li>
          Nexium and items in the game are a limited, personal licence to use them in the game. You do not own them, and they cannot be
          sold, traded or transferred outside the game&apos;s own systems.
        </li>
        <li>
          Selling, buying or trading Nexium, items, Legends or accounts for real money, anywhere, is not allowed. In-game trades between
          players may carry a tax and limits.
        </li>
        <li>
          You can send Nexium to your friends and party members in the game. Part of every transfer is removed as a tax, daily limits apply,
          new accounts must wait a few days and reach floor 10 first, and Nexium you bought can&apos;t be sent for 7 days after the
          purchase. We may reverse a transfer that breaks these terms (for example one paid for with a stolen card, or part of selling
          Nexium).
        </li>
        <li>
          Some things can never be bought with money or Nexium, including 1-of-1 weapons and Legendary Skills, which can only be won in play
          and cannot be traded or transferred.
        </li>
      </ul>

      <h2 id="purchases">5. Buying Nexium</h2>
      <p>
        Nexium is sold in the <Link href="/store">Nexium store</Link>:
      </p>
      <ul>
        <li>Prices are shown in naira, with exactly how much Nexium you get, before you pay. Prices include VAT where it applies.</li>
        <li>Payments are processed by Paystack under its own terms. We never receive your card or bank details.</li>
        <li>
          Nexium is added to your account once our server has confirmed the payment with Paystack. If it hasn&apos;t arrived within 24
          hours, <Link href="/contact">contact us</Link>.
        </li>
        <li>
          Purchases are final once the Nexium has been added, except as set out in our <Link href="/refunds">refund policy</Link> and as
          required by Nigerian consumer protection law.
        </li>
        <li>Only adults (18 and over) may buy Nexium.</li>
      </ul>
      <p>
        <OwnerNote>confirm with your accountant whether VAT applies and how it is shown.</OwnerNote>
      </p>

      <h2 id="random">6. No gambling or paid random rewards</h2>
      <p>
        Eternal Nexus contains no gambling. You can never pay money or Nexium for a chance at a reward: there are no loot boxes, spins,
        raffles or paid random draws. Random rewards in the game (such as loot from monsters and bosses) are earned only by playing.
      </p>

      <h2 id="conduct">7. Playing fairly and safely</h2>
      <p>When you play, you agree not to:</p>
      <ul>
        <li>harass, bully, threaten or abuse other players, or post hateful, sexual or violent content;</li>
        <li>share personal information (yours or anyone else&apos;s), or try to move players to other apps or private chats;</li>
        <li>post links, advertise, or run scams, including offers of &quot;free Nexium&quot;;</li>
        <li>cheat, use bots, hacks or modified clients, exploit bugs, or interfere with our servers or other players&apos; play;</li>
        <li>use someone else&apos;s account, or let someone else use yours;</li>
        <li>break any Nigerian law, or encourage anyone else to.</li>
      </ul>
      <p>
        Our servers check movement, purchases and chat automatically. Chat is filtered, and players can mute and report each other. If you
        find a bug or exploit, please report it to us instead of using it.
      </p>

      <h2 id="enforcement">8. What we can do if the rules are broken</h2>
      <p>
        If you break these terms, we may, depending on how serious it is: warn you, remove content, change your Legend&apos;s name, mute
        you, remove Nexium or items gained by cheating or exploits, suspend your account, or close it. Where we can, we will tell you why
        and give you a chance to respond. If you think we&apos;ve made a mistake, <Link href="/contact">contact us</Link>.
      </p>

      <h2 id="development">9. A game in development</h2>
      <p>
        Eternal Nexus: Echoes is still being built. Features, balance, prices and content will change, and the game may sometimes be
        unavailable. We may need to reset game progress during development; if we do, we will not remove Nexium you paid for.
      </p>
      <p>
        <OwnerNote>
          whether progress resets are possible before full launch, and how purchased Nexium is protected if they happen.
        </OwnerNote>
      </p>

      <h2 id="ip">10. Ownership of the game</h2>
      <p>
        The game, its story, characters, names, artwork, code and website belong to {SITE_INFO.businessName} or our licensors. You may play
        and share screenshots and videos of your play for non-commercial purposes. You may not copy, sell or reverse-engineer the game.
      </p>

      <h2 id="liability">11. Our responsibility to you</h2>
      <p>
        We provide the game with reasonable care and skill. Nothing in these terms limits your rights as a consumer under the Federal
        Competition and Consumer Protection Act 2018 or any other Nigerian law that cannot be excluded by agreement.
      </p>
      <p>
        Otherwise, as far as the law allows, we are not responsible for losses that were not reasonably foreseeable, for problems caused by
        your device, connection or other services, or for things outside our reasonable control. Our total responsibility to you for any
        claim is limited to the amount you paid us in the 12 months before the claim.
      </p>

      <h2 id="ending">12. Closing your account</h2>
      <p>
        You can stop playing at any time, and ask us to delete your account through our <Link href="/contact">contact page</Link>. When an
        account is closed, any Nexium and items in it are lost and cannot be refunded or paid out, except as our refund policy or the law
        requires.
      </p>
      <p>
        We will close an account, and delete its data, if it belongs to someone under 18. We may do this without notice, and the
        account&apos;s Legend, progress, Nexium and items are deleted with it.
      </p>

      <h2 id="law">13. Law and disputes</h2>
      <p>
        These terms are governed by the laws of the Federal Republic of Nigeria. If you have a problem, please{" "}
        <Link href="/contact">contact us</Link> first and we will try to resolve it within 30 days. If we can&apos;t, disputes will be
        decided by the courts of <Fill value={SITE_INFO.disputeVenue} />, without affecting your right to go to any consumer protection body
        or court available to you by law.
      </p>

      <h2 id="changes">14. Changes to these terms</h2>
      <p>
        We may update these terms, for example when the store opens or new features arrive. We will show the date at the top, and tell you
        in the game or by email about important changes before they apply. If you keep playing after a change, the new terms apply.
      </p>

      <h2 id="contact">15. Contact</h2>
      <p>
        <Fill value={SITE_INFO.contactEmail} href={`mailto:${SITE_INFO.contactEmail}`} /> · <Link href="/contact">Contact page</Link>
      </p>

      <NexiumNotice />
    </article>
  );
}
