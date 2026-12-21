"use client";

import { createContext, useContext } from "react";

/**
 * Tabs across related panels (Stats · Powers · Books · Aura, and so on), so
 * the main menu needs one entry per group instead of one per panel. The
 * screen provides the tabs for whichever panel is open; every panel shows
 * them under its head through <PanelTabsStrip />.
 */
export interface PanelTab {
  key: string;
  label: string;
  active: boolean;
  /** Something new behind it. */
  dot?: boolean;
  onSelect: () => void;
}

export const PanelTabsContext = createContext<PanelTab[] | null>(null);

export function PanelTabsStrip() {
  const tabs = useContext(PanelTabsContext);
  if (!tabs || tabs.length < 2) return null;
  return (
    <div className="panel-tabs" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={t.active}
          className={`panel-tab${t.active ? " is-active" : ""}`}
          onClick={t.active ? undefined : t.onSelect}
        >
          {t.label}
          {t.dot && <span className="btn-dot" aria-label="something new" />}
        </button>
      ))}
    </div>
  );
}
