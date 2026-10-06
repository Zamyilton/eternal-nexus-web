// Runs the real Firestore store against the Firestore emulator (skipped otherwise):
//   cd tools/rules-test && npm run test:store   (Firestore and Auth emulators)
import assert from "node:assert/strict";
import { test } from "node:test";
import { ADULT_CLAIM, STARTING_NEXIUM } from "@eternal-nexus/shared";
import { buyItem, grantStartingNexium } from "./economy/rules";
import { reverseRule, transferRule } from "./economy/transfers";
import { creditRule } from "./store/routes";
import { purgeExpiredAgeBlocks } from "./firebaseAccounts";
import { adminAuth, adminDb } from "./firebaseAdmin";
import { firebaseServices } from "./firebaseStore";

const skip = !process.env.FIRESTORE_EMULATOR_HOST && "needs the Firestore emulator (FIRESTORE_EMULATOR_HOST)";

test("grant once, buy idempotently, refuse without writing", { skip }, async () => {
  const { store } = firebaseServices();
  const uid = `emu-${Date.now()}`;
  // Progress is only written for an account that still has its Legend.
  assert.equal((await store.mutate(uid, null, grantStartingNexium)).ok, false);
  await adminDb().doc(`legends/${uid}`).set({ uid, name: "Emu", classId: "mage" });

  const first = await store.mutate(uid, "initial-spawn", grantStartingNexium);
  assert.ok(first.ok);
  assert.equal(first.progress.nexium, STARTING_NEXIUM);
  const again = await store.mutate(uid, "initial-spawn", grantStartingNexium);
  assert.equal(again.progress.nexium, STARTING_NEXIUM);

  const buy = () => store.mutate(uid, "item-req-12345678", (p) => buyItem(p, "health-potion", 2));
  const [a, b] = await Promise.all([buy(), buy()]);
  assert.ok(a.ok && b.ok);
  const saved = (await adminDb().doc(`progress/${uid}`).get()).data()!;
  assert.equal(saved.nexium, STARTING_NEXIUM - 50, "charged once despite two concurrent identical requests");
  assert.equal(saved.inventory["health-potion"], 2);

  const ledger = await adminDb().collection(`progress/${uid}/ledger`).get();
  assert.deepEqual(ledger.docs.map((d) => d.id).sort(), ["initial-spawn", "item-req-12345678"]);
  assert.equal(ledger.docs.find((d) => d.id === "item-req-12345678")!.data().balanceAfter, STARTING_NEXIUM - 50);

  const tooMany = await store.mutate(uid, "item-req-abcdefgh", (p) => buyItem(p, "health-potion", 19));
  assert.equal(tooMany.ok, false);
  assert.equal((await adminDb().doc(`progress/${uid}`).get()).data()!.inventory["health-potion"], 2);
});

test("Firestore retains replay markers for mutations without economic ledger entries", { skip }, async () => {
  const { store } = firebaseServices();
  const uid = `emu-marker-${Date.now()}`;
  await adminDb().doc(`legends/${uid}`).set({ name: "Marker", classId: "mage" });
  const change = () => store.mutate(uid, "checkpoint-without-nexium", (p) => ({
    ok: true, changed: true,
    progress: { ...p, inventory: { ...p.inventory, "health-potion": (p.inventory["health-potion"] ?? 0) + 1 } },
  }));
  const result = await Promise.all([change(), change()]);
  assert.ok(result.every((r) => r.ok));
  assert.equal(result.filter((r) => r.ok && r.duplicate).length, 1);
  assert.equal((await adminDb().doc(`progress/${uid}`).get()).data()!.inventory["health-potion"], 1);
  assert.equal((await adminDb().doc(`progress/${uid}/ledger/checkpoint-without-nexium`).get()).exists, true);
});

const skipAuth =
  (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) && "needs the Firestore and Auth emulators";

test("age: an adult's declaration is stored once with the claim; closing an account deletes everything", { skip: skipAuth }, async () => {
  const { accounts } = firebaseServices();
  const db = adminDb();
  const auth = adminAuth();

  const adult = await auth.createUser({ email: `adult-${Date.now()}@example.com` });
  await accounts.recordAdult(adult.uid, "1990-05-17", "signup");
  const saved = (await db.doc(`accounts/${adult.uid}`).get()).data()!;
  assert.equal(saved.dateOfBirth, "1990-05-17");
  assert.equal(saved.method, "signup");
  assert.ok(saved.declaredAt, "server time of the declaration");
  assert.equal((await auth.getUser(adult.uid)).customClaims?.[ADULT_CLAIM], true);
  await assert.rejects(accounts.recordAdult(adult.uid, "2015-01-01", "signup"), "a declaration is never overwritten");

  const minor = await auth.createUser({ email: `minor-${Date.now()}@example.com` });
  await db.doc(`legends/${minor.uid}`).set({ uid: minor.uid, name: "Minnow", classId: "mage" });
  await db.doc(`names/minnow`).set({ uid: minor.uid });
  await db.doc(`progress/${minor.uid}`).set({ nexium: 500 });
  await db.doc(`progress/${minor.uid}/ledger/initial-spawn`).set({ nexium: 500 });
  await db.collection("reports").add({ senderUid: minor.uid, reporterUid: "someone", text: "hi" });
  await db.collection("reports").add({ senderUid: "someone", reporterUid: minor.uid, text: "hey" });

  const summary = await accounts.closeAccount(minor.uid);
  assert.deepEqual(summary, { uid: minor.uid, legendName: "Minnow", reportsDeleted: 2, authUserDeleted: true });
  for (const path of [`legends/${minor.uid}`, "names/minnow", `progress/${minor.uid}`, `progress/${minor.uid}/ledger/initial-spawn`]) {
    assert.equal((await db.doc(path).get()).exists, false, path);
  }
  await assert.rejects(auth.getUser(minor.uid));
  // Running it again is harmless.
  assert.equal((await accounts.closeAccount(minor.uid)).authUserDeleted, false);

  // Email blocks expire.
  await accounts.blockEmail("hash-a", new Date(Date.now() + 60_000));
  await accounts.blockEmail("hash-b", new Date(Date.now() - 60_000));
  assert.equal(await accounts.isEmailBlocked("hash-a"), true);
  assert.equal(await accounts.isEmailBlocked("hash-b"), false);
  assert.equal((await db.doc("ageBlocks/hash-b").get()).exists, false);
  await accounts.blockEmail("hash-c", new Date(Date.now() - 60_000));
  assert.equal(await purgeExpiredAgeBlocks(), 1);
  assert.equal((await db.doc("ageBlocks/hash-c").get()).exists, false);
  assert.equal((await db.doc("ageBlocks/hash-a").get()).exists, true);
});

test("transfers and store payments: atomic, once only, receipts written by the server", { skip }, async () => {
  const { store } = firebaseServices();
  const db = adminDb();
  const a = `emu-a-${Date.now()}`;
  const b = `emu-b-${Date.now()}`;
  for (const [uid, name] of [
    [a, "Ana"],
    [b, "Bo"],
  ] as const) {
    await db.doc(`legends/${uid}`).set({ uid, name, classId: "mage" });
    await db.doc(`progress/${uid}`).set({ nexium: 1000, checkpointFloor: 10 });
  }
  const t = {
    id: `tr-${Date.now().toString(16)}`,
    from: a,
    fromName: "Ana",
    to: b,
    toName: "Bo",
    amount: 200,
    tax: 20,
    received: 180,
    at: Date.now(),
  };
  const move = transferRule(t, Date.now());
  // Two identical requests at once: one transfer.
  const [x, y] = await Promise.all([store.saveTransfer(t, move), store.saveTransfer(t, move)]);
  assert.ok(x.ok && y.ok);
  assert.equal((await db.doc(`progress/${a}`).get()).data()!.nexium, 800);
  assert.equal((await db.doc(`progress/${b}`).get()).data()!.nexium, 1180);
  assert.equal((await db.doc(`progress/${a}/ledger/transfer-${t.id}-out`).get()).data()!.nexium, -200);
  assert.equal((await db.doc(`progress/${b}/ledger/transfer-${t.id}-in`).get()).data()!.nexium, 180);
  assert.equal((await store.loadTransfers(b, 10))[0]!.id, t.id);

  const back = await store.reverseTransfer(t.id, "owner", reverseRule);
  assert.ok(back.ok);
  assert.equal((await db.doc(`progress/${a}`).get()).data()!.nexium, 1000, "sender made whole (tax too)");
  assert.equal((await db.doc(`progress/${b}`).get()).data()!.nexium, 1000);
  assert.equal((await store.reverseTransfer(t.id, "owner", reverseRule)).ok, false, "only once");

  const reference = `EN-emu-${Date.now().toString(36)}`;
  const now = Date.now();
  await store.createPayment({
    reference,
    uid: a,
    legendName: "Ana",
    bundleId: "pouch",
    bundleName: "Pouch of Nexium",
    nexium: 500,
    amountKobo: 50000,
    currency: "NGN",
    status: "pending",
    createdAt: now,
    paidAt: null,
    updatedAt: now,
  });
  assert.equal((await db.doc(`receipts/${a}/items/${reference}`).get()).data()!.status, "pending");
  await store.updatePayment(reference, { status: "abandoned" });
  // A late success, delivered twice at once: credited exactly once.
  const [c1, c2] = await Promise.all([store.creditPayment(reference, creditRule(now)), store.creditPayment(reference, creditRule(now))]);
  assert.ok(c1.ok && c2.ok);
  assert.equal([c1, c2].filter((c) => c.ok && c.credited).length, 1);
  const saved = (await db.doc(`progress/${a}`).get()).data()!;
  assert.equal(saved.nexium, 1500);
  assert.equal(saved.purchaseLots.length, 1);
  assert.equal((await db.doc(`progress/${a}/ledger/purchase-${reference}`).get()).data()!.nexium, 500);
  const receipt = (await db.doc(`receipts/${a}/items/${reference}`).get()).data()!;
  assert.equal(receipt.status, "paid");
  assert.equal(receipt.uid, undefined, "receipts carry no account ids");
  assert.equal((await store.updatePayment(reference, { status: "failed" }))!.status, "paid", "paid is final");
  assert.equal((await store.loadReceipts(a, 5))[0]!.reference, reference);
});
