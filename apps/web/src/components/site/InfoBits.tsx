import { MINIMUM_AGE } from "@eternal-nexus/shared";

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

/** The 18+ mark: a small badge, or with `text`, a line saying who the game is for. */
export function AdultsOnly({ text = false }: { text?: boolean }) {
  const badge = (
    <span className="age-18" title={`For adults aged ${MINIMUM_AGE} and over`} aria-label={`${MINIMUM_AGE} plus: adults only`}>
      {MINIMUM_AGE}+
    </span>
  );
  if (!text) return badge;
  return (
    <p className="adults-only">
      {badge} Eternal Nexus: Echoes is for adults aged {MINIMUM_AGE} and over.
    </p>
  );
}

/** "Free in your browser · No download · 18+": under every Play button on the home page. */
export function FreeToPlay() {
  return (
    <p className="free-to-play">
      <span>Free to play</span>
      <span>In your browser</span>
      <span>No download</span>
      <AdultsOnly />
    </p>
  );
}
