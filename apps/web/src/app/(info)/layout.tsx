import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { SiteFooter } from "@/components/site/SiteFooter";
import "../site.css";
import "./info.css";

// Shell for the store, leaderboards, legal and contact pages: the site's top bar, nebula
// backdrop and footer, without the home page's gate and warp effects.

export default function InfoLayout({ children }: { children: ReactNode }) {
  return (
    <div className="site info-page">
      <div className="field" aria-hidden="true">
        <div className="nebula" />
        <div className="grid" />
        <div className="vignette" />
      </div>
      <header className="topbar live">
        <Link href="/" className="brand" aria-label="Eternal Nexus home">
          <Image src="/images/emblem-640.png" alt="" width={34} height={34} />
          <span>Eternal Nexus</span>
        </Link>
        <nav aria-label="Pages">
          <Link href="/">Home</Link>
          <Link href="/leaderboards">Leaderboards</Link>
          <Link href="/store">Nexium store</Link>
          <Link href="/contact">Contact</Link>
        </nav>
        <Link href="/play" className="btn btn-gold play-btn">
          Play
        </Link>
      </header>
      <main>{children}</main>
      <SiteFooter />
    </div>
  );
}
