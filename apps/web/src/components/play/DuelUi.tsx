"use client";

import { useEffect, useState } from "react";
import type { DuelOffer, DuelState } from "@eternal-nexus/shared";
import { notify } from "@/lib/notices";

// Duels on every screen (canon: any Legend may challenge any other, anywhere,
// Safe Zones included; the other must accept; no karma, no bounty, no loot,
// nothing lost). The offer to answer, the start and end notices, and the chip
// with the countdown or the time left and Yield. The capital, Terra, the
// wilds and the capital's duel bubble all speak the same messages.

/** A connection that carries duels (lib/terra.ts, lib/hub.ts). */
export interface DuelSource {
  onDuelOffer: ((o: DuelOffer) => void) | null;
  onDuelState: ((d: DuelState) => void) | null;
  duelReply(id: string, accept: boolean): Promise<{ ok: true } | { ok: false; error: string }>;
}

export interface DuelUnderWay {
  opponent: string;
  startsAt: number;
  endsAt: number;
}

/** Listens for offers and the duel's start and end; returns the duel under way (for the chip). */
export function useDuelUi(src: DuelSource | null, setToast: (text: string | null) => void, onEnded?: (d: Extract<DuelState, { kind: "ended" }>) => void): DuelUnderWay | null {
  const [duel, setDuel] = useState<DuelUnderWay | null>(null);
  useEffect(() => {
    if (!src) return;
    src.onDuelOffer = (o) =>
      notify({
        title: "⚔ DUEL",
        text: `${o.from} challenges you to a duel. No karma, no bounty, no loot: the loser is left on 1 HP.`,
        weight: "critical",
        tone: "void",
        group: "duel-offer",
        ms: Math.max(1000, o.expiresAt - Date.now()),
        actions: [
          { label: "Accept", primary: true, onClick: () => void src.duelReply(o.id, true).then((r) => !r.ok && setToast(r.error)) },
          { label: "Decline", onClick: () => void src.duelReply(o.id, false) },
        ],
      });
    src.onDuelState = (d) => {
      if (d.kind === "started") {
        setDuel({ opponent: d.opponent, startsAt: d.startsAt, endsAt: d.endsAt });
        notify({ title: "⚔ DUEL", text: `Against ${d.opponent}. It begins in ${Math.max(1, Math.round((d.startsAt - Date.now()) / 1000))}…`, weight: "critical", tone: "void", group: "duel", ms: 3500 });
        return;
      }
      setDuel(null);
      const how = { defeated: "", yielded: " (yielded)", time: " (time ran out)", apart: " (you walked too far apart)", left: " (they left)" }[d.why];
      const text =
        d.outcome === "won" ? `You won the duel against ${d.opponent}${how}.` : d.outcome === "lost" ? `${d.opponent} won the duel${how}.` : `The duel with ${d.opponent} ended without a winner${how}.`;
      notify({ title: d.outcome === "won" ? "VICTORY" : "⚔ DUEL", text, weight: "critical", tone: d.outcome === "won" ? "gold" : "void", group: "duel", ms: 5000 });
      onEnded?.(d);
    };
    return () => {
      src.onDuelOffer = src.onDuelState = null;
    };
  }, [src, setToast, onEnded]);
  return duel;
}

/** The duel under way: who, the countdown or the time left, and Yield. */
export function DuelChip({ duel, onYield }: { duel: DuelUnderWay; onYield: () => void }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, []);
  const now = Date.now();
  const starting = now < duel.startsAt;
  const left = Math.max(0, Math.ceil(((starting ? duel.startsAt : duel.endsAt) - now) / 1000));
  return (
    <div className="duel-chip" role="status">
      <span className="duel-chip-title">⚔ Duel</span>
      <span className="duel-chip-who">vs {duel.opponent}</span>
      <span className="duel-chip-time">{starting ? `Begins in ${left}` : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`}</span>
      <button type="button" className="btn btn-small" onClick={onYield}>
        Yield
      </button>
    </div>
  );
}
