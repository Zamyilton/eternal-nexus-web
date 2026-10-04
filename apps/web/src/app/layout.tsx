import type { Metadata, Viewport } from "next";
import { Grenze, Grenze_Gotisch } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const display = Grenze_Gotisch({ subsets: ["latin"], variable: "--font-display", display: "swap" });
const text = Grenze({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  variable: "--font-text",
  display: "swap",
});

const siteUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "Eternal Nexus: Legends Unbound",
  description:
    "Summoned from Earth into a galaxy that runs on mana. Play Eternal Nexus: Echoes in your browser — the web edition of the Console Villa MMORPG.",
  openGraph: {
    title: "Eternal Nexus: Legends Unbound",
    description: "You start human on Planet Aetheria. Everything after that is yours to decide.",
    images: ["/images/emblem-640.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#0E0B1A",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${text.variable}`}>
      <body>{children}</body>
    </html>
  );
}
