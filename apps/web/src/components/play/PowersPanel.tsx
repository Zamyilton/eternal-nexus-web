"use client";

// Canon's Special Powers (shared powers.ts): the ten manipulations, the shards
// a Legend holds, and their three abilities each. Shards fall from powerful
// bosses; attuning them awakens the abilities in turn. The game server checks
// and writes everything; this shows it and asks.

import { useState } from "react";
import { ATTUNE_COST, attuneStep, POWER_LIST, type PowerId, type ProgressDoc } from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";
import { playRareFind } from "@/lib/sound";
import { Panel } from "./HubUi";

/** True when some power can awaken its next ability right now (for the menu's dot). */
export function canAttuneAny(progress: ProgressDoc): boolean {
  return POWER_LIST.some((p) => attuneStep(progress.powers, p.id).ok);
}

export function PowersPanel({ hub, progress, online, onClose }: { hub: HubConnection | null; progress: ProgressDoc; online: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState<PowerId | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState<PowerId | null>(null);

  const attune = async (id: PowerId) => {
    if (!hub) return;
    setBusy(id);
    setNote(null);
    const res = await hub.attunePower(id);
    setBusy(null);
    if (res.ok) {
      playRareFind(3);
      setNote({ ok: true, text: "A new power stirs in you. It's on your skill bar." });
    } else setNote({ ok: false, text: res.error });
  };

  return (
    <Panel title="Special Powers" kicker="Not tied to any class" onClose={onClose}>
      <p className="muted small">
        Extraordinary powers won from the Nexus&apos;s mightiest guardians. Each one&apos;s boss can drop its Power Shard (always on your first win
        over it). Shards are bound to you: they can&apos;t be bought, sold or given. Attune {ATTUNE_COST.join(", then ")} shards to awaken a
        power&apos;s abilities in turn.
      </p>
      <ul className="powers">
        {POWER_LIST.map((pw) => {
          const mine = progress.powers?.[pw.id] ?? { shards: 0, unlocked: 0 };
          const step = attuneStep(progress.powers, pw.id);
          const known = mine.shards > 0 || mine.unlocked > 0;
          const expanded = open === pw.id;
          return (
            <li key={pw.id} className={`power${known ? " is-known" : ""}`} style={{ ["--pw" as string]: pw.color, ["--pw2" as string]: pw.accent }}>
              <button type="button" className="power-head" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : pw.id)}>
                <span className="power-sigil" aria-hidden="true" />
                <span className="power-name">{pw.name}</span>
                <span className="power-count">
                  {mine.unlocked}/3 · {mine.shards} shard{mine.shards === 1 ? "" : "s"}
                </span>
              </button>
              {expanded && (
                <div className="power-body">
                  <p className="muted small">{pw.blurb}</p>
                  <p className="small">
                    Shards from <strong>{pw.where}</strong>.
                  </p>
                  <ol className="power-abilities">
                    {pw.abilities.map((a, i) => (
                      <li key={a.id} className={i < mine.unlocked ? "is-awake" : ""}>
                        <b>{a.name}</b> {i < mine.unlocked ? "· awakened" : `· ${ATTUNE_COST[i]} shard${ATTUNE_COST[i] === 1 ? "" : "s"}`}
                        <span className="muted small">{a.description}</span>
                      </li>
                    ))}
                  </ol>
                  {mine.unlocked < 3 && (
                    <button type="button" className="btn btn-small btn-gold" disabled={!online || busy !== null || !step.ok} onClick={() => void attune(pw.id)}>
                      {busy === pw.id ? "Attuning…" : step.ok ? `Attune: awaken ${step.ability.name}` : "Not enough shards yet"}
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {note && <p className={note.ok ? "muted small" : "error small"}>{note.text}</p>}
    </Panel>
  );
}
