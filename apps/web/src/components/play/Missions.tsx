"use client";

import { useEffect, useState } from "react";
import { MISSION_REROLL_COST } from "@eternal-nexus/shared";
import type { SocialClient } from "@/lib/social";
import { Panel } from "./HubUi";
import { useSocial } from "./Social";

// Today's daily missions: what's left, progress bars, the reward, and when
// they reset (midnight in Nigeria, WAT). The game server counts everything
// and pays the Nexium; this only shows it.

function untilReset(resetsAt: number, now: number) {
  const mins = Math.max(0, Math.round((resetsAt - now) / 60000));
  const h = Math.floor(mins / 60);
  return h > 0 ? `${h} h ${mins % 60} min` : `${mins} min`;
}

export function MissionsPanel({ social, onClose }: { social: SocialClient | null; onClose: () => void }) {
  useSocial(social);
  const [now, setNow] = useState(() => Date.now());
  const m = social?.missions ?? null;
  const [swapping, setSwapping] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const swap = async (id: string) => {
    if (!social) return;
    setSwapping(id);
    setNote(null);
    const res = await social.rerollMission(id);
    setSwapping(null);
    setNote(res.ok ? { ok: true, text: "Mission swapped." } : { ok: false, text: res.error });
  };
  useEffect(() => {
    void social?.refreshMissions();
  }, [social]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  // Past midnight WAT: ask for the new day's missions.
  useEffect(() => {
    if (m && now >= m.resetsAt) void social?.refreshMissions();
  }, [m, now, social]);

  return (
    <Panel title="Daily missions" kicker="Today" onClose={onClose}>
      {!m ? (
        <p className="muted">{social?.online ? "Loading your missions…" : "Missions need the game server."}</p>
      ) : (
        <>
          <ul className="missions">
            {m.missions.map((x) => (
              <li key={x.id} className={`mission${x.done ? " is-done" : ""}`}>
                <div className="mission-head">
                  <span className="mission-label">{x.label}</span>
                  <span className="mission-reward">{x.done ? "Done ✓" : `+${x.reward} ◈`}</span>
                </div>
                <div
                  className="mission-bar"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={x.target}
                  aria-valuenow={x.progress}
                  aria-label={x.label}
                >
                  <div style={{ width: `${(x.progress / x.target) * 100}%` }} />
                </div>
                <div className="mission-count">
                  {x.progress} / {x.target}
                  {!x.done && !x.rerolled && (
                    <button
                      type="button"
                      className="mission-swap"
                      disabled={swapping !== null || !social?.online}
                      onClick={() => void swap(x.id)}
                      title="Swap this mission for another one (once per mission each day)"
                    >
                      {swapping === x.id ? "Swapping…" : `Swap · ${MISSION_REROLL_COST} ◈`}
                    </button>
                  )}
                  {x.rerolled && !x.done && <span className="muted small"> · swapped</span>}
                </div>
              </li>
            ))}
          </ul>
          {note && (
            <p className={`hub-msg ${note.ok ? "hub-msg-ok" : "hub-msg-err"}`} role="status">
              {note.text}
            </p>
          )}
          <p className="muted small">
            New missions in {untilReset(m.resetsAt, now)} (midnight, Nigerian time). Rewards go straight to your bank when a mission is
            done.
          </p>
        </>
      )}
    </Panel>
  );
}
