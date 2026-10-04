import type { ReactNode } from "react";
import { isPlaceholder } from "@/lib/siteInfo";

// Small building blocks for the store, legal and contact pages.

/** The promise every page makes about Nexium and paid randomness. */
export function NexiumNotice({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <p className="nexium-notice compact">
        Nexium is in-game currency only: it has no cash value and can never be withdrawn or exchanged for money. Eternal Nexus contains no
        gambling and no paid random rewards.
      </p>
    );
  }
  return (
    <aside className="nexium-notice" aria-label="About Nexium">
      <strong>About Nexium</strong>
      <ul>
        <li>Nexium is an in-game currency for Eternal Nexus only. It has no cash value.</li>
        <li>Nexium can never be withdrawn, cashed out, or exchanged for money, goods or services outside the game.</li>
        <li>The game contains no gambling and no paid random rewards: you always know exactly what you get before you pay.</li>
      </ul>
    </aside>
  );
}

/** A loud banner on legal text that hasn't been reviewed yet. */
export function DraftNotice() {
  return (
    <div className="draft-notice" role="note">
      <strong>Draft for review</strong>
      <span>
        This text is a draft prepared for Console Villa to review with a qualified Nigerian lawyer. It is not legal advice, may be
        incomplete, and is not yet in force. Highlighted items in [brackets] still need to be filled in.
      </span>
    </div>
  );
}

/** Shows a business detail, highlighted while it's still a placeholder. */
export function Fill({ value, href }: { value: string; href?: string }) {
  if (isPlaceholder(value)) return <mark className="placeholder">{value}</mark>;
  return href ? <a href={href}>{value}</a> : <>{value}</>;
}

/** A note for the owner inside a draft (shown highlighted; remove once decided). */
export function OwnerNote({ children }: { children: ReactNode }) {
  return <span className="owner-note">Owner to decide: {children}</span>;
}
