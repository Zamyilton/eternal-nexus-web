"use client";

import type { RevivalOffer } from "@eternal-nexus/shared";
import { GetNexium } from "../play/GetNexium";

// The Revival Charm on the "You fell" panel: what it costs (from the bank),
// what it saves, and how long is left to decide. The server checks and
// charges; this only asks.

export function RevivalCharm({
  offer,
  banked,
  busy,
  onUse,
  onDecline,
}: {
  offer: RevivalOffer & { until: number };
  banked: number;
  busy: boolean;
  onUse: () => void;
  onDecline: () => void;
}) {
  const left = Math.max(0, Math.ceil((offer.until - Date.now()) / 1000));
  const short = banked < offer.cost;
  const saves = [
    offer.uncollected > 0 && `${offer.uncollected.toLocaleString()} Nexium`,
    offer.items > 0 && `${offer.items} find${offer.items === 1 ? "" : "s"}`,
    "this floor's XP",
  ].filter(Boolean);
  return (
    <div className="revival" role="group" aria-label="Revival Charm">
      <div className="revival-head">
        <span className="revival-name">Revival Charm</span>
        <span className="revival-time" aria-live="off">
          {left}s
        </span>
      </div>
      <p className="revival-text">
        Get up right here and keep {saves.join(", ")}. Once per run.
      </p>
      <div className="revival-buttons">
        <button type="button" className="btn btn-gold btn-small" disabled={busy || short || left <= 0} onClick={onUse}>
          {busy ? "Getting up…" : `Get up · ${offer.cost.toLocaleString()} Nexium`}
        </button>
        <button type="button" className="btn btn-small" disabled={busy} onClick={onDecline}>
          No thanks
        </button>
      </div>
      {short && (
        <p className="revival-short">
          You have {banked.toLocaleString()} Nexium banked. <GetNexium compact />
        </p>
      )}
    </div>
  );
}
