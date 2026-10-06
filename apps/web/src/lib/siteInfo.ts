// The site's address and the business details shown on the legal, contact
// and store pages. Everything a player reads about who runs the game comes
// from here, so a change (a registration number, a new address) is one line.

export const SITE_INFO = {
  /** The game's home on the web (canonical URL, sitemap, share previews). */
  url: "https://eternalnexus.app",
  /** Short name used in titles and share previews. */
  siteName: "Eternal Nexus",
  /** The game this site serves. */
  gameName: "Eternal Nexus: Echoes",
  /** Who runs the game. */
  businessName: "Console Villa",
  /** One line about the business, shown after its name. */
  businessAbout: "an independent game studio based in Nigeria",
  /** Governing law and the country the business is in. */
  country: "Nigeria",
  /**
   * Business registration, e.g. "CAC RC 1234567". While null, the pages say
   * registration is in progress; once set, it's shown on the contact and terms pages.
   */
  registration: null as string | null,
  /** Registered address. Shown on the contact page once set. */
  address: null as string | null,
  /** Where players write about anything: help, purchases, refunds, data, reports. */
  contactEmail: "hello@eternalnexus.app",
  /** Date the legal pages were last updated (YYYY-MM-DD). */
  lastUpdated: "2026-10-06",
};

/** "Console Villa, an independent game studio based in Nigeria". */
export const BUSINESS_LINE = `${SITE_INFO.businessName}, ${SITE_INFO.businessAbout}`;

/** The registration line for the contact and terms pages. */
export function registrationLine(): string {
  return SITE_INFO.registration ? `Registration: ${SITE_INFO.registration}.` : "Business registration in progress.";
}

/** "6 October 2026" from SITE_INFO.lastUpdated. */
export function lastUpdatedText(): string {
  const [y, m, d] = SITE_INFO.lastUpdated.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** Absolute URL for a path on the site. */
export function siteUrl(path = "/"): string {
  return new URL(path, SITE_INFO.url).toString();
}
