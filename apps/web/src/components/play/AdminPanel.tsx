"use client";

import { useState, type FormEvent } from "react";
import {
  ADMIN_GRANT_MAX,
  ADMIN_MESSAGES,
  BUILT_FLOORS,
  type AdminFloorRequest,
  type AdminGrantRequest,
  type AdminResponse,
  type AdminTransfersResponse,
} from "@eternal-nexus/shared";
import { newRequestId } from "@/lib/hub";
import type { SocialClient } from "@/lib/social";
import { Panel } from "./HubUi";

// Owner tools, shown only to accounts the game server says hold the `admin`
// claim. The server checks the claim again on every request and logs each use;
// this panel is just buttons. Loaded on demand, so players never download it.

export default function AdminPanel({
  social,
  where,
  onEnterFloor,
  onClose,
}: {
  social: SocialClient | null;
  where: "aetheria" | "terra";
  /** Aetheria: the server agreed; go to Terra on this floor. */
  onEnterFloor?: (floor: number) => void;
  onClose: () => void;
}) {
  const [floor, setFloor] = useState("10");
  const [amount, setAmount] = useState("1000");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState("");
  const [history, setHistory] = useState<Extract<AdminTransfersResponse, { ok: true }> | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async (type: string, body: unknown, after?: (res: AdminResponse) => void) => {
    if (!social) return;
    setBusy(true);
    setMessage(null);
    const res = await social.request<AdminResponse>(type, body);
    setBusy(false);
    setMessage(res.ok ? { ok: true, text: res.note } : { ok: false, text: res.error });
    if (res.ok) after?.(res);
  };

  const jump = (e: FormEvent) => {
    e.preventDefault();
    void run(ADMIN_MESSAGES.floor, { floor: Number(floor) } satisfies AdminFloorRequest, (res) => {
      if (where === "aetheria" && res.ok && res.start) onEnterFloor?.(res.start);
    });
  };
  const grant = (e: FormEvent) => {
    e.preventDefault();
    void run(ADMIN_MESSAGES.grant, {
      amount: Number(amount),
      to: to.trim() || undefined,
      requestId: newRequestId(),
    } satisfies AdminGrantRequest);
  };

  const lookup = async (e?: FormEvent) => {
    e?.preventDefault();
    if (e) setMessage(null);
    if (!social || !who.trim()) return;
    setBusy(true);
    const res = await social.request<AdminTransfersResponse>(ADMIN_MESSAGES.transfers, { name: who.trim() });
    setBusy(false);
    if (res.ok) setHistory(res);
    else setMessage({ ok: false, text: res.error });
  };
  const reverse = (id: string) =>
    void run(ADMIN_MESSAGES.reverse, { transferId: id }, () => {
      void lookup();
    });

  return (
    <Panel title="Owner tools" kicker="Admin" onClose={onClose}>
      <p className="muted small">
        Only your account sees this. The server checks your admin claim on every use and logs who, what and when.
      </p>
      <form className="admin-row" onSubmit={jump}>
        <label>
          <span>{where === "aetheria" ? "Enter Terra on floor" : "Jump this run to floor"}</span>
          <input type="number" min={1} max={BUILT_FLOORS} value={floor} onChange={(e) => setFloor(e.target.value)} aria-label="Floor" />
        </label>
        <button type="submit" className="btn btn-small btn-gold" disabled={busy}>
          {where === "aetheria" ? "Go" : "Jump"}
        </button>
      </form>
      {where === "terra" && (
        <p className="muted small">Moves everyone in this run. Arriving on a checkpoint floor banks and saves it, as usual.</p>
      )}
      <form className="admin-row" onSubmit={grant}>
        <label>
          <span>Grant Nexium</span>
          <input
            type="number"
            min={1}
            max={ADMIN_GRANT_MAX}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-label="Amount"
          />
        </label>
        <label>
          <span>To (blank: yourself)</span>
          <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Legend's name" aria-label="Legend to grant to" />
        </label>
        <button type="submit" className="btn btn-small btn-gold" disabled={busy}>
          Grant
        </button>
      </form>
      {where === "terra" && (
        <div className="admin-row">
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => void run(ADMIN_MESSAGES.refill, {})}>
            Refill HP and mana
          </button>
        </div>
      )}
      <form className="admin-row" onSubmit={lookup}>
        <label>
          <span>Transfer history of</span>
          <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="Legend's name" aria-label="Legend's transfers" />
        </label>
        <button type="submit" className="btn btn-small" disabled={busy}>
          Show
        </button>
      </form>
      {history && (
        <div className="admin-transfers">
          <div className="muted small">
            {history.name}: {history.transfers.length} transfer{history.transfers.length === 1 ? "" : "s"}
          </div>
          <ul className="nexium-history">
            {history.transfers.map((t) => (
              <li key={t.id} className={t.reversed ? "is-reversed" : ""}>
                <span className="nexium-when">{new Date(t.at).toLocaleString("en-NG")}</span>
                <span className="nexium-what">
                  {t.direction === "sent" ? `To ${t.other}` : `From ${t.other}`} · paid {t.amount.toLocaleString()}, tax{" "}
                  {t.tax.toLocaleString()}, received {t.received.toLocaleString()}
                  <span className="nexium-ref">{t.id}</span>
                </span>
                <span className="nexium-amount">
                  {t.reversed ? (
                    <span className="nexium-status">Reversed</span>
                  ) : (
                    <button type="button" className="btn btn-small btn-danger" disabled={busy} onClick={() => reverse(t.id)}>
                      Reverse
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {message && <p className={`hub-msg ${message.ok ? "hub-msg-ok" : "hub-msg-err"}`}>{message.text}</p>}
    </Panel>
  );
}
