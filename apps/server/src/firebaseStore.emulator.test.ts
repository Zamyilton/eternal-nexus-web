// Runs the real Firestore store against the Firestore emulator (skipped otherwise):
//   cd tools/rules-test && npm run test:store
import assert from "node:assert/strict";
import { test } from "node:test";
import { STARTING_NEXIUM } from "@eternal-nexus/shared";
import { buyItem, grantStartingNexium } from "./economy/rules";
import { adminDb } from "./firebaseAdmin";
import { firebaseServices } from "./firebaseStore";

const skip = !process.env.FIRESTORE_EMULATOR_HOST && "needs the Firestore emulator (FIRESTORE_EMULATOR_HOST)";

test("grant once, buy idempotently, refuse without writing", { skip }, async () => {
  const { store } = firebaseServices();
  const uid = `emu-${Date.now()}`;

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
