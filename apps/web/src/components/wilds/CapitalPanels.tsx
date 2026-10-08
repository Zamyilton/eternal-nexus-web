"use client";

import { useEffect, useState } from "react";
import { PVP_RULES, ZONE_NAME, bountyNow, redemptionFee, wildsLayout, type BountyNotice, type ProgressDoc } from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";
import { Panel } from "../play/HubUi";

// The capital's two doors on the wilds: the Forest Gate (out into a PvP
// Zone, with a clear warning first) and the Enforcers' Bureau beside it
// (canon: the bounty board, and the Redemption Fee that clears a bounty).

export function ForestGatePanel({
  hub,
  online,
  progress,
  onLeave,
  onClose,
}: {
  hub: HubConnection | null;
  online: boolean;
  progress: ProgressDoc;
  /** The server gave a ticket: travel. */
  onLeave: (ticket: string) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const forest = wildsLayout("forest");
  const newcomer = progress.level < PVP_RULES.minLevel;
  const bounty = bountyNow(progress.bounty, Date.now());
  const go = async () => {
    if (!hub) return;
    setBusy(true);
    setError(null);
    const res = await hub.forestGate();
    if (res.ok) onLeave(res.ticket);
    else {
      setBusy(false);
      setError(res.error);
    }
  };
  return (
    <Panel title="The Forest Gate" kicker="Leaving the Safe Zone" onClose={onClose}>
      <p className="danger-kicker">⚔ Beyond: {ZONE_NAME.forest}, a PvP Zone</p>
      <p>{forest.tagline}</p>
      <ul className="hub-notes">
        <li>Other Legends can attack you out there, and you them. Killing a Legend who didn&apos;t strike first puts a bounty on you.</li>
        <li>If you fall, you drop part of the Nexium and finds you carry, and wake back here. Banked Nexium, your Bag and what you wear are safe.</li>
        <li>Party members and friends can&apos;t hurt each other.</li>
        <li>
          Monsters: level {forest.levels[0]} near the gate, up to level {forest.levels[1]} in the dark Hollow. The Open Plains lie beyond, stronger still.
        </li>
        {newcomer ? (
          <li className="danger-protected">
            You&apos;re below level {PVP_RULES.minLevel}: other Legends can&apos;t attack you, and you can&apos;t attack them, until you reach it.
          </li>
        ) : (
          <li className="danger-protected">For {PVP_RULES.spawnProtection} seconds after you arrive (or until you attack), nothing can hurt you.</li>
        )}
        {bounty > 0 && <li className="hub-msg-err">There&apos;s a bounty of {bounty.toLocaleString()} Nexium on you: every Legend out there may hunt you for it.</li>}
      </ul>
      {(!hub || !online) && <p className="hub-msg hub-msg-err">Not connected to the Aetheria server.</p>}
      {error && <p className="hub-msg hub-msg-err">{error}</p>}
      <button type="button" className="btn btn-danger" disabled={!hub || !online || busy} onClick={() => void go()}>
        {busy ? "Opening the gate…" : "Enter the Old Forest"}
      </button>
    </Panel>
  );
}

export function BureauPanel({
  hub,
  online,
  progress,
  onClose,
}: {
  hub: HubConnection | null;
  online: boolean;
  progress: ProgressDoc;
  onClose: () => void;
}) {
  const [board, setBoard] = useState<BountyNotice[] | null>(null);
  const [mine, setMine] = useState<{ amount: number; fee: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (!hub || !online) return;
    let cancelled = false;
    void hub.bountyBoard().then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setBoard(res.bounties);
        setMine(res.mine);
      } else setMessage({ ok: false, text: res.error });
    });
    return () => {
      cancelled = true;
    };
  }, [hub, online, progress.bounty]);
  const pay = async () => {
    if (!hub) return;
    setBusy(true);
    const res = await hub.redeem();
    setBusy(false);
    if (res.ok) {
      setMine(null);
      setMessage({ ok: true, text: `Paid ${res.paid.toLocaleString()} Nexium. The bounty is lifted, and the Denizens will serve you again.` });
    } else setMessage({ ok: false, text: res.error });
  };
  const amount = mine?.amount ?? bountyNow(progress.bounty, Date.now());
  const fee = mine?.fee ?? (amount > 0 ? redemptionFee(amount) : 0);
  return (
    <Panel title="Enforcers' Bureau" kicker="The bounty board" onClose={onClose}>
      <p className="muted small">
        Bounties are posted across the galaxy. Bringing in a Legend with a bounty is sanctioned: the reward, a karma boost, and no penalty
        however it&apos;s done. A bounty fades over time without further unprovoked kills, or the Redemption Fee clears it at once (lost karma
        recovers only slowly).
      </p>
      {amount > 0 && (
        <div className="hub-note">
          <p>
            There&apos;s a bounty of <strong>{amount.toLocaleString()} Nexium</strong> on you. Denizens won&apos;t serve you, and the city guard
            will march you here if you linger.
          </p>
          <button type="button" className="btn btn-gold btn-small" disabled={!hub || !online || busy || progress.nexium < fee} onClick={() => void pay()}>
            {busy ? "Paying…" : `Pay the Redemption Fee · ${fee.toLocaleString()} ◈`}
          </button>
          {progress.nexium < fee && <p className="muted small">You have {progress.nexium.toLocaleString()} banked.</p>}
        </div>
      )}
      {message && <p className={`hub-msg ${message.ok ? "hub-msg-ok" : "hub-msg-err"}`}>{message.text}</p>}
      <div className="bounty-board">
        {board === null && <p className="muted">Reading the board…</p>}
        {board?.length === 0 && <p>No bounties posted right now.</p>}
        {board && board.length > 0 && (
          <ol>
            {board.map((b) => (
              <li key={b.name}>
                <span>
                  {b.name}
                  <span className="muted small"> · {b.seen ?? "not seen lately"}</span>
                </span>
                <span className="bounty-amount">{b.amount.toLocaleString()} ◈</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Panel>
  );
}
