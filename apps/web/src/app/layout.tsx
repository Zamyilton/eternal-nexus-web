import type { Metadata, Viewport } from "next";
import { Grenze, Grenze_Gotisch } from "next/font/google";
import type { ReactNode } from "react";
import { SHARE } from "@/lib/share";
import { SITE_INFO } from "@/lib/siteInfo";
import "./globals.css";

const display = Grenze_Gotisch({ subsets: ["latin"], variable: "--font-display", display: "swap" });
const text = Grenze({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  variable: "--font-text",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_INFO.url),
  title: SHARE.title,
  description: SHARE.description,
  applicationName: SITE_INFO.siteName,
  // Home Screen launches open fullscreen on iPhone (manifest.ts does the same elsewhere).
  appleWebApp: { capable: true, title: "Eternal Nexus", statusBarStyle: "black-translucent" },
  openGraph: {
    type: "website",
    siteName: SITE_INFO.siteName,
    locale: "en_NG",
    title: SHARE.title,
    description: SHARE.description,
  },
  twitter: {
    card: "summary_large_image",
    title: SHARE.title,
    description: SHARE.description,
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
