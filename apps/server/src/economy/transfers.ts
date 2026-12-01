// Nexium transfers on the server. A Legend may send to a friend or a party
// member; the sender pays `amount`, TRANSFER_RULES.taxRate of it is burned and
// the rest arrives. Daily send/receive limits, the account-age and floor-10
// rules for senders, and the 7-day lock on bought Nexium are all checked here,
// inside the same transaction that moves the Nexium. Every transfer is in both
// ledgers and both players' transfer history.

import { createHash } from "node:crypto";
import {
  ITEM_GIFT,
  BOOK_MAX_STACK,
  SKILLS,
  bookName,
  canBeBook,
  isBoundBook,
  MATERIALS,
  NEXIUM_MESSAGES,
  REQUEST_ID_PATTERN,
  TRANSFER_RULES,
  type GiftItemRequest,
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
  // A gift of a material: as many as the receiver still has go back; the fee too if all of them do.
  if (t.item) {
    const back = Math.min(t.item.count, to.inventory[t.item.id] ?? 0);
    const refunded = back === t.item.count ? t.amount : 0;
    const f = structuredClone(from);
    const r = structuredClone(to);
    f.inventory[t.item.id] = (f.inventory[t.item.id] ?? 0) + back;
    f.nexium += refunded;
    r.inventory[t.item.id] = (r.inventory[t.item.id] ?? 0) - back;
    if (r.inventory[t.item.id]! <= 0) delete r.inventory[t.item.id];
    return {
      ok: true,
      from: f,
      to: r,
      recovered: back,
      refunded,
      entryFrom: { kind: "transfer-reversal", ref: t.id, quantity: back, nexium: refunded, balanceAfter: f.nexium },
      entryTo: { kind: "transfer-reversal", ref: t.id, quantity: back, nexium: 0, balanceAfter: r.nexium },
    };
  }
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
    ...(t.item ? { item: { ...t.item } } : {}),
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

/**
 * Gives a tradable material (the Eternium Ingot) to a friend or a party
 * member: the giver pays ITEM_GIFT.feePerItem Nexium per item (all burned),
 * within the daily limits, with the same account rules as sending Nexium.
 */
export function giftRule(t: Pick<TransferRecord, "amount" | "toName" | "id"> & { item: { id: string; count: number } }, now: number) {
  return (from: ProgressDoc, to: ProgressDoc): PairOutcome => {
    if (from.checkpointFloor < TRANSFER_RULES.minCheckpoint) return { ok: false, error: `Reach floor ${TRANSFER_RULES.minCheckpoint} in Terra before giving items.` };
    // A Skill Book or Scroll ("book:<skill>", skillBooks.ts) lives in books; a material in the inventory.
    const book = t.item.id.startsWith("book:") ? t.item.id.slice(5) : null;
    const bag = (p: ProgressDoc) => (book ? (p.books ??= {}) : p.inventory);
    const key = book ?? t.item.id;
    const have = (book ? from.books?.[book] : from.inventory[t.item.id]) ?? 0;
    const name = book ? bookName(book) : (MATERIALS[t.item.id]?.name ?? t.item.id);
    if (have < t.item.count) return { ok: false, error: `You have ${have} ${name}${have === 1 ? "" : "s"}.` };
    const { locked } = lockedNexium(from, now);
    if (from.nexium - locked < t.amount) return { ok: false, error: `Giving costs ${t.amount.toLocaleString()} Nexium (burned). You don't have enough to spend.` };
    const sent = transferDay(from, now);
    if ((sent.given ?? 0) + t.item.count > ITEM_GIFT.dailyGive)
      return { ok: false, error: `You can give ${Math.max(0, ITEM_GIFT.dailyGive - (sent.given ?? 0))} more today (daily limit ${ITEM_GIFT.dailyGive}).` };
    const got = transferDay(to, now);
    if ((got.got ?? 0) + t.item.count > ITEM_GIFT.dailyReceive) return { ok: false, error: `${t.toName} can't receive that many more today.` };
    if (book && (to.books?.[book] ?? 0) + t.item.count > BOOK_MAX_STACK) return { ok: false, error: `${t.toName} can't hold any more of that book.` };
    const f = structuredClone(from);
    f.nexium -= t.amount;
    const fb = bag(f);
    fb[key] = have - t.item.count;
    if (fb[key]! <= 0) delete fb[key];
    if (book && !Object.keys(fb).length) delete f.books;
    f.transfers = { ...sent, given: (sent.given ?? 0) + t.item.count };
    const r = structuredClone(to);
    const rb = bag(r);
    rb[key] = (rb[key] ?? 0) + t.item.count;
    r.transfers = { ...got, got: (got.got ?? 0) + t.item.count };
    return {
      ok: true,
      from: f,
      to: r,
      entryFrom: { kind: "transfer-out", ref: t.id, quantity: t.item.count, nexium: -t.amount, balanceAfter: f.nexium },
      entryTo: { kind: "transfer-in", ref: t.id, quantity: t.item.count, nexium: 0, balanceAfter: r.nexium },
    };
  };
}

export async function giftItem(uid: string, m: GiftItemRequest): Promise<SendNexiumResponse> {
  const now = Date.now();
  const count = Number(m?.count);
  if (typeof m?.requestId !== "string" || !REQUEST_ID_PATTERN.test(m.requestId)) return { ok: false, error: "Bad request." };
  const bookSkill = typeof m.item === "string" && m.item.startsWith("book:") ? m.item.slice(5) : null;
  // Books can be given (canon: "traded between Legends"); skill cores are bound to whoever won them.
  const mat =
    bookSkill !== null
      ? canBeBook(SKILLS[bookSkill]) && !isBoundBook(bookSkill)
        ? { id: `book:${bookSkill}`, name: bookName(bookSkill), tradable: true }
        : undefined
      : typeof m.item === "string"
        ? MATERIALS[m.item]
        : undefined;
  if (!mat || !mat.tradable) return { ok: false, error: "That can't be given to another Legend." };
  if (!Number.isInteger(count) || count < 1 || count > ITEM_GIFT.maxCount) return { ok: false, error: `Give 1 to ${ITEM_GIFT.maxCount} at a time.` };
  const hub = socialHub();
  const name = typeof m.to === "string" ? m.to.trim().toLowerCase() : "";
  const to = hub.transferTargets(uid).find((t) => t.name.toLowerCase() === name);
  if (!to) return { ok: false, error: "You can only give items to a friend or a member of your party." };
  const { progress } = await getServices().store.mutate(uid, null, readOnly);
  const blocked = await senderBlock(uid, progress, now);
  if (blocked) return { ok: false, error: blocked.replace("send Nexium", "give items") };
  const fee = ITEM_GIFT.feePerItem * count;
  const id = `gf-${createHash("sha256").update(`${uid}|${m.requestId}`).digest("hex").slice(0, 24)}`;
  const record: TransferRecord = { id, from: uid, fromName: hub.displayName(uid), to: to.uid, toName: to.name, amount: fee, tax: fee, received: 0, at: now, item: { id: mat.id, count } };
  const out = await getServices().store.saveTransfer(record, giftRule({ ...record, item: record.item! }, now));
  if (!out.ok) return out;
  const what = `${count} ${mat.name}${count === 1 ? "" : "s"}`;
  if (!out.duplicate) {
    hub.notice(to.uid, `${record.fromName} gave you ${what}.`);
    hub.sendTo(to.uid, NEXIUM_MESSAGES.progress, { progress: out.to });
    console.info(`[gift] ${id} ${uid} → ${to.uid}: ${what} (fee ${fee} burned)`);
  }
  return {
    ok: true,
    note: `Gave ${what} to ${to.name} (${fee.toLocaleString()} Nexium burned as the fee).`,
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
