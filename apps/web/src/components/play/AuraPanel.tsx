"use client";

import { useState } from "react";
import { AURA_DURATION_MS, AURA_PRICES, auraModeOf, auraSignal, type AuraMode, type AuraSenseEntry, type ProgressDoc } from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";
import { Panel } from "./HubUi";

const CHOICES: Array<{ mode: AuraMode; label: string; detail: string }> = [
  { mode: "full", label: "Unrestrained", detail: "Let other Legends feel your presence." },
  { mode: "dampen", label: "Dampen", detail: "Reduce pressure and detection radius for 30 minutes." },
  { mode: "conceal", label: "Conceal", detail: "Completely suppress your aura for 30 minutes." },
];
export function AuraPanel({ progress, hub, onClose }: { progress: ProgressDoc; hub: HubConnection | null; onClose: () => void }) {
  const [scan, setScan] = useState<AuraSenseEntry[] | null>(null);
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const mode = auraModeOf(progress);
  const mins = Math.max(0, Math.ceil(((progress.aura?.until ?? 0) - Date.now()) / 60000));
  const change = async (next: AuraMode) => {
    if (!hub || busy) return;
    setBusy(true);
    const response = await hub.changeAura(next);
    setInfo(response.ok ? (next === "full" ? "You released your aura." : `Veil active for ${AURA_DURATION_MS / 60000} minutes.`) : response.error);
    setBusy(false);
  };
  const sense = async () => {
    if (!hub || busy) return;
    setBusy(true);
    const response = await hub.senseAura();
    if (response.ok) {
      setScan(response.nearby);
      setInfo(response.nearby.length ? `You sense ${response.nearby.length} other presence${response.nearby.length === 1 ? "" : "s"} (reach: ${response.reach}m).` : "No detectable aura nearby.");
    } else setInfo(response.error);
    setBusy(false);
  };
  return (
    <Panel title="Aura & Senses" kicker="Power reveals itself" onClose={onClose}>
      <p className="muted small"><strong>{mode === "full" ? "Unrestrained" : mode === "dampen" ? "Dampened" : "Concealed"}</strong>
        {" · "}{auraSignal(progress)}% projected pressure{mode !== "full" ? ` · ${mins} minutes remaining` : ""}.
      </p>
      <p className="muted small">These are impressions, not exact combat stats. Perception improves your reach. Paid veils expire after 30 minutes; cancelling doesn't refund Nexium.</p>
      <div className="aura-options">
        {CHOICES.map((choice) => (
          <button type="button" className={`aura-option${mode === choice.mode ? " is-active" : ""}`} key={choice.mode}
            disabled={!hub || busy || choice.mode === mode} onClick={() => void change(choice.mode)}>
            <span className="aura-option-name">{choice.label}</span>
            <span className="aura-option-cost">{choice.mode === "full" ? "Free" : `◈ ${AURA_PRICES[choice.mode].toLocaleString()}`}</span>
            <span className="aura-option-desc">{choice.detail}</span>
          </button>
        ))}
      </div>
      <h3 className="hub-sub">Sense the Nexus</h3>
      <button type="button" className="btn btn-small btn-gold" disabled={!hub || busy} onClick={() => void sense()}>{busy ? "Concentrating…" : "Sense nearby auras"}</button>
      {info && <p className="hub-msg" role="status">{info}</p>}
      {scan && <ul className="aura-readings" aria-label="Nearby aura impressions">
        {scan.length === 0 ? <li>No trace. Other Legends may be suppressing their presence.</li> :
          scan.map((a, i) => <li key={a.name + i}><strong>{a.name}</strong> · {a.pressure} {a.element} aura · {a.range} to the {a.bearing}</li>)}
      </ul>}
    </Panel>
  );
}
