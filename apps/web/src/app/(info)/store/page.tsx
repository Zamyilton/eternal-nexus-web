import Image from "next/image";
import Link from "next/link";
import {
  BAG_UPGRADE,
  ITEMS,
  MATERIALS,
  MISSION_REROLL_COST,
  NEXIUM_BUNDLES,
  SKILL_LIST,
  formatNaira,
  revivalCost,
} from "@eternal-nexus/shared";
import { AuthProvider } from "@/components/play/AuthProvider";
import { AdultsOnly, NexiumNotice } from "@/components/site/InfoBits";
import { StoreCheckout } from "@/components/site/StoreCheckout";
import { pageMeta } from "@/lib/share";

export const metadata = pageMeta(
  "/store",
  "Nexium store — Eternal Nexus",
  `Nexium bundles for Eternal Nexus: Echoes from ${formatNaira(NEXIUM_BUNDLES[0]!.priceKobo)}, priced in naira and paid securely through Paystack. Double Nexium on your first purchase.`,
);

// The store page. Bundles come from packages/shared/src/store.ts; buying goes
// through the game server and Paystack (StoreCheckout). While the server has
// no Paystack key, the store says it's closed and takes no payments.

const n = (v: number) => v.toLocaleString("en-NG");

/** What Nexium buys in the game, with today's prices (all from packages/shared). */
const USES: Array<{ name: string; price: string; what: string }> = [
  {
    name: "Revival Charm",
    price: `${n(revivalCost(1))}–${n(revivalCost(99))}`,
    what: "Fall in the dungeon and get back up where you fell, keeping everything you've collected on the run. Once per run; deeper floors cost more.",
  },
  {
    name: "Training",
    price: `from ${n(Math.min(...SKILL_LIST.map((s) => s.price)))}`,
    what: "Learn your class's skills from Kaelan, Thalorin and Rorik at the training grounds, and healing and light from High Priestess Lyanna at the Church.",
  },
  {
    name: "Potions",
    price: `from ${n(ITEMS["health-potion"]!.price)}`,
    what: "Health and mana potions from the Market Trader, for when a floor goes wrong.",
  },
  {
    name: "Upgrade materials",
    price: `from ${n(MATERIALS["rune-dust"]!.price ?? 0)}`,
    what: "Rune Dust, Etherite Shards and Starmetal Ingots for the Blacksmith's upgrades. Void Crystals only drop on the Elite floors.",
  },
  {
    name: "Bigger bag",
    price: `from ${n(BAG_UPGRADE.price)}`,
    what: `${BAG_UPGRADE.slots} more gear slots at a time, up to ${BAG_UPGRADE.maxExtra} extra.`,
  },
  {
    name: "Mission reroll",
    price: n(MISSION_REROLL_COST),
    what: "Swap one of today's daily missions for another, once per mission each day.",
  },
];

export default function StorePage() {
  return (
    <article className="doc store-page">
      <header className="store-hero">
        <Image src="/images/emblem-640.png" alt="" width={84} height={84} className="store-emblem" />
        <div>
          <div className="kicker">NEXIUM STORE</div>
          <h1>
            Get Nexium <AdultsOnly />
          </h1>
          <p className="lede">
            Nexium is the currency of the Nexus. You earn it by playing: clearing floors, beating bosses, finishing missions. Top up here to
            train, gear up and push deeper sooner.
          </p>
        </div>
      </header>

      <AuthProvider>
        <StoreCheckout />
      </AuthProvider>

      <h2>What Nexium buys</h2>
      <ul className="store-uses">
        {USES.map((u) => (
          <li key={u.name}>
            <span className="store-use-name">{u.name}</span>
            <span className="store-use-price">{u.price} Nexium</span>
            <span className="store-use-what">{u.what}</span>
          </li>
        ))}
      </ul>

      <h2>What money can&apos;t buy</h2>
      <ul>
        <li>Every bundle is a fixed amount of Nexium, priced in naira. You see exactly what you get before you pay. Nothing is random.</li>
        <li>
          The best gear drops only on deep floors and from bosses, and 1-of-1 weapons and Legendary Skills can never be bought, traded or
          transferred.
        </li>
        <li>Nexium stays in the game. It can&apos;t be withdrawn, cashed out or sold for money.</li>
      </ul>

      <h2>How paying works</h2>
      <ul>
        <li>Payments are handled by Paystack, in naira. Your card or bank details go to Paystack, never to us.</li>
        <li>
          Your Nexium is added as soon as Paystack confirms the payment to our game server, usually within seconds. If you close the checkout
          or the payment fails, nothing is charged.
        </li>
        <li>Every purchase is listed with its reference in the game, in your Bag under Purchases.</li>
        <li>Nexium you buy can&apos;t be sent to another Legend for 7 days. This protects everyone from stolen cards and resellers.</li>
        <li>
          Purchases are final once the Nexium arrives. If you&apos;re charged and it doesn&apos;t arrive, we&apos;ll credit it or refund you:
          see our <Link href="/refunds">refund policy</Link> or <Link href="/contact">contact us</Link>.
        </li>
        <li>
          The store is for adults (18+) with a Legend. See our <Link href="/terms">terms of service</Link>.
        </li>
      </ul>

      <NexiumNotice />
    </article>
  );
}
