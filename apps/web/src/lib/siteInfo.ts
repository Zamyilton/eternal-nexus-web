// Business details used on the legal, contact and store pages.
//
// OWNER: fill these in. Anything still in [square brackets] shows on the site
// highlighted as a placeholder, so nothing half-finished goes unnoticed.

export const SITE_INFO = {
  /** Trading name shown to players. */
  businessName: "Console Villa",
  /** Registered legal name, if different (e.g. "Console Villa Ltd"). */
  legalName: "[Registered business name]",
  /** CAC registration number (RC or BN). */
  registrationNumber: "[CAC RC/BN number]",
  /** Registered address in Nigeria. */
  address: "[Registered business address, Nigeria]",
  /** Where players write for help, refunds and anything else. */
  contactEmail: "[contact email address]",
  /** Where players send data protection requests (can be the same address). */
  privacyEmail: "[data protection email address]",
  /** City or state whose courts handle disputes. */
  disputeVenue: "[Lagos State]",
  /** Date the legal pages were last updated (update when you publish changes). */
  lastUpdated: "[date of publication]",
} as const;

/** True while a value is still an unfilled placeholder. */
export function isPlaceholder(value: string): boolean {
  return value.startsWith("[") && value.endsWith("]");
}
