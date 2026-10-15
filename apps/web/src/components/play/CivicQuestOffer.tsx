"use client";
import { useState } from "react";
import {
  CIVIC_QUESTS, civicCooldownLeft, civicQuestProgress, civicQuestOf,
  type CivilianId, type ProgressDoc,
} from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";

/** Independent commissioned work. Only progress returned from the game
 * server can change the user's XP, Nexium and completed quest state. */
export function CivicQuestOffer({ id, progress, hub }: {
  id: CivilianId; progress: ProgressDoc; hub: HubConnection | null;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const quest = civicQuestOf(id);
  const active = progress.civicQuest;
  const underway = active?.id === id;
  const status = underway ? civicQuestProgress(progress) : null;
  const cooldown = civicCooldownLeft(progress, id);
  const claimable = underway && !!status && status.done >= status.target;
  async function act(op: "accept" | "claim") {
    if (!hub || busy) return;
    setBusy(true); setError(""); setMessage("");
    const result = await hub.civicQuest(id, op);
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    setMessage(op === "accept" ? "Commission accepted. Your server-recorded progress counts from now."
      : "Commission complete! Your XP and Nexium were banked by the server.");
  }
  return (
    <section className="hub-note" aria-label="Resident's commission">
      <h3>{quest.title}</h3>
      <p>{quest.description}</p>
      <p className="muted small">Separate from daily missions. Reward: ◈ {quest.rewardNexium.toLocaleString()} Nexium + {quest.rewardXp.toLocaleString()} XP.</p>
      {underway ? (
        <>
          <p>Progress: <strong>{status?.done ?? 0} / {status?.target ?? quest.target}</strong>
            {quest.kind === "depth" ? " new Terra floor" : quest.kind === "kills" ? " recorded monster kills" : " XP earned"}.</p>
          <button type="button" className="btn btn-gold btn-small" disabled={!hub || busy || !claimable}
            onClick={() => void act("claim")}>{busy ? "Checking…" : "Claim completed commission"}</button>
        </>
      ) : active && CIVIC_QUESTS[active.id] ? (
        <p className="muted small">Finish {CIVIC_QUESTS[active.id].title} for another resident before taking this one.</p>
      ) : cooldown > 0 ? (
        <p className="muted small">Come back for more work in {Math.ceil(cooldown / 3600000)} hour(s).</p>
      ) : (
        <button type="button" className="btn btn-gold btn-small" disabled={!hub || busy}
          onClick={() => void act("accept")}>{busy ? "Asking…" : "Accept this resident's commission"}</button>
      )}
      {message && <p role="status" className="muted small">{message}</p>}
      {error && <p role="alert" className="hub-msg hub-msg-err">{error}</p>}
    </section>
  );
}
