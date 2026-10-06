// The Nexium store's HTTP side (CLAUDE.md: credits only after the server
// verifies Paystack's webhook signature, once per reference, never from the
// browser):
//   GET  /store/config               is the store open, test mode or live
//   POST /store/checkout             signed-in 18+ Legend picks a bundle; the server
//                                    makes the reference and the Paystack transaction
//   GET  /store/purchases/:reference where a purchase stands (the buyer only)
//   GET  /store/offer                offers the signed-in Legend can still get (first purchase doubled)
//   POST /paystack/webhook           Paystack's signed events; the only path that credits

import { randomBytes } from "node:crypto";
import express, { type Application, type Request, type Response } from "express";
import {
  NEXIUM_MESSAGES,
  STORE_CURRENCY,
  TRANSFER_RULES,
  bundleById,
  purchaseCredit,
  type CheckoutResponse,
  type ProgressDoc,
  type PurchaseStatusResponse,
  type StoreConfig,
  type StoreOfferResponse,
} from "@eternal-nexus/shared";
import { readOnly } from "../economy/rules";
import { purchaseView } from "../economy/transfers";
import { getServices, type CreditOutcome, type PaymentRecord, type VerifiedUser } from "../services";
import { socialHub } from "../social/hub";
import { initializeTransaction, storeOpen, testMode, validSignature } from "./paystack";
import { settlePending } from "./settle";
import { ABUSE_ERROR, KeyedRateLimiter, allowEconomy, allowRead } from "../security/limits";
import { serial } from "../security/serial";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Checkouts per account per window (stops someone flooding Paystack with transactions). */
const CHECKOUT_LIMIT = 8;
const CHECKOUT_WINDOW_MS = 10 * 60 * 1000;
/** Opening the same bundle again within this time reuses the open transaction instead of making another. */
const REUSE_MS = 20 * 60 * 1000;

const recentCheckouts = new KeyedRateLimiter(CHECKOUT_LIMIT, CHECKOUT_WINDOW_MS);
const openCheckouts = new Map<string, { reference: string; accessCode: string; at: number }>();
const checkoutRequests = new Map<string, Promise<unknown>>();

/**
 * Adds the purchased Nexium (and locks it against transfers for a week). Runs
 * inside the store's transaction. A Legend's first ever purchase is doubled:
 * the progress flag (set by every credit, in the same transaction) makes that
 * happen once, and `paidBefore` covers purchases from before the flag existed.
 * The amount comes from the payment record made at checkout, so purchases of
 * bundles no longer sold credit what they were bought for.
 */
export function creditRule(now: number, paidBefore = false) {
  return (current: ProgressDoc, payment: PaymentRecord): CreditOutcome => {
    const p = structuredClone(current);
    const first = !p.grants.firstPurchase && !paidBefore;
    const { nexium, firstPurchaseBonus } = purchaseCredit(payment.nexium, first);
    p.nexium += nexium;
    p.grants = { ...p.grants, firstPurchase: true };
    const lockMs = TRANSFER_RULES.purchaseLockDays * DAY_MS;
    p.purchaseLots = [
      ...(p.purchaseLots ?? []).filter((l) => now - l.at < lockMs),
      { ref: payment.reference, nexium, at: now },
    ];
    return {
      ok: true,
      progress: p,
      changed: true,
      credited: nexium,
      firstPurchaseBonus,
      entry: { kind: "purchase", ref: payment.reference, quantity: 1, nexium, balanceAfter: p.nexium },
    };
  };
}

/** Can this Legend still get the first-purchase bonus? */
export async function firstPurchaseOpen(uid: string): Promise<boolean> {
  const { store } = getServices();
  const read = await store.mutate(uid, null, readOnly);
  if (!read.ok || read.progress.grants.firstPurchase) return false;
  return !(await store.hasPaidPurchase(uid));
}

/** A signed Paystack event. Returns the HTTP status to answer with (500 makes Paystack retry later). */
export async function handlePaystackEvent(event: unknown): Promise<number> {
  const e = (event && typeof event === "object" ? event : {}) as { event?: string; data?: Record<string, unknown> };
  const data = e.data ?? {};
  const reference = typeof data.reference === "string" ? data.reference : "";
  if (!reference || !e.event?.startsWith("charge.")) {
    console.info(`[paystack] ignored ${e.event ?? "event"}`);
    return 200;
  }
  const { store } = getServices();
  const payment = await store.loadPayment(reference);
  if (!payment) {
    // Not one of ours (another app on the same Paystack account, or a test from the dashboard).
    console.warn(`[paystack] ${e.event} for unknown reference ${reference}`);
    return 200;
  }

  if (e.event === "charge.success" && data.status === "success") {
    const amount = Number(data.amount);
    const currency = String(data.currency ?? "");
    const meta = (data.metadata && typeof data.metadata === "object" ? data.metadata : {}) as Record<string, unknown>;
    if (amount !== payment.amountKobo || currency !== payment.currency || (meta.uid !== undefined && meta.uid !== payment.uid)) {
      const note = `Paid ${amount} ${currency} for a ${payment.amountKobo} ${payment.currency} bundle${meta.uid !== undefined && meta.uid !== payment.uid ? " (different account)" : ""}`;
      console.error(`[paystack] ${reference} NOT credited: ${note}`);
      await store.updatePayment(reference, { status: "review", note });
      return 200;
    }
    const paidBefore = await store.hasPaidPurchase(payment.uid, reference);
    const out = await store.creditPayment(reference, creditRule(Date.now(), paidBefore));
    if (!out.ok) {
      console.error(`[paystack] ${reference} credit failed: ${out.error}`);
      return 500;
    }
    if (out.credited) {
      const { nexium, firstPurchaseBonus } = out.payment;
      console.info(`[paystack] ${reference} credited ${nexium} Nexium to ${payment.uid}${firstPurchaseBonus ? " (first purchase, doubled)" : ""}`);
      const hub = socialHub();
      hub.notice(
        payment.uid,
        firstPurchaseBonus
          ? `Payment received: ${nexium.toLocaleString()} Nexium added to your Legend (doubled: first purchase).`
          : `Payment received: ${nexium.toLocaleString()} Nexium added to your Legend.`,
      );
      if (out.progress) hub.sendTo(payment.uid, NEXIUM_MESSAGES.progress, { progress: out.progress });
    } else {
      console.info(`[paystack] ${reference} already credited (duplicate event)`);
    }
    return 200;
  }

  if (data.status === "failed") {
    await store.updatePayment(reference, { status: "failed", note: String(data.gateway_response ?? "Payment failed").slice(0, 200) });
  }
  return 200;
}

/** The buyer's purchase, checking with Paystack (read only) if it's been pending for a while. */
export async function purchaseStatus(uid: string, reference: string): Promise<PurchaseStatusResponse> {
  const found = await getServices().store.loadPayment(reference);
  if (!found || found.uid !== uid) return { ok: false, error: "No purchase with that reference." };
  // Paid on Paystack's side: credited only when the signed webhook arrives (usually seconds later).
  const { payment, confirming } = await settlePending(found);
  return { ok: true, purchase: purchaseView(payment), confirming };
}

/** Starts a purchase: checks the buyer, makes the reference and the Paystack transaction. */
export async function checkout(token: string, body: unknown): Promise<{ code: number; body: CheckoutResponse }> {
  if (!storeOpen()) return { code: 503, body: { ok: false, error: "The store isn't open yet." } };
  const { verifyToken } = getServices();
  let user;
  try {
    user = await verifyToken(token);
  } catch {
    return { code: 401, body: { ok: false, error: "Your sign-in has expired. Sign in again." } };
  }
  if (!user.adult) return { code: 403, body: { ok: false, error: "Confirm your age first: the store is for adults only." } };
  if (!allowEconomy(user.uid)) return { code: 429, body: { ok: false, error: ABUSE_ERROR } };
  return serial(checkoutRequests, user.uid, () => checkoutForUser(user, body));
}

async function checkoutForUser(user: VerifiedUser, body: unknown): Promise<{ code: number; body: CheckoutResponse }> {
  const { store } = getServices();
  const bundle = bundleById((body as { bundleId?: unknown } | null)?.bundleId);
  if (!bundle) return { code: 400, body: { ok: false, error: "That bundle isn't for sale." } };
  const legend = await store.loadLegend(user.uid);
  if (!legend) return { code: 403, body: { ok: false, error: "Create your Legend first." } };
  if (!user.email) return { code: 400, body: { ok: false, error: "Paystack needs an email address on your account." } };

  const now = Date.now();
  const key = `${user.uid}|${bundle.id}`;
  const open = openCheckouts.get(key);
  if (open && now - open.at < REUSE_MS) {
    const p = await store.loadPayment(open.reference);
    if (p?.status === "pending") return { code: 200, body: { ok: true, reference: open.reference, accessCode: open.accessCode } };
  }
  if (!recentCheckouts.allow(user.uid, now)) return { code: 429, body: { ok: false, error: "Too many checkouts. Wait a few minutes." } };

  const reference = `EN-${now.toString(36)}-${randomBytes(6).toString("hex")}`;
  // The record exists before Paystack does, so a payment can never arrive for a reference we don't know.
  await store.createPayment({
    reference,
    uid: user.uid,
    legendName: legend.name,
    bundleId: bundle.id,
    bundleName: bundle.name,
    nexium: bundle.nexium,
    amountKobo: bundle.priceKobo,
    currency: STORE_CURRENCY,
    status: "pending",
    createdAt: now,
    paidAt: null,
    updatedAt: now,
  });
  try {
    const { accessCode } = await initializeTransaction({
      email: user.email,
      amountKobo: bundle.priceKobo,
      currency: STORE_CURRENCY,
      reference,
      metadata: { uid: user.uid, bundleId: bundle.id, legend: legend.name },
    });
    for (const [id, value] of openCheckouts) if (now - value.at >= REUSE_MS) openCheckouts.delete(id);
    if (openCheckouts.size < 10_000) openCheckouts.set(key, { reference, accessCode, at: now });
    return { code: 200, body: { ok: true, reference, accessCode } };
  } catch (e) {
    console.error(`[paystack] initialize ${reference} failed`, e);
    await store.updatePayment(reference, { status: "failed", note: "Couldn't start the payment" });
    return { code: 502, body: { ok: false, error: "Paystack couldn't start the payment. Try again." } };
  }
}

export function registerStoreRoutes(app: Application, originAllowed: (origin: string | undefined) => boolean) {
  const cors = (req: Request, res: Response, methods: string) => {
    const origin = req.headers.origin;
    if (origin && originAllowed(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", methods);
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.setHeader("Access-Control-Max-Age", "600");
    }
  };
  const bearer = (req: Request) => {
    const auth = req.headers.authorization ?? "";
    return auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  };

  app.get("/store/config", (req, res) => {
    cors(req, res, "GET, OPTIONS");
    res.json({ open: storeOpen(), testMode: testMode() } satisfies StoreConfig);
  });

  app.options("/store/offer", (req, res) => {
    cors(req, res, "GET, OPTIONS");
    res.sendStatus(204);
  });
  app.get("/store/offer", async (req, res) => {
    cors(req, res, "GET, OPTIONS");
    res.setHeader("Cache-Control", "no-store");
    let user: VerifiedUser;
    try {
      user = await getServices().verifyToken(bearer(req));
    } catch {
      res.status(401).json({ ok: false, error: "Sign in again." } satisfies StoreOfferResponse);
      return;
    }
    if (!allowRead(user.uid)) {
      res.status(429).json({ ok: false, error: ABUSE_ERROR } satisfies StoreOfferResponse);
      return;
    }
    try {
      res.json({ ok: true, firstPurchase: await firstPurchaseOpen(user.uid) } satisfies StoreOfferResponse);
    } catch (e) {
      console.error("store offer failed", e);
      res.status(500).json({ ok: false, error: "Couldn't check offers." } satisfies StoreOfferResponse);
    }
  });

  app.options("/store/checkout", (req, res) => {
    cors(req, res, "POST, OPTIONS");
    res.sendStatus(204);
  });
  app.post("/store/checkout", express.json({ limit: "2kb" }), async (req, res) => {
    cors(req, res, "POST, OPTIONS");
    res.setHeader("Cache-Control", "no-store");
    const token = bearer(req);
    if (!token) {
      res.status(401).json({ ok: false, error: "Sign in first." } satisfies CheckoutResponse);
      return;
    }
    try {
      const out = await checkout(token, req.body);
      res.status(out.code).json(out.body);
    } catch (e) {
      console.error("checkout failed", e);
      res.status(500).json({ ok: false, error: "The server couldn't start the payment. Try again." } satisfies CheckoutResponse);
    }
  });

  app.options("/store/purchases/:reference", (req, res) => {
    cors(req, res, "GET, OPTIONS");
    res.sendStatus(204);
  });
  app.get("/store/purchases/:reference", async (req, res) => {
    cors(req, res, "GET, OPTIONS");
    res.setHeader("Cache-Control", "no-store");
    try {
      const user = await getServices().verifyToken(bearer(req));
      if (!user.adult) {
        res.status(403).json({ ok: false, error: "Confirm your age first." });
        return;
      }
      if (!allowRead(user.uid)) {
        res.status(429).json({ ok: false, error: ABUSE_ERROR });
        return;
      }
      res.json(await purchaseStatus(user.uid, String(req.params.reference)));
    } catch {
      res.status(401).json({ ok: false, error: "Sign in again." } satisfies PurchaseStatusResponse);
    }
  });

  // Paystack → us. The raw body is needed to check the signature, so no JSON parser before it.
  app.post("/paystack/webhook", express.raw({ type: "*/*", limit: "256kb" }), async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!validSignature(raw, req.headers["x-paystack-signature"])) {
      console.warn("[paystack] webhook with a bad or missing signature refused");
      res.sendStatus(401);
      return;
    }
    let event: unknown;
    try {
      event = JSON.parse(raw.toString("utf8"));
    } catch {
      res.sendStatus(400);
      return;
    }
    try {
      res.sendStatus(await handlePaystackEvent(event));
    } catch (e) {
      console.error("[paystack] webhook failed", e);
      res.sendStatus(500);
    }
  });
}
