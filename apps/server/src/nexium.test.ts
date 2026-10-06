// Nexium transfers and the Paystack store, with real WebSocket players, real
// HTTP requests to the game server, and a local stand-in for Paystack's API
// (in-memory store):
//  - transfers: friends/party only, the burned tax, min/max, daily send and
//    receive limits, new accounts and floor 10, bought Nexium locked for 7 days,
//    duplicates, the ledger and history, notifications, the owner's view and reversal;
//  - the store: checkout made by the server, signed webhooks only, amount and
//    currency checks, credit once per reference, failed, abandoned, duplicate
//    and late payments, receipts.
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import {
  ADMIN_MESSAGES,
  DEFAULT_APPEARANCE,
  HUB_MESSAGES,
  NEXIUM_BUNDLES,
  NEXIUM_MESSAGES,
  NOT_A_REQUEST,
  SOCIAL_MESSAGES,
  TRANSFER_RULES,
  defaultProgress,
  transferQuote,
  type AdminResponse,
  type AdminTransfersResponse,
  type CheckoutResponse,
  type ClassId,
  type NexiumHistory,
  type NexiumStatus,
  type ProgressDoc,
  type PurchaseStatusResponse,
  type SendNexiumResponse,
  type SocialNotice,
  type SocialState,
  type StoreConfig,
  type StoreOfferResponse,
} from "@eternal-nexus/shared";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";

const PORT = 25680;
const PAYSTACK_PORT = 25681;
// Not a real key (just shaped like a test key so the server treats the store as open in test mode).
const SECRET = "sk_test_stand-in-key";
const BASE = `http://localhost:${PORT}`;
const mem = memoryServices();
setServices(mem);
const server = makeServer();

const PLAYERS: Record<string, { name: string; classId: ClassId; checkpoint: number }> = {
  kai: { name: "Kaivane", classId: "swordsman", checkpoint: 10 },
  lio: { name: "Liora", classId: "mage", checkpoint: 10 },
  mos: { name: "Mossbeck", classId: "merchant", checkpoint: 0 },
  nia: { name: "Niamba", classId: "mage", checkpoint: 20 },
  oro: { name: "Orolund", classId: "swordsman", checkpoint: 10 },
  boss: { name: "Overseer", classId: "mage", checkpoint: 10 },
  buyer: { name: "Buyerin", classId: "merchant", checkpoint: 10 },
  veteran: { name: "Vetteran", classId: "swordsman", checkpoint: 10 },
  twin: { name: "Twinnet", classId: "mage", checkpoint: 10 },
};
for (const [uid, p] of Object.entries(PLAYERS)) {
  mem.legends.set(uid, { name: p.name, classId: p.classId, appearance: DEFAULT_APPEARANCE });
  mem.progress.set(uid, { ...defaultProgress(), nexium: 10_000, checkpointFloor: p.checkpoint, grants: { initialSpawn: true } });
}
mem.admins.add("boss");
// Mossbeck's account is a day old.
mem.createdAt.set("mos", Date.now() - 24 * 60 * 60 * 1000);

/* ---------- A local stand-in for Paystack's API ---------- */

interface FakeTx {
  reference: string;
  amount: number;
  currency: string;
  email: string;
  metadata: Record<string, string>;
  status: "ongoing" | "success" | "failed" | "abandoned";
}
const paystack = new Map<string, FakeTx>();
let paystackDown = false;
const fake: Server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const send = (code: number, json: unknown) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(json));
    };
    if (req.headers.authorization !== `Bearer ${SECRET}`) return send(401, { status: false, message: "Invalid key" });
    if (paystackDown) return send(503, { status: false, message: "down" });
    if (req.method === "POST" && req.url === "/transaction/initialize") {
      const b = JSON.parse(body) as FakeTx;
      if (paystack.has(b.reference)) return send(400, { status: false, message: "Duplicate Transaction Reference" });
      paystack.set(b.reference, { ...b, status: "ongoing" });
      return send(200, { status: true, data: { access_code: `ac_${b.reference}`, reference: b.reference, authorization_url: "x" } });
    }
    const m = /^\/transaction\/verify\/(.+)$/.exec(req.url ?? "");
    if (req.method === "GET" && m) {
      const tx = paystack.get(decodeURIComponent(m[1]!));
      if (!tx) return send(400, { status: false, message: "Transaction reference not found" });
      return send(200, {
        status: true,
        data: { status: tx.status, amount: tx.amount, currency: tx.currency, gateway_response: tx.status === "failed" ? "Declined" : "" },
      });
    }
    send(404, { status: false, message: "Not found" });
  });
});

before(async () => {
  process.env.PAYSTACK_API_BASE = `http://localhost:${PAYSTACK_PORT}`;
  await new Promise<void>((r) => fake.listen(PAYSTACK_PORT, r));
  await server.listen(PORT);
});
after(async () => {
  delete process.env.PAYSTACK_SECRET_KEY;
  delete process.env.PAYSTACK_API_BASE;
  fake.close();
  await server.gracefullyShutdown(false);
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check: () => boolean, ms = 4000, what = "condition") {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}

interface Player {
  uid: string;
  room: Room;
  state: SocialState | null;
  notices: string[];
  progress: ProgressDoc[];
}
async function town(uid: string): Promise<Player> {
  const c = new Client(BASE);
  c.auth.token = `test:${uid}`;
  const room = await c.joinOrCreate("aetheria");
  const p: Player = { uid, room, state: null, notices: [], progress: [] };
  room.onMessage(SOCIAL_MESSAGES.state, (s: SocialState) => (p.state = s));
  room.onMessage(SOCIAL_MESSAGES.notice, (n: SocialNotice) => p.notices.push(n.text));
  room.onMessage(NEXIUM_MESSAGES.progress, (m: { progress: ProgressDoc }) => p.progress.push(m.progress));
  for (const t of [HUB_MESSAGES.chatLine, HUB_MESSAGES.snap, "missions:state"]) room.onMessage(t, () => {});
  await room.request(HUB_MESSAGES.hello);
  await waitFor(() => p.state !== null, 3000, `${uid} state`);
  return p;
}
const rid = () => `req-${Math.random().toString(36).slice(2, 12)}`;
const send = (p: Player, to: string, amount: number, requestId = rid()) =>
  p.room.request(NEXIUM_MESSAGES.send, { to, amount, requestId }) as Promise<SendNexiumResponse>;
const status = async (p: Player) => ((await p.room.request(NEXIUM_MESSAGES.status)) as { status: NexiumStatus }).status;
const nexium = (uid: string) => mem.progress.get(uid)!.nexium;
async function befriend(a: Player, b: Player, bName: string, aName: string) {
  await a.room.request(SOCIAL_MESSAGES.friendRequest, { name: bName });
  await b.room.request(SOCIAL_MESSAGES.friendReply, { name: aName, accept: true });
  await waitFor(() => Boolean(a.state?.friends.some((f) => f.name === bName)), 3000, "friends");
}

test("Transfers: friends or party only, the burned tax, limits, eligibility, purchase lock, history, notices", async () => {
  // The tax, at the edges.
  assert.deepEqual(transferQuote(10), { amount: 10, tax: 1, received: 9 });
  assert.deepEqual(transferQuote(15), { amount: 15, tax: 2, received: 13 }, "rounded up");
  assert.deepEqual(transferQuote(2000), { amount: 2000, tax: 200, received: 1800 });

  const kai = await town("kai");
  const lio = await town("lio");
  const mos = await town("mos");
  const nia = await town("nia");

  // Strangers can't be paid.
  let r = await send(kai, "Liora", 100);
  assert.deepEqual(r, { ok: false, error: "You can only send Nexium to a friend or a member of your party." });
  await befriend(kai, lio, "Liora", "Kaivane");
  assert.deepEqual((await status(kai)).recipients, ["Liora"]);

  // Amount bounds.
  assert.equal((await send(kai, "Liora", 9)).ok, false);
  assert.equal((await send(kai, "Liora", 2001)).ok, false);
  assert.equal((await send(kai, "Liora", 12.5)).ok, false);

  // A transfer: sender pays 1000, 100 burned, 900 arrives; the receiver is told.
  const before = { kai: nexium("kai"), lio: nexium("lio"), total: nexium("kai") + nexium("lio") };
  const requestId = rid();
  r = await send(kai, "liora", 1000, requestId);
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.transfer.tax, 100);
  assert.equal(r.transfer.received, 900);
  assert.equal(nexium("kai"), before.kai - 1000);
  assert.equal(nexium("lio"), before.lio + 900);
  assert.equal(nexium("kai") + nexium("lio"), before.total - 100, "the tax left the economy");
  await waitFor(() => lio.notices.includes("Kaivane sent you 900 Nexium."), 3000, "receiver notice");
  await waitFor(() => lio.progress.at(-1)?.nexium === nexium("lio"), 3000, "receiver balance pushed");
  // The same request again is the same transfer, not a second one.
  r = await send(kai, "Liora", 1000, requestId);
  assert.ok(r.ok);
  assert.equal(nexium("kai"), before.kai - 1000);
  assert.equal(mem.transfers.size, 1);

  // Both ledgers.
  const out = mem.ledgerEntries.get("kai")!.filter((e) => e.kind === "transfer-out");
  const inn = mem.ledgerEntries.get("lio")!.filter((e) => e.kind === "transfer-in");
  assert.deepEqual([out.length, out[0]!.nexium, inn.length, inn[0]!.nexium], [1, -1000, 1, 900]);

  // Daily send limit (3,000): 1,000 sent; 2,000 more is fine, then 10 more isn't.
  assert.ok((await send(kai, "Liora", 2000)).ok);
  r = await send(kai, "Liora", 10);
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /0 more Nexium today/);
  assert.equal((await status(kai)).sentToday, TRANSFER_RULES.dailySend);

  // Daily receive limit (3,000 received): Liora has 900 + 1,800 = 2,700; Niamba sends 400 (360 arrives) → too much.
  await befriend(nia, lio, "Liora", "Niamba");
  r = await send(nia, "Liora", 400);
  assert.deepEqual(r, { ok: false, error: "Liora can't receive that much more today." });
  assert.ok((await send(nia, "Liora", 330)).ok, "297 arrives: exactly the limit");
  assert.equal((await status(lio)).receivedToday, 2997);

  // New accounts and floor 10: Mossbeck is a day old and hasn't reached floor 10.
  await befriend(mos, lio, "Liora", "Mossbeck");
  const ms = await status(mos);
  assert.match(ms.blockedReason!, /after 3 days \(2 to go\)/);
  assert.equal((await send(mos, "Liora", 50)).ok, false);
  mem.createdAt.delete("mos");
  assert.match((await status(mos)).blockedReason!, /Reach floor 10/);
  assert.equal((await send(mos, "Liora", 50)).ok, false);
  // Anyone can receive, though.

  // Bought Nexium is locked for 7 days: Niamba "bought" 9,000 just now.
  const np = mem.progress.get("nia")!;
  np.purchaseLots = [{ ref: "EN-x", nexium: 9_000, at: Date.now() - 60_000 }];
  await befriend(nia, kai, "Kaivane", "Niamba");
  const ns = await status(nia);
  assert.equal(ns.locked, 9_000);
  assert.equal(ns.sendable, np.nexium - 9_000);
  r = await send(nia, "Kaivane", ns.sendable + 10 > 2000 ? 2000 : ns.sendable + 10);
  assert.equal(r.ok, false, "can't send into the locked Nexium");
  assert.match((r as { error: string }).error, /locked for 7 days/);
  np.purchaseLots = [{ ref: "EN-x", nexium: 9_000, at: Date.now() - 8 * 24 * 60 * 60 * 1000 }];
  assert.equal((await status(nia)).locked, 0, "unlocked after 7 days");

  // Party members count too (not friends): Orolund joins Kaivane's party.
  const oro = await town("oro");
  await kai.room.request(SOCIAL_MESSAGES.invite, { name: "Orolund" });
  await waitFor(() => (oro.state?.invites.length ?? 0) > 0, 3000, "invite");
  await oro.room.request(SOCIAL_MESSAGES.inviteReply, { id: oro.state!.invites[0]!.id, accept: true });
  await waitFor(() => Boolean(oro.state?.party), 3000, "party");
  assert.ok((await send(oro, "Kaivane", 100)).ok);

  // Blocking stops it.
  await lio.room.request(SOCIAL_MESSAGES.block, { name: "Niamba" });
  assert.equal((await send(nia, "Liora", 50)).ok, false);

  // History, newest first, from each side.
  const h = (await lio.room.request(NEXIUM_MESSAGES.history)) as NexiumHistory;
  assert.deepEqual(
    h.transfers.map((t) => `${t.direction}:${t.other}:${t.amount}:${t.received}`),
    ["received:Niamba:330:297", "received:Kaivane:2000:1800", "received:Kaivane:1000:900"],
  );
  for (const p of [kai, lio, mos, nia, oro]) await p.room.leave();
});

test("Owner tools: any Legend's transfer history and a reversal (logged); invisible to players", async () => {
  const lio = await town("lio");
  assert.deepEqual(await lio.room.request(ADMIN_MESSAGES.transfers, { name: "Kaivane" }), { ok: false, error: NOT_A_REQUEST });
  const boss = await town("boss");
  const list = (await boss.room.request(ADMIN_MESSAGES.transfers, { name: "kaivane" })) as AdminTransfersResponse;
  assert.ok(list.ok);
  assert.equal(list.name, "Kaivane");
  const first = list.transfers.find((t) => t.direction === "sent" && t.amount === 1000)!;
  assert.ok(first);

  const before = { kai: nexium("kai"), lio: nexium("lio") };
  const res = (await boss.room.request(ADMIN_MESSAGES.reverse, { transferId: first.id })) as AdminResponse;
  assert.ok(res.ok, JSON.stringify(res));
  assert.equal(nexium("lio"), before.lio - 900);
  assert.equal(nexium("kai"), before.kai + 1000, "the sender gets the tax back too when everything is recovered");
  assert.equal(((await boss.room.request(ADMIN_MESSAGES.reverse, { transferId: first.id })) as AdminResponse).ok, false, "only once");
  await waitFor(() => lio.notices.some((n) => /reversed: 900 Nexium taken back/.test(n)), 3000, "notice");

  // A reversal when the receiver already spent some: only what's left comes back, and no tax.
  const second = list.transfers.find((t) => t.amount === 2000)!;
  mem.progress.get("lio")!.nexium = 500;
  const kaiBefore = nexium("kai");
  const partial = (await boss.room.request(ADMIN_MESSAGES.reverse, { transferId: second.id })) as AdminResponse;
  assert.ok(partial.ok && /1,300 had already been spent/.test(partial.note), JSON.stringify(partial));
  assert.equal(nexium("lio"), 0);
  assert.equal(nexium("kai"), kaiBefore + 500);

  const h = (await lio.room.request(NEXIUM_MESSAGES.history)) as NexiumHistory;
  assert.deepEqual(
    h.transfers.filter((t) => t.reversed).map((t) => t.amount),
    [2000, 1000],
  );
  assert.deepEqual(
    mem.adminLog.filter((e) => e.action === "transfers" || e.action === "reverse").map((e) => `${e.action}:${e.ok}`),
    ["transfers:true", "reverse:true", "reverse:false", "reverse:true"],
  );
  await lio.room.leave();
  await boss.room.leave();
});

/* ---------- The store ---------- */

const post = (path: string, body: unknown, token?: string) =>
  fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
const sign = (raw: string, key = SECRET) => createHmac("sha512", key).update(raw).digest("hex");
async function webhook(event: unknown, key = SECRET, signature?: string) {
  const raw = JSON.stringify(event);
  return fetch(`${BASE}/paystack/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-paystack-signature": signature ?? sign(raw, key) },
    body: raw,
  });
}
const success = (reference: string, amount: number, currency = "NGN", uid = "buyer") => ({
  event: "charge.success",
  data: { reference, amount, currency, status: "success", metadata: { uid, bundleId: "x" } },
});
async function checkout(bundleId: string, uid = "buyer"): Promise<CheckoutResponse> {
  return (await (await post("/store/checkout", { bundleId }, `test:${uid}`)).json()) as CheckoutResponse;
}
const statusOf = async (ref: string, uid = "buyer") =>
  (await (
    await fetch(`${BASE}/store/purchases/${ref}`, { headers: { authorization: `Bearer test:${uid}` } })
  ).json()) as PurchaseStatusResponse;

test("Store: closed without the key; the server makes the transaction; signed webhooks only; credit once", async () => {
  delete process.env.PAYSTACK_SECRET_KEY;
  assert.deepEqual(await (await fetch(`${BASE}/store/config`)).json(), { open: false, testMode: false } satisfies StoreConfig);
  assert.equal((await post("/store/checkout", { bundleId: "nx-500" }, "test:buyer")).status, 503);
  process.env.PAYSTACK_SECRET_KEY = SECRET;
  assert.deepEqual(await (await fetch(`${BASE}/store/config`)).json(), { open: true, testMode: true });

  // Signed in and 18+ only; real bundles only.
  assert.equal((await post("/store/checkout", { bundleId: "nx-500" })).status, 401);
  mem.unconfirmed.add("buyer");
  assert.equal((await post("/store/checkout", { bundleId: "nx-500" }, "test:buyer")).status, 403);
  mem.unconfirmed.delete("buyer");
  assert.equal((await post("/store/checkout", { bundleId: "free-stuff" }, "test:buyer")).status, 400);

  const pouch = NEXIUM_BUNDLES.find((b) => b.id === "nx-500")!;
  const [co, concurrent] = await Promise.all([checkout("nx-500"), checkout("nx-500")]);
  assert.ok(co.ok, JSON.stringify(co));
  assert.ok(concurrent.ok);
  assert.equal(concurrent.reference, co.reference, "concurrent requests reuse one transaction");
  assert.match(co.reference, /^EN-/);
  // The server told Paystack the price (the browser never names an amount).
  const tx = paystack.get(co.reference)!;
  assert.deepEqual([tx.amount, tx.currency, tx.email, tx.metadata.uid], [pouch.priceKobo, "NGN", "buyer@test.example", "buyer"]);
  assert.equal(mem.payments.get(co.reference)!.status, "pending");
  // Opening the same bundle again reuses the open transaction.
  assert.equal(((await checkout("nx-500")) as { reference: string }).reference, co.reference);

  // Never bought before: the first purchase will be doubled, and the store says so.
  const offer = async (uid = "buyer") =>
    (await (await fetch(`${BASE}/store/offer`, { headers: { authorization: `Bearer test:${uid}` } })).json()) as StoreOfferResponse;
  assert.deepEqual(await offer(), { ok: true, firstPurchase: true });
  assert.equal((await fetch(`${BASE}/store/offer`)).status, 401);

  const start = nexium("buyer");
  // Unsigned, wrongly signed, or signed with another key: refused, nothing credited.
  assert.equal((await webhook(success(co.reference, pouch.priceKobo), SECRET, "00".repeat(64))).status, 401);
  assert.equal((await webhook(success(co.reference, pouch.priceKobo), "sk_test_someoneelse")).status, 401);
  const unsigned = await fetch(`${BASE}/paystack/webhook`, {
    method: "POST",
    body: JSON.stringify(success(co.reference, pouch.priceKobo)),
  });
  assert.equal(unsigned.status, 401);
  assert.equal(nexium("buyer"), start);

  // The browser's "success" callback changes nothing: the status stays pending until Paystack's webhook.
  tx.status = "success";
  await sleep(8_100); // past the wait before the server asks Paystack
  const waiting = await statusOf(co.reference);
  assert.ok(waiting.ok && waiting.purchase.status === "pending" && waiting.confirming);
  assert.equal(nexium("buyer"), start);

  const buyer = await town("buyer");
  // The signed webhook credits, once, even delivered three times. First purchase: doubled.
  for (let i = 0; i < 3; i++) assert.equal((await webhook(success(co.reference, pouch.priceKobo))).status, 200);
  assert.equal(nexium("buyer"), start + 2 * pouch.nexium);
  assert.equal(mem.progress.get("buyer")!.grants.firstPurchase, true);
  assert.deepEqual(await offer(), { ok: true, firstPurchase: false });
  assert.equal(mem.ledgerEntries.get("buyer")!.filter((e) => e.kind === "purchase").length, 1);
  assert.equal(mem.payments.get(co.reference)!.status, "paid");
  await waitFor(() => buyer.notices.some((n) => /Payment received: 1,000 Nexium added to your Legend \(doubled: first purchase\)/.test(n)), 3000, "buyer notice");
  const done = await statusOf(co.reference);
  assert.ok(done.ok && done.purchase.status === "paid" && done.purchase.paidAt);
  assert.equal(done.ok && done.purchase.nexium, 1000);
  assert.equal(done.ok && done.purchase.firstPurchaseBonus, 500);
  // Someone else can't see it.
  assert.equal((await statusOf(co.reference, "kai")).ok, false);
  // Bought Nexium is locked against transfers for 7 days.
  assert.equal((await status(buyer)).locked, 2 * pouch.nexium);

  // Receipts in the Bag's history.
  const h = (await buyer.room.request(NEXIUM_MESSAGES.history)) as NexiumHistory;
  assert.deepEqual(
    h.purchases.map((p) => `${p.bundleName}:${p.status}:${p.nexium}`),
    ["Pouch:paid:1000"],
  );
  await buyer.room.leave();
});

test("Store: wrong amount or currency, failed, abandoned (closed popup), late webhooks, unknown references", async () => {
  const chest = NEXIUM_BUNDLES.find((b) => b.id === "nx-2500")!;
  const vault = NEXIUM_BUNDLES.find((b) => b.id === "nx-10000")!;
  const start = nexium("buyer");

  // Paid the wrong amount, or in dollars: not credited, held for the owner to check.
  const a = (await checkout("nx-2500")) as { reference: string };
  assert.equal((await webhook(success(a.reference, chest.priceKobo - 100))).status, 200);
  assert.equal(mem.payments.get(a.reference)!.status, "review");
  const b = (await checkout("nx-10000")) as { reference: string };
  assert.equal((await webhook(success(b.reference, vault.priceKobo, "USD"))).status, 200);
  assert.equal(mem.payments.get(b.reference)!.status, "review");
  // Someone else's account in the metadata: not credited either.
  const c = (await checkout("nx-1000")) as { reference: string };
  assert.equal((await webhook(success(c.reference, NEXIUM_BUNDLES[1]!.priceKobo, "NGN", "kai"))).status, 200);
  assert.equal(mem.payments.get(c.reference)!.status, "review");
  assert.equal(nexium("buyer"), start);

  // A declined card: Paystack reports failed; nothing credited.
  const d = (await checkout("nx-500")) as { reference: string };
  paystack.get(d.reference)!.status = "failed";
  mem.payments.get(d.reference)!.createdAt -= 10_000;
  const failed = await statusOf(d.reference);
  assert.ok(failed.ok && failed.purchase.status === "failed");
  // The popup closed without paying: abandoned.
  mem.payments.get(d.reference)!.status = "pending";
  paystack.get(d.reference)!.status = "abandoned";
  const closed = await statusOf(d.reference);
  assert.ok(closed.ok && closed.purchase.status === "abandoned");
  assert.equal(nexium("buyer"), start);
  // …then they came back and paid after all: the late webhook still credits (not doubled: not their first purchase).
  assert.equal((await webhook(success(d.reference, NEXIUM_BUNDLES[0]!.priceKobo))).status, 200);
  assert.equal(mem.payments.get(d.reference)!.status, "paid");
  assert.equal(nexium("buyer"), start + NEXIUM_BUNDLES[0]!.nexium);
  // A failure event after success never undoes it.
  await webhook({ event: "charge.failed", data: { reference: d.reference, status: "failed" } });
  assert.equal(mem.payments.get(d.reference)!.status, "paid");

  // A reference we never made: acknowledged, ignored.
  assert.equal((await webhook(success("EN-not-ours-123456", 50000))).status, 200);
  // Other events: acknowledged.
  assert.equal((await webhook({ event: "transfer.success", data: {} })).status, 200);

  // Paystack down when starting: the payment is marked failed, nothing charged.
  paystackDown = true;
  const down = await checkout("nx-2500");
  paystackDown = false;
  assert.equal(down.ok, false);
  assert.ok([...mem.payments.values()].some((p) => p.status === "failed" && p.note === "Couldn't start the payment"));

  // Too many checkouts in a row.
  let limited = false;
  for (let i = 0; i < 12 && !limited; i++) {
    const r = await post("/store/checkout", { bundleId: "nx-500" }, "test:kai");
    limited = r.status === 429;
    // Closed each time, so the next one is a new checkout rather than the same one reopened.
    for (const p of mem.payments.values()) if (p.uid === "kai" && p.status === "pending") p.status = "abandoned";
  }
  assert.ok(limited, "rate limited");
});

test("Store: the first purchase is doubled exactly once; purchases of earlier bundles keep their amounts", async () => {
  const offer = async (uid: string) =>
    (await (await fetch(`${BASE}/store/offer`, { headers: { authorization: `Bearer test:${uid}` } })).json()) as StoreOfferResponse;
  const record = (reference: string, uid: string, bundleId: string, nexium: number, amountKobo: number, status: "paid" | "pending") => {
    const now = Date.now();
    mem.payments.set(reference, {
      reference,
      uid,
      legendName: PLAYERS[uid]!.name,
      bundleId,
      bundleName: `${bundleId} (earlier bundle)`,
      nexium,
      amountKobo,
      currency: "NGN",
      status,
      createdAt: now - 60_000,
      paidAt: status === "paid" ? now - 50_000 : null,
      updatedAt: now - 50_000,
    });
  };

  // A Legend who bought before the first-purchase bonus existed (no flag in their progress): no bonus now.
  record("EN-veteran-old-paid", "veteran", "pouch", 500, 500_00, "paid");
  assert.deepEqual(await offer("veteran"), { ok: true, firstPurchase: false });
  // A payment for a bundle that's no longer sold (the old Vault: ₦5,000 for 6,500) still credits what was bought.
  record("EN-veteran-old-vault", "veteran", "vault", 6_500, 5_000_00, "pending");
  const before = nexium("veteran");
  assert.equal((await webhook(success("EN-veteran-old-vault", 5_000_00, "NGN", "veteran"))).status, 200);
  assert.equal(nexium("veteran"), before + 6_500);
  assert.equal(mem.payments.get("EN-veteran-old-vault")!.firstPurchaseBonus, undefined);
  // The old paid purchase is untouched.
  assert.deepEqual(
    [mem.payments.get("EN-veteran-old-paid")!.status, mem.payments.get("EN-veteran-old-paid")!.nexium],
    ["paid", 500],
  );

  // Two purchases confirmed at the same moment: only one is doubled.
  const satchel = NEXIUM_BUNDLES.find((b) => b.id === "nx-1000")!;
  const pouch = NEXIUM_BUNDLES.find((b) => b.id === "nx-500")!;
  const a = (await checkout("nx-500", "twin")) as { reference: string };
  const b = (await checkout("nx-1000", "twin")) as { reference: string };
  const start = nexium("twin");
  await Promise.all([
    webhook(success(a.reference, pouch.priceKobo, "NGN", "twin")),
    webhook(success(b.reference, satchel.priceKobo, "NGN", "twin")),
  ]);
  const credited = [mem.payments.get(a.reference)!, mem.payments.get(b.reference)!];
  assert.deepEqual(
    credited.map((p) => p.status),
    ["paid", "paid"],
  );
  assert.equal(credited.filter((p) => p.firstPurchaseBonus).length, 1, "one doubled");
  const bonus = credited.find((p) => p.firstPurchaseBonus)!.firstPurchaseBonus!;
  assert.equal(nexium("twin"), start + pouch.nexium + satchel.nexium + bonus);
  assert.equal(
    mem.ledgerEntries.get("twin")!.filter((e) => e.kind === "purchase").reduce((n, e) => n + (e.nexium ?? 0), 0),
    pouch.nexium + satchel.nexium + bonus,
  );
  assert.deepEqual(await offer("twin"), { ok: true, firstPurchase: false });
});
