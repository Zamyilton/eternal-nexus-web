import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client } from "@colyseus/sdk";
import {
  claimLogin,
  DEFAULT_APPEARANCE,
  defaultProgress,
  HUB_MESSAGES,
  LOGIN_MESSAGES,
  LOGIN_TRACK,
  loginStatus,
  normalizeProgress,
  type LoginClaimResponse,
  type LoginStatusResponse,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import { loginRule } from "./dailyLogin";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";

const DAY = 86_400_000;
// Noon WAT on 1 December 2026.
const t0 = Date.parse("2026-12-01T11:00:00Z");
const fresh = (): ProgressDoc => ({ ...defaultProgress(), nexium: 0 });

function claim(p: ProgressDoc, at: number) {
  const out = claimLogin(p, at);
  assert.ok(out.ok, !out.ok ? out.error : "");
  return out;
}

test("daily sign-in: one claim a WAT day, a week that repeats, and nothing lost for missing a day", () => {
  let p = fresh();
  const first = claim(p, t0);
  assert.equal(first.status.trackDay, 1);
  assert.equal(first.nexium, LOGIN_TRACK[0]!.nexium);
  p = first.progress;
  assert.equal(claimLogin(p, t0 + 3_600_000).ok, false, "not twice the same day");

  // Seven days in a row, then the week starts again.
  for (let d = 1; d < 7; d++) p = claim(p, t0 + d * DAY).progress;
  assert.equal(p.login!.streak, 7);
  assert.equal(p.inventory["starmetal-ingot"], 4, "days 6 and 7 pay two ingots each");
  const eighth = claim(p, t0 + 7 * DAY);
  assert.equal(eighth.status.trackDay, 1);
  assert.equal(eighth.status.streak, 8);

  // Missing a day restarts the week at day 1, but keeps everything earned.
  const gap = claim(eighth.progress, t0 + 9 * DAY);
  assert.equal(gap.status.streak, 1);
  assert.equal(gap.status.total, 9);
  assert.ok(gap.progress.nexium > eighth.progress.nexium);
  assert.equal(gap.status.comeback, false);
});

test("daily sign-in: a welcome-back gift after a week away, and deeper Legends get more", () => {
  const p = claim(fresh(), t0).progress;
  const back = loginStatus(p, t0 + 8 * DAY);
  assert.ok(back.comeback && back.comebackNexium > 0);
  const paid = claim(p, t0 + 8 * DAY);
  assert.equal(paid.nexium, back.week[0]!.nexium + back.comebackNexium);

  const deep = loginStatus({ ...fresh(), checkpointFloor: 60 }, t0);
  const shallow = loginStatus(fresh(), t0);
  assert.ok(deep.week[0]!.nexium > shallow.week[0]!.nexium * 4);
  assert.ok(deep.week[1]!.items["superior-health-potion"], "better potions deep down");
});

test("daily sign-in: the store rule writes a ledger entry, and the state survives a save", () => {
  const out = loginRule(t0)(fresh());
  assert.ok(out.ok && out.changed && out.entry?.kind === "login" && out.entry.nexium === LOGIN_TRACK[0]!.nexium);
  const saved = normalizeProgress(JSON.parse(JSON.stringify(out.ok ? out.progress : {})));
  assert.deepEqual(saved.login, { last: "2026-12-01", streak: 1, total: 1 });
  const again = loginRule(t0 + 1000)(saved);
  assert.equal(again.ok, false);
});

/* ---------- Through the real room ---------- */

const PORT = 25851;
const mem = memoryServices();
setServices(mem);
const server = makeServer();
mem.legends.set("dee", { name: "Deedra", classId: "merchant", appearance: DEFAULT_APPEARANCE });
mem.progress.set("dee", { ...defaultProgress(), nexium: 100, grants: { initialSpawn: true } });
before(() => server.listen(PORT));
after(() => server.gracefullyShutdown(false));

test("daily sign-in over the wire: status, one claim, a replayed request pays nothing more", async () => {
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = "test:dee";
  const room = await c.joinOrCreate("aetheria");
  room.onMessage("*", () => {});
  await room.request(HUB_MESSAGES.hello);
  const st = (await room.request(LOGIN_MESSAGES.get)) as LoginStatusResponse;
  assert.ok(st.ok && st.status.canClaim && st.status.trackDay === 1);
  const before = mem.progress.get("dee")!.nexium;
  const requestId = "login-req-0001";
  const got = (await room.request(LOGIN_MESSAGES.claim, { requestId })) as LoginClaimResponse;
  assert.ok(got.ok, !got.ok ? got.error : "");
  assert.equal(got.ok && got.nexium, LOGIN_TRACK[0]!.nexium);
  assert.equal(mem.progress.get("dee")!.nexium, before + LOGIN_TRACK[0]!.nexium);
  // The same request again (a retry): no second payment.
  await room.request(LOGIN_MESSAGES.claim, { requestId });
  assert.equal(mem.progress.get("dee")!.nexium, before + LOGIN_TRACK[0]!.nexium);
  // A new request the same day: refused.
  const again = (await room.request(LOGIN_MESSAGES.claim, { requestId: "login-req-0002" })) as LoginClaimResponse;
  assert.equal(again.ok, false);
  assert.equal((await room.request(LOGIN_MESSAGES.claim, { requestId: "bad id!" }) as LoginClaimResponse).ok, false);
  await room.leave();
});
