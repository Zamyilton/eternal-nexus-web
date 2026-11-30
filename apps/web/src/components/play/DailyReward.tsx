"use client";

// Daily sign-in reward: the week's seven rewards, today's lit, one tap to
// claim. The game server decides and pays everything (dailyLogin.ts); this
// only shows it. Missing a day just starts the week again: no guilt here.

import { useEffect, useState } from "react";
import { ITEMS, MATERIALS, type LoginStatus } from "@eternal-nexus/shared";
import type { SocialClient } from "@/lib/social";
import { playRareFind } from "@/lib/sound";
import { Panel } from "./HubUi";
import { useSocial } from "./Social";

const nameOf = (id: string) => ITEMS[id]?.name ?? MATERIALS[id]?.name ?? id;

function RewardLines({ nexium, items }: { nexium: number; items: Record<string, number> }) {
  return (
    <>
      {nexium > 0 && <span className="daily-nx">◈ {nexium.toLocaleString()}</span>}
      {Object.entries(items).map(([id, n]) => (
        <span key={id} className="daily-item">
          {n}× {nameOf(id)}
        </span>
      ))}
    </>
  );
}

export function DailyRewardPanel({ social, onClose }: { social: SocialClient | null; onClose: () => void }) {
  useSocial(social);
  const status: LoginStatus | null = social?.login ?? null;
  const [busy, setBusy] = useState(false);
  const [got, setGot] = useState<{ nexium: number; items: Record<string, number> } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void social?.refreshLogin();
  }, [social]);

  const claim = async () => {
    if (!social) return;
    setBusy(true);
    setError(null);
    const res = await social.claimLogin();
    setBusy(false);
    if (res.ok) {
      setGot({ nexium: res.nexium, items: res.items });
      playRareFind(2);
    } else setError(res.error);
  };

  return (
    <Panel title="Daily reward" kicker={status ? `Day ${status.trackDay} of 7` : "Today"} onClose={onClose}>
      {!status ? (
        <p className="muted">{social?.online ? "Loading today's reward…" : "Daily rewards need the game server."}</p>
      ) : (
        <>
          {status.comeback && status.canClaim && (
            <p className="daily-welcome">
              Welcome back, Legend. Today&apos;s reward comes with a gift: <strong>◈ {status.comebackNexium.toLocaleString()}</strong> more.
            </p>
          )}
          <ol className="daily-week">
            {status.week.map((r, i) => {
              const day = i + 1;
              const state = day < status.trackDay || (day === status.trackDay && !status.canClaim) ? "is-claimed" : day === status.trackDay ? "is-today" : "";
              return (
                <li key={day} className={`daily-day ${state}${day === 7 ? " is-big" : ""}`}>
                  <span className="daily-label">{day === 7 ? "Day 7 · Week's end" : `Day ${day}`}</span>
                  <RewardLines nexium={r.nexium} items={r.items} />
                  {state === "is-claimed" && <span className="daily-tick" aria-label="Claimed">✓</span>}
                </li>
              );
            })}
          </ol>
          {got ? (
            <div className="daily-got" role="status">
              <div className="kicker">Claimed</div>
              <RewardLines nexium={got.nexium} items={got.items} />
              <p className="muted small">Come back tomorrow for day {(status.trackDay % 7) + 1}.</p>
            </div>
          ) : status.canClaim ? (
            <button type="button" className="btn btn-gold daily-claim" disabled={busy} onClick={claim}>
              {busy ? "Claiming…" : "Claim today's reward"}
            </button>
          ) : (
            <p className="muted small">Today&apos;s reward is claimed. A new one arrives after midnight (WAT).</p>
          )}
          {error && <p className="error small">{error}</p>}
          <p className="muted small">
            {status.streak > 1 ? `${status.streak} days in a row. ` : ""}
            Miss a day and the week simply starts again; nothing is lost.
          </p>
        </>
      )}
    </Panel>
  );
}
