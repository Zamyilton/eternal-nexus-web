// 18+ age check: POST /account/age and the rooms' refusal of unconfirmed
// accounts, with the in-memory store standing in for Firestore and Auth.
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client } from "@colyseus/sdk";
import { DEFAULT_APPEARANCE, defaultProgress, formatDateOfBirth, todayInLagos, type AgeDeclarationResponse } from "@eternal-nexus/shared";
import { emailHash } from "./account/age";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";
import { sky } from "./world/sky";

const PORT = 25676;
const mem = memoryServices();
setServices(mem);
// Daytime: the night bonus would make these checks depend on the hour they run (sky.test.ts covers night).
sky().forceNight = false;
const server = makeServer();
const url = `http://localhost:${PORT}`;

before(async () => {
  await server.listen(PORT);
});
after(async () => {
  await server.gracefullyShutdown(false);
});

/** A date of birth that makes someone exactly `years` old today (Lagos time), shifted by `days`. */
function dobFor(years: number, days = 0) {
  const t = todayInLagos();
  const d = new Date(Date.UTC(t.year - years, t.month - 1, t.day + days));
  return formatDateOfBirth(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

async function declare(uid: string, dateOfBirth: string, method = "signup", origin?: string) {
  const res = await fetch(`${url}/account/age`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer test:${uid}`, ...(origin ? { Origin: origin } : {}) },
    body: JSON.stringify({ dateOfBirth, method }),
  });
  return { code: res.status, body: (await res.json()) as AgeDeclarationResponse, headers: res.headers };
}

function newAccount(uid: string, withLegend = true) {
  mem.unconfirmed.add(uid);
  if (withLegend) {
    mem.legends.set(uid, { name: uid[0]!.toUpperCase() + uid.slice(1), classId: "mage", appearance: DEFAULT_APPEARANCE });
    mem.progress.set(uid, { ...defaultProgress(), nexium: 250 });
  }
}

test("an 18-year-old is confirmed: date and time stored server-side, adult from then on", async () => {
  newAccount("ada", false);
  const r = await declare("ada", dobFor(18));
  assert.equal(r.code, 200);
  assert.deepEqual(r.body, { status: "adult" });
  const saved = mem.declarations.get("ada")!;
  assert.equal(saved.dateOfBirth, dobFor(18));
  assert.equal(saved.method, "signup");
  assert.ok(Math.abs(saved.declaredAt - Date.now()) < 5000);
  assert.equal(mem.unconfirmed.has("ada"), false);

  // Asking again can't change the stored date of birth.
  const again = await declare("ada", dobFor(12));
  assert.deepEqual(again.body, { status: "adult" });
  assert.equal(mem.declarations.get("ada")!.dateOfBirth, dobFor(18));
});

test("one day short of 18 is under 18: the account is closed and its data deleted", async () => {
  newAccount("kid");
  mem.reports.push({
    messageId: "m1",
    text: "hi",
    original: "hi",
    senderUid: "kid",
    senderName: "Kid",
    reporterUid: "zed",
    reporterName: "Zed",
    reason: "",
    sentAt: Date.now(),
    roomId: "r",
    channel: "room",
  });
  const r = await declare("kid", dobFor(18, 1), "existing-account");
  assert.deepEqual(r.body, { status: "under-age" });
  assert.equal(mem.legends.has("kid"), false);
  assert.equal(mem.progress.has("kid"), false);
  assert.equal(mem.declarations.has("kid"), false, "an under-18 date of birth is not kept");
  assert.equal(mem.reports.length, 0);
  assert.ok(mem.closed.has("kid"), "the sign-in account is deleted");
  // Only a hash of the email is kept, to stop an immediate re-signup.
  assert.deepEqual([...mem.ageBlocks.keys()], [emailHash("kid@test.example")]);
  assert.ok(!JSON.stringify([...mem.ageBlocks]).includes("kid@"));
  // Its token no longer works.
  const after = await declare("kid", dobFor(30));
  assert.equal(after.code, 401);
});

test("the same email can't sign straight back up with an older date of birth", async () => {
  // A new account for the same email address (same uid prefix → same test email).
  mem.closed.delete("kid");
  newAccount("kid");
  const r = await declare("kid", dobFor(25), "first-sign-in");
  assert.deepEqual(r.body, { status: "blocked" });
  assert.equal(mem.declarations.has("kid"), false);
  assert.ok(mem.closed.has("kid"));

  // The block expires.
  mem.ageBlocks.set(emailHash("kid@test.example"), Date.now() - 1000);
  mem.closed.delete("kid");
  newAccount("kid", false);
  assert.deepEqual((await declare("kid", dobFor(25))).body, { status: "adult" });
  assert.equal(mem.ageBlocks.size, 0, "expired blocks are removed");
});

test("bad dates are refused without closing anything", async () => {
  newAccount("bea");
  for (const bad of ["2000-02-30", "1899-01-01", "not-a-date", "", dobFor(-1)]) {
    const r = await declare("bea", bad);
    assert.equal(r.code, 400, bad);
  }
  assert.ok(mem.legends.has("bea"));
  // Rate limit: five tries per ten minutes.
  assert.equal((await declare("bea", dobFor(30))).code, 429);
});

test("rooms refuse accounts that haven't confirmed their age", async () => {
  newAccount("cal");
  const client = new Client(url);
  client.auth.token = "test:cal";
  await assert.rejects(client.joinOrCreate("aetheria"), /Confirm your age/);
  await assert.rejects(client.create("terra", { start: 1 }), /Confirm your age/);
  await declare("cal", dobFor(40), "existing-account");
  const room = await client.joinOrCreate("aetheria");
  await room.leave();
});

test("a closed account's game progress is never written back", async () => {
  const out = await mem.store.mutate("gone", "x-123456789", (p) => ({ ok: true, progress: { ...p, nexium: 5 }, changed: true }));
  assert.equal(out.ok, false);
  assert.equal(mem.progress.has("gone"), false);
});

test("the age route answers CORS preflights for allowed origins", async () => {
  const res = await fetch(`${url}/account/age`, { method: "OPTIONS", headers: { Origin: "https://example.com" } });
  assert.equal(res.status, 204);
  // ALLOWED_ORIGINS is empty in tests, so any origin is allowed.
  assert.equal(res.headers.get("access-control-allow-origin"), "https://example.com");
  assert.match(res.headers.get("access-control-allow-headers") ?? "", /Authorization/);
});
