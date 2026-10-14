"use client";

import { useState } from "react";
import { type ProgressDoc } from "@eternal-nexus/shared";

/** Preserve the Mage's focus-form equipment option, not the removed per-spell casting poses. */
export function CastingStylesEditor({ progress, setFocusForm }: {
  progress: ProgressDoc;
  setFocusForm?: (mode: "staff" | "wand") => Promise<{ ok: boolean; error?: string }>;
}) {
  const [message, setMessage] = useState("");
  return <section className="cast-styles">
    <h3 className="hub-sub">Focus form</h3>
    <p className="muted small">Switch between staff and compact wand without changing your power. Only Disintegration needs a chant; ordinary spells cast immediately.</p>
    <div className="hub-actions">
      <button type="button" className="btn btn-small" disabled={!setFocusForm || !progress.focusForm}
        onClick={() => void setFocusForm?.("staff").then(r => setMessage(r.ok ? "Staff restored." : r.error ?? "Could not transform."))}>Long staff</button>
      <button type="button" className="btn btn-small btn-gold" disabled={!setFocusForm || progress.focusForm === "wand"}
        onClick={() => void setFocusForm?.("wand").then(r => setMessage(r.ok ? "Staff compacted into wand." : r.error ?? "Could not transform."))}>Compact wand</button>
    </div>
    {message && <p role="status" className="hub-note">{message}</p>}
  </section>;
}
