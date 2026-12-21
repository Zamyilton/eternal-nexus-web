// The owner's insights: crash reports from players' devices (cleaned, merged,
// rate-limited, nobody named) and the daily counters.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { CLIENT_ERROR_PATH, errorFingerprintSource, insightDay, recentInsightDays, sanitizeErrorReport } from "@eternal-nexus/shared";
import { count, countFall, countPlayer, errorId, flushInsights, readInsights, recordClientError, resetInsightsForTests } from "./insights";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";

const PORT = 25741;
const mem = memoryServices();
setServices(mem);
const server = makeServer();

before(async () => {
  resetInsightsForTests();
  await server.listen(PORT);
});
after(() => server.gracefullyShutdown(false));

test("Reports are cleaned: known fields only, trimmed, no query strings, emails or long ids", () => {
  const r = sanitizeErrorReport({
    message: "Can't read x of player zamy@example.com at /play/terra?run=abc123",
    stack: "TypeError\n    at draw (https://www.eternalnexus.app/_next/chunk.js?v=9:12:40)\n" + "x".repeat(5000),
    page: "/play/terra?run=secret#top",
    kind: "weird",
    agent: "Chrome 131 · Android",
    uid: "should-not-survive",
    token: "eyJhbGciOiJSUzI1NiIsImtpZCI6IjEifQ.payload.sig",
  });
  assert.ok(r);
  assert.equal(r.page, "/play/terra");
  assert.equal(r.kind, "error");
  assert.ok(!r.message.includes("@"), "emails are taken out");
  assert.ok(!r.message.includes("?run"), "query strings are taken out");
  assert.ok((r.stack ?? "").length <= 1500);
  assert.ok(!("uid" in r) && !("token" in r));
  assert.equal(sanitizeErrorReport({ message: "" }), null);
  assert.equal(sanitizeErrorReport("nope"), null);
});

test("The same crash on another device, build or number is one entry", () => {
  const a = sanitizeErrorReport({ message: "Floor 12 has no exit", stack: "Error\n    at build (https://a.example/x.js:10:20)", page: "/play/terra", kind: "error" })!;
  const b = sanitizeErrorReport({ message: "Floor 31 has no exit", stack: "Error\n    at build (https://b.example/y.js:99:1)", page: "/play/terra", kind: "error" })!;
  const c = sanitizeErrorReport({ message: "Floor 31 has no exit", stack: "Error\n    at draw (https://b.example/y.js:99:1)", page: "/play/terra", kind: "error" })!;
  assert.equal(errorFingerprintSource(a), errorFingerprintSource(b));
  assert.equal(errorId(a), errorId(b));
  assert.notEqual(errorId(a), errorId(c));
});

test("Crashes are merged and counted; each device is rate-limited", async () => {
  const base = Date.parse("2026-12-20T10:00:00Z");
  for (let i = 0; i < 3; i++) await recordClientError({ message: "Boom", page: "/play/aetheria", kind: "error" }, "1.1.1.1", base + i);
  const list = await mem.ops!.listErrors(10);
  const boom = list.find((e) => e.message === "Boom")!;
  assert.equal(boom.count, 3);
  assert.equal(boom.firstAt, base);
  assert.equal(boom.lastAt, base + 2);
  // Six a minute from one device, then dropped.
  let kept = 0;
  for (let i = 0; i < 10; i++) if (await recordClientError({ message: `Spam ${i}`, page: "/", kind: "error" }, "2.2.2.2", base)) kept++;
  assert.equal(kept, 6);
});

test("Counters add up by day; players count once a day; falls remember the floor", async () => {
  const at = Date.parse("2026-12-19T12:00:00Z");
  count("newLegends", 1, at);
  count("runs", 2, at);
  countPlayer("a", at);
  countPlayer("a", at + 1000);
  countPlayer("b", at);
  countFall(7, at);
  countFall(7, at);
  countFall(10, at);
  await flushInsights();
  const [day] = await mem.ops!.readDays([insightDay(at)]);
  assert.equal(day!.counts.newLegends, 1);
  assert.equal(day!.counts.runs, 2);
  assert.equal(day!.counts.players, 2);
  assert.equal(day!.counts.falls, 3);
  assert.deepEqual(day!.fellAt, { "7": 2, "10": 1 });
});

test("Days are West Africa Time, newest first", () => {
  assert.equal(insightDay(Date.parse("2026-12-19T23:30:00Z")), "2026-12-20", "half past midnight in Lagos");
  const days = recentInsightDays(3, Date.parse("2026-12-20T12:00:00Z"));
  assert.deepEqual(days, ["2026-12-20", "2026-12-19", "2026-12-18"]);
});

test("The route takes a beacon's text body and always answers the same", async () => {
  const url = `http://localhost:${PORT}${CLIENT_ERROR_PATH}`;
  const ok = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain", "X-Forwarded-For": "9.9.9.9" },
    body: JSON.stringify({ message: "Beacon crash", page: "/play/wilds", kind: "rejection", agent: "Safari 18 · iOS" }),
  });
  assert.equal(ok.status, 204);
  const junk = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain", "X-Forwarded-For": "9.9.9.8" }, body: "not json" });
  assert.equal(junk.status, 204, "nothing to learn from probing it");
  const big = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain" }, body: "x".repeat(10_000) });
  assert.ok(big.status === 413 || big.status === 400, "oversized bodies are refused");
  const { errors } = await readInsights();
  const beacon = errors.find((e) => e.message === "Beacon crash");
  assert.ok(beacon, "kept");
  assert.equal(beacon.kind, "rejection");
  assert.equal(beacon.agent, "Safari 18 · iOS");
});
