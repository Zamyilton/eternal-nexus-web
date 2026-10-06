// "Get Nexium" in the game HUD: opens the store in a new tab, so the game
// (and a run in Terra) keeps going while the player tops up.

export function GetNexium({ compact = false }: { compact?: boolean }) {
  return (
    <a
      className={`get-nexium${compact ? " is-compact" : ""}`}
      href="/store"
      target="_blank"
      rel="noopener"
      title="Open the Nexium store in a new tab"
    >
      {compact ? "+ Nexium" : "Get Nexium"}
    </a>
  );
}
