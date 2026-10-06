// Nexium transfers on the server. A Legend may send to a friend or a party
// member; the sender pays `amount`, TRANSFER_RULES.taxRate of it is burned and
// the rest arrives. Daily send/receive limits, the account-age and floor-10
// rules for senders, and the 7-day lock on bought Nexium are all checked here,
// inside the same transaction that moves the Nexium. Every transfer is in both
// ledgers and both players' transfer history.

import { createHash } from "node:crypto";
import {
  NEXIUM_MESSAGES,
  REQUEST_ID_PATTERN,
  TRANSFER_RULES,
  lockedNexium,
  transferDay,
  transferQuote,
  type NexiumHistory,
  type NexiumStatus,
  type ProgressDoc,
  type PurchaseView,
  type SendNexiumRequest,
  type SendNexiumResponse,
  type TransferView,
} from "@eternal-nexus/shared";
import { getServices, type PairOutcome, type PaymentRecord, type TransferRecord } from "../services";
import { socialHub } from "../social/hub";
import { settlePending } from "../store/settle";
import { readOnly } from "./rules";

const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY = 50;

/** Moves the Nexium, or says why not. Runs inside the store's transaction. */
export function transferRule(t: Pick<TransferRecord, "amount" | "tax" | "received" | "toName" | "id">, now: number) {
  return (from: ProgressDoc, to: ProgressDoc): PairOutcome => {
    if (from.checkpointFloor < TRANSFER_RULES.minCheckpoint)
      return { ok: false, error: `Reach floor ${TRANSFER_RULES.minCheckpoint} in Terra before sending Nexium.` };
    const { locked } = lockedNexium(from, now);
    if (from.nexium - locked < t.amount) {
      return {
        ok: false,
        error:
          locked > 0
            ? `You can send ${Math.max(0, from.nexium - locked).toLocaleString()} Nexium: ${locked.toLocaleString()} you bought is locked for ${TRANSFER_RULES.purchaseLockDays} days.`
            : "Not enough Nexium.",
      };
    }
    const sent = transferDay(from, now);
    if (sent.sent + t.amount > TRANSFER_RULES.dailySend) {
      const left = Math.max(0, TRANSFER_RULES.dailySend - sent.sent);
      return {
        ok: false,
        error: `You can send ${left.toLocaleString()} more Nexium today (daily limit ${TRANSFER_RULES.dailySend.toLocaleString()}).`,
      };
    }
    const got = transferDay(to, now);
    if (got.received + t.received > TRANSFER_RULES.dailyReceive) {
      return { ok: false, error: `${t.toName} can't receive that much more today.` };
    }
    const f = structuredClone(from);
    f.nexium -= t.amount;
    f.transfers = { ...sent, sent: sent.sent + t.amount };
    const r = structuredClone(to);
    r.nexium += t.received;
    r.transfers = { ...got, received: got.received + t.received };
    return {
      ok: true,
      from: f,
      to: r,
      entryFrom: { kind: "transfer-out", ref: t.id, quantity: 1, nexium: -t.amount, balanceAfter: f.nexium },
      entryTo: { kind: "transfer-in", ref: t.id, quantity: 1, nexium: t.received, balanceAfter: r.nexium },
    };
  };
}

/**
 * Owner tool: undo a transfer. The receiver gives back what they got (as much
 * as they still have); the sender gets that back, plus the burned tax if all
 * of it came back.
 */
export function reverseRule(
  t: TransferRecord,
  from: ProgressDoc,
  to: ProgressDoc,
): PairOutcome & { recovered?: number; refunded?: number } {
  const recovered = Math.min(t.received, to.nexium);
  const refunded = recovered + (recovered === t.received ? t.tax : 0);
  const f = structuredClone(from);
  f.nexium += refunded;
  const r = structuredClone(to);
  r.nexium -= recovered;
  return {
    ok: true,
    from: f,
    to: r,
    recovered,
    refunded,
    entryFrom: { kind: "transfer-reversal", ref: t.id, quantity: 1, nexium: refunded, balanceAfter: f.nexium },
    entryTo: { kind: "transfer-reversal", ref: t.id, quantity: 1, nexium: -recovered, balanceAfter: r.nexium },
  };
}

export function transferView(t: TransferRecord, uid: string): TransferView {
  const sent = t.from === uid;
  return {
    id: t.id,
    at: t.at,
    direction: sent ? "sent" : "received",
    other: sent ? t.toName : t.fromName,
    amount: t.amount,
    tax: t.tax,
    received: t.received,
    reversed: Boolean(t.reversed),
  };
}

export function purchaseView(p: PaymentRecord): PurchaseView {
  return {
    reference: p.reference,
    bundleId: p.bundleId,
    bundleName: p.bundleName,
    nexium: p.nexium,
    ...(p.firstPurchaseBonus ? { firstPurchaseBonus: p.firstPurchaseBonus } : {}),
    amountKobo: p.amountKobo,
    status: p.status,
    createdAt: p.createdAt,
    paidAt: p.paidAt,
  };
}

/** Why this account can't send yet (null: it can). */
async function senderBlock(uid: string, p: ProgressDoc, now: number): Promise<string | null> {
  const created = await getServices().accounts.createdAt(uid);
  const minAge = TRANSFER_RULES.minAccountAgeDays * DAY_MS;
  if (created === null || now - created < minAge) {
    const days = created === null ? TRANSFER_RULES.minAccountAgeDays : Math.ceil((minAge - (now - created)) / DAY_MS);
    return `New accounts can send Nexium after ${TRANSFER_RULES.minAccountAgeDays} days (${days} to go).`;
  }
  if (p.checkpointFloor < TRANSFER_RULES.minCheckpoint)
    return `Reach floor ${TRANSFER_RULES.minCheckpoint} in Terra before sending Nexium.`;
  return null;
}

export async function nexiumStatus(uid: string, now = Date.now()): Promise<NexiumStatus> {
  const { progress } = await getServices().store.mutate(uid, null, readOnly);
  const { locked, until } = lockedNexium(progress, now);
  const day = transferDay(progress, now);
  return {
    balance: progress.nexium,
    sendable: Math.max(0, progress.nexium - locked),
    locked,
    lockedUntil: until,
    sentToday: day.sent,
    receivedToday: day.received,
    blockedReason: await senderBlock(uid, progress, now),
    recipients: socialHub()
      .transferTargets(uid)
      .map((t) => t.name),
  };
}

export async function sendNexium(uid: string, m: SendNexiumRequest): Promise<SendNexiumResponse> {
  const now = Date.now();
  const amount = Number(m?.amount);
  if (typeof m?.requestId !== "string" || !REQUEST_ID_PATTERN.test(m.requestId)) return { ok: false, error: "Bad request." };
  if (!Number.isInteger(amount) || amount < TRANSFER_RULES.minAmount || amount > TRANSFER_RULES.maxAmount) {
    return {
      ok: false,
      error: `Send ${TRANSFER_RULES.minAmount.toLocaleString()} to ${TRANSFER_RULES.maxAmount.toLocaleString()} Nexium at a time.`,
    };
  }
  const hub = socialHub();
  const name = typeof m.to === "string" ? m.to.trim().toLowerCase() : "";
  const to = hub.transferTargets(uid).find((t) => t.name.toLowerCase() === name);
  if (!to) return { ok: false, error: "You can only send Nexium to a friend or a member of your party." };
  const { progress } = await getServices().store.mutate(uid, null, readOnly);
  const blocked = await senderBlock(uid, progress, now);
  if (blocked) return { ok: false, error: blocked };

  const q = transferQuote(amount);
  // One id per sender and request: a repeated request is the same transfer, never a second one.
  const id = `tr-${createHash("sha256").update(`${uid}|${m.requestId}`).digest("hex").slice(0, 24)}`;
  const record: TransferRecord = { id, from: uid, fromName: hub.displayName(uid), to: to.uid, toName: to.name, ...q, at: now };
  const out = await getServices().store.saveTransfer(record, transferRule(record, now));
  if (!out.ok) return out;
  if (!out.duplicate) {
    hub.notice(to.uid, `${record.fromName} sent you ${q.received.toLocaleString()} Nexium.`);
    hub.sendTo(to.uid, NEXIUM_MESSAGES.progress, { progress: out.to });
    console.info(`[transfer] ${id} ${uid} → ${to.uid}: ${q.amount} (tax ${q.tax}, received ${q.received})`);
  }
  return {
    ok: true,
    note: `Sent ${q.received.toLocaleString()} Nexium to ${to.name} (${q.tax.toLocaleString()} burned as tax).`,
    transfer: transferView(record, uid),
    progress: out.from,
  };
}

export async function nexiumHistory(uid: string): Promise<NexiumHistory> {
  const { store } = getServices();
  const [transfers, receipts] = await Promise.all([store.loadTransfers(uid, HISTORY), store.loadReceipts(uid, HISTORY)]);
  // Purchases still pending (a popup closed, a card declined): settle the last few with Paystack.
  const settled = await Promise.all(
    receipts.map(async (r, i) => {
      if (r.status !== "pending" || i >= 5) return r;
      const full = await store.loadPayment(r.reference);
      return full ? (await settlePending(full)).payment : r;
    }),
  );
  return { transfers: transfers.map((t) => transferView(t, uid)), purchases: settled.map(purchaseView) };
}
