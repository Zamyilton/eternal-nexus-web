// Proves firestore.rules keeps Nexium, skills, inventory and all progress
// server-only. Run with `npm test` (starts the Firestore emulator; needs Java).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch, deleteDoc } from "firebase/firestore";

let env;
const appearance = { v: 2, hd: 0, fc: 0, hs: 0, hc: 1, sk: 2, bd: 1, of: 0, oc: 0 };

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-eternal-nexus",
    firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8"), host: "127.0.0.1", port: 8085 },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  // What the game server would have written.
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const uid of ["ava", "bram"]) {
      await setDoc(doc(db, `accounts/${uid}`), { dateOfBirth: "1990-01-01", method: "signup" });
    }
    await setDoc(doc(db, "progress/ava"), {
      level: 1,
      nexium: 500,
      skills: [],
      inventory: {},
      equipped: {},
      grants: { initialSpawn: true },
    });
    await setDoc(doc(db, "progress/ava/ledger/initial-spawn"), { kind: "grant", nexium: 500 });
    await setDoc(doc(db, "legends/ava"), { uid: "ava", name: "Ava", classId: "swordsman", race: "human", appearance });
    await setDoc(doc(db, "names/ava"), { uid: "ava" });
  });
});

/** A signed-in Legend who has confirmed they're 18 or over (the `adult` claim). */
const as = (uid) => env.authenticatedContext(uid, { adult: true }).firestore();
/** Signed in, but hasn't confirmed their age yet. */
const unconfirmed = (uid) => env.authenticatedContext(uid).firestore();

test("a Legend can read their own progress, not someone else's", async () => {
  await assertSucceeds(getDoc(doc(as("ava"), "progress/ava")));
  await assertFails(getDoc(doc(as("bram"), "progress/ava")));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "progress/ava")));
});

test("clients can never write Nexium, skills, inventory or any progress", async () => {
  const db = as("ava");
  await assertFails(updateDoc(doc(db, "progress/ava"), { nexium: 999999 }));
  await assertFails(updateDoc(doc(db, "progress/ava"), { skills: ["rising-slash"] }));
  await assertFails(updateDoc(doc(db, "progress/ava"), { inventory: { "health-potion": 20 } }));
  await assertFails(updateDoc(doc(db, "progress/ava"), { equipped: { head: "leather-cap" } }));
  await assertFails(updateDoc(doc(db, "progress/ava"), { "grants.initialSpawn": false }));
  await assertFails(setDoc(doc(db, "progress/ava"), { nexium: 1 }));
  await assertFails(deleteDoc(doc(db, "progress/ava")));
  await assertFails(setDoc(doc(as("bram"), "progress/bram"), { level: 1, nexium: 500 }));
});

test("the purchase ledger is closed to clients", async () => {
  const db = as("ava");
  await assertFails(getDoc(doc(db, "progress/ava/ledger/initial-spawn")));
  await assertFails(setDoc(doc(db, "progress/ava/ledger/fake"), { kind: "grant", nexium: 100000 }));
});

test("stale adult tokens cannot access data or recreate a Legend during/after account closure", async () => {
  const stale = as("ava");
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "accounts/ava"), { closed: true }));
  await assertFails(getDoc(doc(stale, "progress/ava")));
  await assertFails(getDoc(doc(stale, "legends/ava")));
  await assertFails(updateDoc(doc(stale, "legends/ava"), { appearance, updatedAt: serverTimestamp() }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await deleteDoc(doc(db, "accounts/ava"));
    await deleteDoc(doc(db, "legends/ava"));
    await deleteDoc(doc(db, "names/ava"));
  });
  await assertFails(getDoc(doc(stale, "progress/ava")));
  const batch = writeBatch(stale);
  batch.set(doc(stale, "names/ava"), { uid: "ava" });
  batch.set(doc(stale, "legends/ava"), {
    uid: "ava", name: "Ava", classId: "swordsman", race: "human", appearance,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  await assertFails(batch.commit());
});

test("chat reports are closed to clients", async () => {
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "reports/r1"), { text: "rude", senderUid: "bram" }));
  const db = as("ava");
  await assertFails(getDoc(doc(db, "reports/r1")));
  await assertFails(setDoc(doc(db, "reports/fake"), { text: "made up", senderUid: "bram" }));
  await assertFails(deleteDoc(doc(db, "reports/r1")));
});

test("Nexium, skills or inventory can't be smuggled into the Legend record", async () => {
  const db = as("ava");
  await assertFails(updateDoc(doc(db, "legends/ava"), { nexium: 999999, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, "legends/ava"), { skills: ["mana-bolt"], updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, "legends/ava"), { inventory: { "health-potion": 5 }, updatedAt: serverTimestamp() }));
  // Changing the look is still allowed.
  await assertSucceeds(updateDoc(doc(db, "legends/ava"), { appearance: { ...appearance, hc: 3 }, updatedAt: serverTimestamp() }));
  // Cosmetics only: the owner may opt out of armor visuals without changing equipment.
  await assertSucceeds(updateDoc(doc(db, "legends/ava"), { appearance: { ...appearance, hc: 3, showArmor: false }, updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(db, "legends/ava"), { appearance: { ...appearance, showArmor: true }, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, "legends/ava"), { appearance: { ...appearance, showArmor: "no" }, updatedAt: serverTimestamp() }));
  // Voice (voices.ts): gender, voice and catchphrase, all three or none, in range.
  await assertSucceeds(updateDoc(doc(db, "legends/ava"), { appearance: { ...appearance, gd: 1, vc: 3, cp: 7 }, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, "legends/ava"), { appearance: { ...appearance, gd: 1, vc: 2 }, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, "legends/ava"), { appearance: { ...appearance, gd: 2, vc: 0, cp: 0 }, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, "legends/ava"), { appearance: { ...appearance, gd: 0, vc: 4, cp: 0 }, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, "legends/ava"), { appearance: { ...appearance, gd: 0, vc: 0, cp: 8 }, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, "legends/ava"), { appearance: { ...appearance, showArmor: false }, equipped: {}, updatedAt: serverTimestamp() }));

  // A brand-new Legend can't be created with Nexium either.
  const bram = as("bram");
  const make = (extra) => {
    const batch = writeBatch(bram);
    batch.set(doc(bram, "names/bram"), { uid: "bram" });
    batch.set(doc(bram, "legends/bram"), {
      uid: "bram",
      name: "Bram",
      classId: "mage",
      race: "human",
      appearance,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      ...extra,
    });
    return batch.commit();
  };
  await assertFails(make({ nexium: 5000 }));
  await assertSucceeds(make({}));
});

test("Save Look stores an entire changed outfit and armor preference without changing private progress", async () => {
  const db = as("ava");
  const changedOutfit = { ...appearance, hs: 7, hc: 5, sk: 6, of: 14, oc: 15, showArmor: false };

  // Mirrors apps/web/src/lib/legends.ts updateAppearance() exactly.
  await assertSucceeds(updateDoc(doc(db, "legends/ava"), {
    appearance: changedOutfit,
    updatedAt: serverTimestamp(),
  }));
  const saved = await getDoc(doc(db, "legends/ava"));
  assert.deepEqual(saved.data().appearance, changedOutfit);
  const progress = await getDoc(doc(db, "progress/ava"));
  assert.equal(progress.data().nexium, 500);

  // Other users and malformed recipes remain denied.
  await assertFails(updateDoc(doc(as("bram"), "legends/ava"), {
    appearance: { ...changedOutfit, of: 0 },
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(db, "legends/ava"), {
    appearance: { ...changedOutfit, of: 15 },
    updatedAt: serverTimestamp(),
  }));
});

test("the rules file mentions every server-only field", () => {
  const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
  for (const word of ["Nexium", "skills", "inventory"]) assert.ok(rules.includes(word), word);
});

test("18+: nothing is readable or writable until the account confirms its age", async () => {
  const db = unconfirmed("ava");
  await assertFails(getDoc(doc(db, "progress/ava")));
  await assertFails(getDoc(doc(db, "legends/ava")));
  await assertFails(getDoc(doc(db, "names/ava")));
  await assertFails(updateDoc(doc(db, "legends/ava"), { appearance: { ...appearance, hc: 3 }, updatedAt: serverTimestamp() }));

  const cal = unconfirmed("cal");
  const batch = writeBatch(cal);
  batch.set(doc(cal, "names/cal"), { uid: "cal" });
  batch.set(doc(cal, "legends/cal"), {
    uid: "cal",
    name: "Cal",
    classId: "mage",
    race: "human",
    appearance,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await assertFails(batch.commit());
  // A claim can't be faked as a string.
  await assertFails(getDoc(doc(env.authenticatedContext("ava", { adult: "true" }).firestore(), "legends/ava")));
});

test("dates of birth and age blocks are closed to clients, even their owner", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "accounts/ava"), { dateOfBirth: "1990-01-01", method: "signup" });
    await setDoc(doc(ctx.firestore(), "ageBlocks/abc"), { until: new Date() });
  });
  const db = as("ava");
  await assertFails(getDoc(doc(db, "accounts/ava")));
  await assertFails(setDoc(doc(db, "accounts/ava"), { dateOfBirth: "1980-01-01" }));
  await assertFails(setDoc(doc(as("bram"), "accounts/bram"), { dateOfBirth: "1980-01-01", method: "signup" }));
  await assertFails(getDoc(doc(db, "ageBlocks/abc")));
  await assertFails(deleteDoc(doc(db, "ageBlocks/abc")));
});

test("purchase receipts: a Legend reads their own, nobody writes them; payments and transfers stay server-only", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "receipts/ava/items/EN-test-1"), { reference: "EN-test-1", status: "paid", nexium: 500, amountKobo: 50000 });
    await setDoc(doc(db, "payments/EN-test-1"), { uid: "ava", status: "paid" });
    await setDoc(doc(db, "transfers/tr-1"), { from: "ava", to: "bram", amount: 100 });
    await setDoc(doc(db, "progress/ava/transfers/tr-1"), { from: "ava", to: "bram", amount: 100 });
  });
  const ava = as("ava");
  await assertSucceeds(getDoc(doc(ava, "receipts/ava/items/EN-test-1")));
  await assertFails(getDoc(doc(as("bram"), "receipts/ava/items/EN-test-1")));
  await assertFails(getDoc(doc(unconfirmed("ava"), "receipts/ava/items/EN-test-1")));
  await assertFails(setDoc(doc(ava, "receipts/ava/items/EN-fake"), { reference: "EN-fake", status: "paid", nexium: 6500 }));
  await assertFails(updateDoc(doc(ava, "receipts/ava/items/EN-test-1"), { status: "pending" }));
  await assertFails(deleteDoc(doc(ava, "receipts/ava/items/EN-test-1")));
  await assertFails(getDoc(doc(ava, "payments/EN-test-1")));
  await assertFails(setDoc(doc(ava, "payments/EN-fake"), { uid: "ava", status: "paid" }));
  await assertFails(getDoc(doc(ava, "transfers/tr-1")));
  await assertFails(setDoc(doc(ava, "transfers/tr-2"), { from: "bram", to: "ava", amount: 9999 }));
  await assertFails(getDoc(doc(ava, "progress/ava/transfers/tr-1")));
  await assertFails(setDoc(doc(ava, "progress/ava/transfers/tr-3"), { from: "bram", to: "ava", amount: 9999 }));
  // Friends and the owner-tool log are server-only too.
  await assertFails(getDoc(doc(ava, "adminLog/x")));
  await assertFails(setDoc(doc(ava, "friends/ava"), { friends: [{ uid: "bram", name: "Bram" }] }));
});
