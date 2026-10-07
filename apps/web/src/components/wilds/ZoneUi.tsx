"use client";

import { useEffect, useState } from "react";
import { ZONE_KIND, ZONE_NAME, wildsLayout, type GateTarget } from "@eternal-nexus/shared";

// What every zone's HUD says about where the Legend is: a badge (Safe Zone or
// PvP Zone, canon's Contested Zones), a warning on crossing into danger, and
// the themed screen shown while travelling between zones.

/** Taglines for the transition screen (the wilds' own come from their layouts). */
function taglineOf(zone: GateTarget): string {
  if (zone === "aetheria") return "Back behind the capital's walls. The Nexus keeps the peace here.";
  return wildsLayout(zone).tagline;
}

export function ZoneBadge({ zone, inline = false }: { zone: GateTarget; inline?: boolean }) {
  const kind = ZONE_KIND[zone];
  return (
    <div className={`zone-badge zone-${kind}${inline ? " is-inline" : ""}`} role="status" aria-label={`${ZONE_NAME[zone]}: ${kind === "safe" ? "Safe Zone" : "PvP Zone"}`}>
      <span className="zone-badge-icon" aria-hidden="true">
        {kind === "safe" ? "⛨" : "⚔"}
      </span>
      <span className="zone-badge-kind">{kind === "safe" ? "Safe Zone" : "PvP Zone"}</span>
      <span className="zone-badge-name">{ZONE_NAME[zone]}</span>
    </div>
  );
}

/** Shown for a few seconds on arriving in a PvP Zone. */
export function DangerWarning({ zone, levels, protectedFor }: { zone: GateTarget; levels?: readonly [number, number]; protectedFor?: string | null }) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const id = setTimeout(() => setShown(false), 6500);
    return () => clearTimeout(id);
  }, []);
  if (!shown || ZONE_KIND[zone] === "safe") return null;
  return (
    <div className="danger-warning" role="alert">
      <div className="danger-kicker">⚔ PVP ZONE ⚔</div>
      <h2>{ZONE_NAME[zone]}</h2>
      <p>
        Other Legends can attack you here. If you fall, you drop part of the Nexium and finds you carry; what you&apos;ve banked and what
        you wear are safe.
        {levels && ` Monsters here: level ${levels[0]}–${levels[1]}.`}
      </p>
      {protectedFor && <p className="danger-protected">{protectedFor}</p>}
    </div>
  );
}

const TRAVEL_KEY = "en:travelling";

/** Remembers, across the page change, where the Legend is travelling (so the next page keeps the same screen up). */
export function markTravel(to: GateTarget) {
  try {
    sessionStorage.setItem(TRAVEL_KEY, JSON.stringify({ to, at: Date.now() }));
  } catch {
    /* private mode: the next page just shows its own loading screen */
  }
}

/** Where we're arriving from a gate (within the last half minute). `consume` forgets it. */
export function takeTravel(consume = true): GateTarget | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    const raw = sessionStorage.getItem(TRAVEL_KEY);
    if (!raw) return null;
    if (consume) sessionStorage.removeItem(TRAVEL_KEY);
    const v = JSON.parse(raw) as { to?: string; at?: number };
    if (Date.now() - (v.at ?? 0) > 30_000) return null;
    return v.to === "aetheria" || v.to === "forest" || v.to === "plains" ? v.to : null;
  } catch {
    return null;
  }
}

/** The screen between zones, themed for where the Legend is going. */
export function ZoneTransition({ to, note, instant = false }: { to: GateTarget; note?: string; /** Already showing on the last page: no fade in. */ instant?: boolean }) {
  const kind = ZONE_KIND[to];
  return (
    <div className={`zone-transition zone-transition-${to}${instant ? " is-instant" : ""}`} role="status" aria-live="polite">
      <div className="zone-transition-art" aria-hidden="true">
        <span className="zt-layer zt-far" />
        <span className="zt-layer zt-mid" />
        <span className="zt-layer zt-near" />
        <span className="zt-motes" />
      </div>
      <div className="zone-transition-text">
        <div className={`zone-transition-kind zone-${kind}`}>{kind === "safe" ? "⛨ Safe Zone" : "⚔ PvP Zone"}</div>
        <h1>{ZONE_NAME[to]}</h1>
        <p>{taglineOf(to)}</p>
        {note && <p className="zone-transition-note">{note}</p>}
        <div className="zone-transition-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </div>
    </div>
  );
}
