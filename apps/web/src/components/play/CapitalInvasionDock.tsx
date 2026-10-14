"use client";

// Responsive overlay usable by a keyboard/mouse, phone touch controls or the
// static 2D capital postcard. Damage, targets and cooldowns stay on the server.
import { useEffect, useState } from "react";
import { CAPITAL_INVASION } from "@eternal-nexus/shared";
import { KeyLabel } from "./KeyLabel";
import type { HubConnection } from "@/lib/hub";

export function CapitalInvasionDock({ hub }: { hub: HubConnection | null }) {
  const [view, setView] = useState<ReturnType<HubConnection["invasionView"]> | null>(null);
  const [raidHp, setRaidHp] = useState(100);
  const [seconds, setSeconds] = useState(0);
  const [supportAt, setSupportAt] = useState(0);
  const [inFlight, setInFlight] = useState(false);
  const [attacking, setAttacking] = useState(false);
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    const update = () => {
      const current = hub?.invasionView();
      const active = current && current.endsAt > Date.now() && current.invaders.length > 0;
      setView(active ? current : null);
      setRaidHp(hub?.invasionHealth() ?? 100);
      setSeconds(active ? Math.max(0, Math.ceil((current.endsAt - Date.now()) / 1000)) : 0);
    };
    update();
    const timer = window.setInterval(update, 650);
    return () => window.clearInterval(timer);
  }, [hub]);
  if (!hub || !view) return null;
  const attack = async () => {
    if (attacking || !hub) return;
    setAttacking(true);
    try {
      const result = await hub.strikeInvader();
      if (!result.ok) setFeedback(result.error);
      else setFeedback(`Hit confirmed · ${result.damage} damage`);
    } catch { setFeedback("Attack could not reach the server."); }
    finally { setAttacking(false); }
  };
  const signal = async () => {
    if (inFlight || Date.now() < supportAt) return;
    setInFlight(true);
    try {
      const answer = await hub.supportCapital();
      if (answer.ok) {
        setSupportAt(Date.now() + CAPITAL_INVASION.supportCooldownMs);
        setFeedback(`Signal delivered. Defenders dealt ${answer.damage} damage.`);
      } else setFeedback(answer.error);
    } catch { setFeedback("Could not reach the capital server."); }
    finally { setInFlight(false); }
  };
  const mins = Math.floor(seconds / 60), secs = seconds % 60;
  return <aside className="capital-raid-dock" role="region" aria-label="Capital invasion event">
    <div className="capital-raid-dock-title">⚔ Capital invasion <span>{mins}:{String(secs).padStart(2, "0")}</span></div>
    <p>{view.invaders.length} invader{view.invaders.length === 1 ? "" : "s"} remain · PvP disabled · houses protected.</p>
    <label className="muted small" htmlFor="capital-raid-hp">Raid health · {raidHp}/100</label>
    <progress id="capital-raid-hp" value={raidHp} max={100} style={{ display: "block", width: "100%", accentColor: "#E8C46A" }} />
    <div className="hub-actions"><button className="btn btn-small btn-gold" type="button" disabled={attacking} onClick={() => void attack()}>⚔ Attack <KeyLabel action="attack" /></button></div>
    <p className="muted small">Target an invader in front of you or tap it directly. Denizens fight automatically. Your normal combat key works.</p>
    <button className="btn btn-small" type="button"
      disabled={inFlight || Date.now() < supportAt} onClick={() => void signal()}>
      {inFlight ? "Sending…" : Date.now() < supportAt ? "Battle signal recharging" : "Send support signal"}
    </button>
    {feedback && <p aria-live="polite">{feedback}</p>}
  </aside>;
}
