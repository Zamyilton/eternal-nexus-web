import Image from "next/image";
import Link from "next/link";
import { AdultsOnly, NexiumNotice } from "./InfoBits";

// Site-wide footer: the Console Villa note, the Nexium promise and the links
// to the leaderboards, store, legal pages and contact page.

export const FOOTER_LINKS = [
  { href: "/leaderboards", label: "Leaderboards" },
  { href: "/store", label: "Nexium store" },
  { href: "/terms", label: "Terms of service" },
  { href: "/privacy", label: "Privacy policy" },
  { href: "/refunds", label: "Refund policy" },
  { href: "/contact", label: "Contact" },
] as const;

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <Image src="/images/emblem-640.png" alt="Eternal Nexus emblem" width={38} height={38} />
      <nav className="footer-links" aria-label="Legal and help">
        {FOOTER_LINKS.map((l) => (
          <Link key={l.href} href={l.href}>
            {l.label}
          </Link>
        ))}
      </nav>
      <AdultsOnly text />
      <NexiumNotice compact />
      <div className="note">A Console Villa game · Free to play in your browser</div>
    </footer>
  );
}
