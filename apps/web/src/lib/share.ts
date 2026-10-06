// What a shared link to the site says (WhatsApp, X, Instagram, Facebook…).
// The picture is app/opengraph-image.jpg (and twitter-image.jpg), made by
// tools/share-image.

import type { Metadata } from "next";
import { SITE_INFO } from "./siteInfo";

export const SHARE = {
  title: "Eternal Nexus: Echoes — play free in your browser",
  description:
    "Summoned from Earth into a galaxy that runs on mana. Shape your Legend, train on Aetheria and descend the Architect's hundred-floor dungeon. Free, no download. 18+.",
};

/** The share picture (app/opengraph-image.jpg), for pages that set their own preview. */
const SHARE_IMAGE = {
  url: "/opengraph-image.jpg",
  width: 1200,
  height: 630,
  alt: "Eternal Nexus: Echoes — the gold emblem of the Nexus over a violet nebula. Play free in your browser, no download. 18+.",
};

/**
 * A page's own title, description and canonical address, with the share
 * preview to match (Next replaces the layout's openGraph and twitter blocks
 * when a page sets them, so each page sets them whole).
 */
export function pageMeta(path: string, title: string = SHARE.title, description: string = SHARE.description): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: SITE_INFO.siteName, locale: "en_NG", url: path, title, description, images: [SHARE_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [{ ...SHARE_IMAGE, url: "/twitter-image.jpg" }] },
  };
}
