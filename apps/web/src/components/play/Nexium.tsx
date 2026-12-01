"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ITEM_GIFT,
  MATERIALS,
  bookName,
  TRANSFER_RULES,
  formatNaira,
  transferQuote,
  type NexiumHistory,
  type NexiumStatus,
  type PurchaseStatus,
} from "@eternal-nexus/shared";
import { newRequestId } from "@/lib/hub";
import type { SocialClient } from "@/lib/social";

// The Bag's Nexium section: send Nexium to a friend or party member (with the
// burned tax and what arrives shown before confirming), and the history of
// transfers and store purchases. The game server checks and records all of it.

const day = (at: number) => new Date(at).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
const time = (at: number) => new Date(at).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" });

/**
 * Give a tradable material (the Eternium Ingot, decisions.md "Eternium Ingot")
 * to a friend or party member: a few a day, a Nexium fee per item burned, and
 * the same checks as sending Nexium (the server decides).
 */
export function GiveItem({ social, item, have, onDone }: { social: SocialClient | null; item: string; have: number; onDone: () => void }) {
  const [status, setStatus] = useState<NexiumStatus | null>(null);
  const [to, setTo] = useState("");
  const [count, setCount] = useState(1);
  const [confirming, setConfirming] = useState<{ requestId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    void social?.nexiumStatus().then((s) => {
      setStatus(s);
      if (s?.recipients.length === 1) setTo(s.recipients[0]!);
    });
  }, [social]);
  const name = item.startsWith("book:") ? bookName(item.slice(5)) : (MATERIALS[item]?.name ?? item);
  const most = Math.max(1, Math.min(have, ITEM_GIFT.maxCount));
  const fee = count * ITEM_GIFT.feePerItem;

  if (!status) return <p className="muted small">{social?.online ? "Loading…" : "Giving needs the game server."}</p>;
  if (status.blockedReason) return <p className="hub-msg hub-msg-err">{status.blockedReason}</p>;
  if (!status.recipients.length) return <p className="muted small">You can give to friends and party members. Add a friend first.</p>;

  const confirm = async () => {
    if (!social || !confirming || !to) return;
    setBusy(true);
    const res = await social.giftItem(to, item, count, confirming.requestId);
    setBusy(false);
    setConfirming(null);
    setMsg(res.ok ? { ok: true, text: res.note } : { ok: false, text: res.error });
    if (res.ok) onDone();
  };

  return (
    <div className="nexium-send give-item">
      {confirming ? (
        <div className="nexium-confirm" role="alertdialog" aria-label={`Give ${name}`}>
          <p>
            Give <strong>{count} × {name}</strong> to <strong>{to}</strong>? The fee, <strong>{fee.toLocaleString()} Nexium</strong>, is burned. This can&apos;t be undone.
          </p>
          <div className="terra-confirm-buttons">
            <button type="button" className="btn btn-small" onClick={() => setConfirming(null)} disabled={busy}>
              Back
            </button>
            <button type="button" className="btn btn-small btn-gold" onClick={() => void confirm()} disabled={busy}>
              {busy ? "Giving…" : "Give"}
            </button>
          </div>
        </div>
      ) : (
        <form
          className="nexium-form"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            setMsg(null);
            if (!to) return setMsg({ ok: false, text: "Choose who to give to." });
            setConfirming({ requestId: newRequestId() });
          }}
        >
          <label>
            <span>To</span>
            <select value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Choose…</option>
              {status.recipients.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>How many</span>
            <input type="number" min={1} max={most} value={count} onChange={(e) => setCount(Math.max(1, Math.min(most, Math.floor(Number(e.target.value) || 1))))} />
          </label>
          <p className="muted small">
            Fee {fee.toLocaleString()} Nexium (burned) · up to {ITEM_GIFT.dailyGive} items given and {ITEM_GIFT.dailyReceive} received a day.
          </p>
          <button type="submit" className="btn btn-small btn-gold" disabled={status.balance < fee}>
            Review
          </button>
        </form>
      )}
      {msg && <p className={`hub-msg ${msg.ok ? "hub-msg-ok" : "hub-msg-err"}`}>{msg.text}</p>}
    </div>
  );
}

export function SendNexium({ social, preset, onSent }: { social: SocialClient | null; preset?: string; onSent: () => void }) {
  const [status, setStatus] = useState<NexiumStatus | null>(null);
  const [to, setTo] = useState(preset ?? "");
  const [amount, setAmount] = useState("");
  const [confirming, setConfirming] = useState<{ requestId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const refresh = useCallback(async () => setStatus((await social?.nexiumStatus()) ?? null), [social]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (preset) setTo(preset);
  }, [preset]);
  useEffect(() => {
    if (status && !to && status.recipients.length === 1) setTo(status.recipients[0]!);
  }, [status, to]);

  if (!status) return <p className="muted small">{social?.online ? "Loading…" : "Sending Nexium needs the game server."}</p>;
  const n = Number(amount);
  const valid = Number.isInteger(n) && n >= TRANSFER_RULES.minAmount && n <= TRANSFER_RULES.maxAmount;
  const q = valid ? transferQuote(n) : null;
  const leftToday = Math.max(0, TRANSFER_RULES.dailySend - status.sentToday);

  const review = (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!to) return setMsg({ ok: false, text: "Choose who to send to." });
    if (!q) return setMsg({ ok: false, text: `Send ${TRANSFER_RULES.minAmount} to ${TRANSFER_RULES.maxAmount.toLocaleString()} Nexium.` });
    setConfirming({ requestId: newRequestId() });
  };
  const confirm = async () => {
    if (!social || !confirming || !q) return;
    setBusy(true);
    const res = await social.sendNexium(to, q.amount, confirming.requestId);
    setBusy(false);
    setConfirming(null);
    setMsg(res.ok ? { ok: true, text: res.note } : { ok: false, text: res.error });
    if (res.ok) {
      setAmount("");
      onSent();
    }
    void refresh();
  };

  return (
    <div className="nexium-send">
      {status.blockedReason ? (
        <p className="hub-msg hub-msg-err">{status.blockedReason}</p>
      ) : status.recipients.length === 0 ? (
        <p className="muted small">You can send Nexium to friends and party members. Add a friend first.</p>
      ) : confirming && q ? (
        <div className="nexium-confirm" role="alertdialog" aria-label="Confirm the transfer">
          <p>
            Send <strong>{q.amount.toLocaleString()} Nexium</strong> to <strong>{to}</strong>?
          </p>
          <dl className="nexium-quote">
            <dt>You pay</dt>
            <dd>{q.amount.toLocaleString()}</dd>
            <dt>Tax (burned)</dt>
            <dd>−{q.tax.toLocaleString()}</dd>
            <dt>{to} receives</dt>
            <dd>
              <strong>{q.received.toLocaleString()}</strong>
            </dd>
          </dl>
          <div className="nexium-buttons">
            <button type="button" className="btn btn-small btn-gold" disabled={busy} onClick={() => void confirm()}>
              {busy ? "Sending…" : "Confirm"}
            </button>
            <button type="button" className="btn btn-small" disabled={busy} onClick={() => setConfirming(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <form className="nexium-form" onSubmit={review}>
          <label>
            <span>To</span>
            <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Send to">
              <option value="">Choose…</option>
              {status.recipients.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Amount</span>
            <input
              type="number"
              inputMode="numeric"
              min={TRANSFER_RULES.minAmount}
              max={TRANSFER_RULES.maxAmount}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              aria-label="Amount to send"
            />
          </label>
          {q && (
            <p className="nexium-preview">
              Tax {q.tax.toLocaleString()} (burned) · {to || "they"} receive{to ? "s" : ""} <strong>{q.received.toLocaleString()}</strong>
            </p>
          )}
          <button type="submit" className="btn btn-small btn-gold" disabled={!q || !to}>
            Review
          </button>
        </form>
      )}
      {!status.blockedReason && (
        <p className="muted small nexium-limits">
          You can send {status.sendable.toLocaleString()} now · {leftToday.toLocaleString()} more today.{" "}
          {Math.round(TRANSFER_RULES.taxRate * 100)}% of every transfer is burned.
          {status.locked > 0 && status.lockedUntil && (
            <>
              {" "}
              {status.locked.toLocaleString()} bought Nexium unlocks for sending on {day(status.lockedUntil)}.
            </>
          )}
        </p>
      )}
      {msg && <p className={`hub-msg ${msg.ok ? "hub-msg-ok" : "hub-msg-err"}`}>{msg.text}</p>}
    </div>
  );
}

const PURCHASE_STATUS: Record<PurchaseStatus, string> = {
  pending: "Waiting for payment",
  paid: "Paid · added",
  failed: "Failed · not charged",
  abandoned: "Not completed",
  review: "Being checked",
};

export function NexiumHistoryList({ social, version }: { social: SocialClient | null; version: number }) {
  const [h, setH] = useState<NexiumHistory | null>(null);
  useEffect(() => {
    let live = true;
    void social?.nexiumHistory().then((x) => live && setH(x));
    return () => {
      live = false;
    };
  }, [social, version]);
  if (!h) return null;
  return (
    <>
      <h3 className="hub-sub">Transfers</h3>
      {h.transfers.length === 0 ? (
        <p className="muted small">No transfers yet.</p>
      ) : (
        <ul className="nexium-history">
          {h.transfers.map((t) => (
            <li key={t.id} className={t.reversed ? "is-reversed" : ""}>
              <span className="nexium-when">
                {day(t.at)} {time(t.at)}
              </span>
              <span className="nexium-what">
                {t.direction === "sent" ? `To ${t.other}` : `From ${t.other}`}
                {t.item && <span className="muted"> · {t.item.count} × {MATERIALS[t.item.id]?.name ?? t.item.id}</span>}
                {t.reversed && <span className="muted"> · reversed</span>}
              </span>
              <span className={`nexium-amount ${t.direction === "sent" ? "is-out" : "is-in"}`}>
                {t.item
                  ? t.direction === "sent"
                    ? `−${t.amount.toLocaleString()} fee`
                    : `+${t.item.count} item${t.item.count === 1 ? "" : "s"}`
                  : t.direction === "sent"
                    ? `−${t.amount.toLocaleString()}`
                    : `+${t.received.toLocaleString()}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      <h3 className="hub-sub">Purchases</h3>
      {h.purchases.length === 0 ? (
        <p className="muted small">
          No purchases. <Link href="/store">Nexium store</Link>
        </p>
      ) : (
        <ul className="nexium-history">
          {h.purchases.map((p) => (
            <li key={p.reference} className={`is-${p.status}`}>
              <span className="nexium-when">
                {day(p.createdAt)} {time(p.createdAt)}
              </span>
              <span className="nexium-what">
                {p.bundleName} · {formatNaira(p.amountKobo)}
                <span className="nexium-ref">{p.reference}</span>
              </span>
              <span className="nexium-amount">
                {p.status === "paid" ? `+${p.nexium.toLocaleString()}` : ""}
                {p.status === "paid" && p.firstPurchaseBonus ? (
                  <span className="nexium-status">doubled: first purchase</span>
                ) : null}
                <span className="nexium-status">{PURCHASE_STATUS[p.status]}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
