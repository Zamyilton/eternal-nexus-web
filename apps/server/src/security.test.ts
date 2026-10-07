import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import {
  ADMIN_MESSAGES, DEFAULT_APPEARANCE, DUNGEON_MESSAGES, HUB_MESSAGES, MISSION_MESSAGES,
  aetheriaTown, defaultProgress, visitSpot, watDay,
  type HubResponse,
} from "@eternal-nexus/shared";
import { runAdmin } from "./admin/tools";
import { transferRule } from "./economy/transfers";
import { memoryServices } from "./memoryStore";
import { MAX_AIR_MS, checkMove, newMoveTracker } from "./movement";
import { makeServer } from "./server";
import { setServices, type TransferRecord } from "./services";
import { KeyedRateLimiter } from "./security/limits";
import { serial } from "./security/serial";
import { sessionValid } from "./security/sessions";
import { socialHub } from "./social/hub";
import { DungeonSim } from "./dungeon/sim";
import { missionRule } from "./missions";
import type { AetheriaRoom } from "./rooms/AetheriaRoom";

const mem = memoryServices();
setServices(mem);
const server = makeServer();
const PORT = 25694;
before(() => server.listen(PORT));
after(() => server.gracefullyShutdown(false));

test("invalid movement packets cannot reset the flight timer or cross a thin wall", () => {
  const t = newMoveTracker(1000);
  const from = { x: 0, z: 0 };
  const airborne = { x: 0, z: 0, y: 1.1, rotY: 0, air: true, gait: 0 as const };
  assert.ok(checkMove(t, from, airborne, () => true, 1000).ok);
  assert.equal(checkMove(t, from, { ...airborne, x: 100 }, () => true, 1100).ok, false);
  assert.equal(checkMove(t, from, airborne, () => true, 1000 + MAX_AIR_MS + 1).ok, false);
  assert.equal(checkMove(t, from, airborne, () => true, 1000 + MAX_AIR_MS + 2).ok, false);
  assert.ok(checkMove(t, from, { ...airborne, y: 0 }, () => true, 3000).ok, "landing resets the timer");
  assert.ok(checkMove(t, from, airborne, () => true, 3100).ok, "a new real jump remains possible");

  const wall = (x: number) => x < 0.45 || x > 0.65;
  assert.equal(checkMove(newMoveTracker(0), from, { ...airborne, x: 1, y: 0 }, wall, 0).ok, false);
  assert.ok(checkMove(newMoveTracker(0), from, { ...airborne, x: 1, y: 0 }, () => true, 0).ok);
});

test("mutation and transfer replays are atomic and conflicting intents are rejected", async () => {
  for (const uid of ["replay-a", "replay-b", "replay-c"]) {
    mem.legends.set(uid, { name: uid, classId: "mage", appearance: DEFAULT_APPEARANCE });
    mem.progress.set(uid, { ...defaultProgress(), checkpointFloor: 10, nexium: 1000 });
  }
  const mutation = () => mem.store.mutate("replay-a", "gear-only-replay", (p) => ({
    ok: true, changed: true, progress: { ...p, inventory: { ...p.inventory, "health-potion": (p.inventory["health-potion"] ?? 0) + 1 } },
  }));
  const results = await Promise.all([mutation(), mutation()]);
  assert.equal(mem.progress.get("replay-a")!.inventory["health-potion"], 1);
  assert.equal(results.filter((r) => r.ok && r.duplicate).length, 1);

  const transfer: TransferRecord = { id: "tr-security-replay", from: "replay-a", to: "replay-b", fromName: "A", toName: "B", amount: 200, tax: 20, received: 180, at: Date.now() };
  const send = () => mem.store.saveTransfer(transfer, transferRule(transfer, transfer.at));
  const moved = await Promise.all([send(), send()]);
  assert.ok(moved.every((r) => r.ok));
  assert.equal(mem.progress.get("replay-a")!.nexium, 800);
  assert.equal(mem.progress.get("replay-b")!.nexium, 1180);
  const changedRecipient = { ...transfer, to: "replay-c" };
  assert.equal((await mem.store.saveTransfer(changedRecipient, transferRule(changedRecipient, transfer.at))).ok, false);
  const changedAmount = { ...transfer, amount: 300, tax: 30, received: 270 };
  assert.equal((await mem.store.saveTransfer(changedAmount, transferRule(changedAmount, transfer.at))).ok, false);
  assert.equal(mem.progress.get("replay-c")!.nexium, 1000);
  const self = { ...transfer, id: "tr-security-self", to: transfer.from };
  assert.equal((await mem.store.saveTransfer(self, transferRule(self, transfer.at))).ok, false);
});

test("cached admin state cannot authorize a revoked, mismatched or non-adult session", async () => {
  mem.admins.add("security-admin");
  await socialHub().prepare("security-admin", true);
  const actor = { uid: "security-admin", name: "Owner", token: "test:security-admin" };
  let effects = 0;
  const attempt = (token = actor.token) => runAdmin({ ...actor, token }, "refill", {}, "security-test", () => {
    effects++;
    return { ok: true as const };
  });
  assert.ok((await attempt()).ok);
  mem.admins.delete(actor.uid);
  assert.equal((await attempt()).ok, false, "hub still caches admin=true");
  mem.admins.add(actor.uid);
  assert.equal((await attempt("test:somebody-else")).ok, false);
  mem.unconfirmed.add(actor.uid);
  assert.equal((await attempt()).ok, false);
  mem.unconfirmed.delete(actor.uid);
  mem.closed.add(actor.uid);
  assert.equal((await attempt()).ok, false);
  assert.equal(effects, 1);
});

test("live session validation rejects account deletion, identity substitution and removed adult claims", async () => {
  const identity = { uid: "session-user", token: "test:session-user" };
  assert.ok(await sessionValid(identity));
  assert.equal(await sessionValid({ ...identity, token: "test:other" }), false);
  mem.unconfirmed.add(identity.uid);
  assert.equal(await sessionValid(identity), false);
  mem.unconfirmed.delete(identity.uid);
  mem.closed.add(identity.uid);
  assert.equal(await sessionValid(identity), false);
  assert.equal(await sessionValid({ ...identity, token: "forged" }), false);
});

test("account rate limits survive reconnect keys, expire and fail closed at capacity", () => {
  const limit = new KeyedRateLimiter(2, 1000, 2);
  assert.ok(limit.allow("user", 0));
  assert.ok(limit.allow("user", 1));
  assert.equal(limit.allow("user", 2), false);
  assert.ok(limit.allow("other", 3));
  assert.equal(limit.allow("new", 4), false);
  assert.ok(limit.allow("new", 1001));
  assert.equal(limit.allow("user", 1002), false, "capacity still occupied by a second unexpired key");
  assert.ok(limit.allow("user", 2002));
});

test("concurrent dungeon joins serialize per account, even after a failed join", async () => {
  const pending = new Map<string, Promise<unknown>>();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const seen: string[] = [];
  const first = serial(pending, "one", async () => { seen.push("first"); await gate; throw new Error("failed"); });
  const second = serial(pending, "one", async () => { seen.push("second"); });
  await serial(pending, "other", async () => { seen.push("other"); });
  assert.deepEqual(seen, ["first", "other"]);
  release();
  await assert.rejects(first, /failed/);
  await second;
  assert.deepEqual(seen, ["first", "other", "second"]);
  assert.equal(pending.size, 0);
});

test("a real Colyseus purchase replay neither completes a fresh mission nor spoofs admin authority", async () => {
  const uid = "security-buyer";
  mem.legends.set(uid, { name: "SecurityBuyer", classId: "swordsman", appearance: DEFAULT_APPEARANCE });
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  const room = await c.joinOrCreate("aetheria");
  try {
    await room.request(HUB_MESSAGES.hello);
    const live = matchMaker.getLocalRoomById(room.roomId) as unknown as AetheriaRoom;
    const presence = live.state.legends.get(room.sessionId)!;
    Object.assign(presence, visitSpot(aetheriaTown(), "market-trader"));
    const request = { itemId: "health-potion", quantity: 1, requestId: "security-purchase-1" };
    assert.ok(((await room.request(HUB_MESSAGES.buy, request)) as HubResponse).ok);
    // A later day's new purchase mission must not count yesterday's paid operation.
    const p = mem.progress.get(uid)!;
    p.daily = { day: watDay(Date.now()), missions: [{ id: "m1", kind: "purchase", target: 1, reward: 30, progress: 0, done: false }] };
    const before = p.nexium;
    for (let i = 0; i < 3; i++) assert.ok(((await room.request(HUB_MESSAGES.buy, request)) as HubResponse).ok);
    await room.request(MISSION_MESSAGES.get);
    assert.equal(mem.progress.get(uid)!.daily!.missions[0]!.progress, 0);
    assert.equal(mem.progress.get(uid)!.nexium, before);
    assert.equal(mem.progress.get(uid)!.inventory["health-potion"], 1);
    const forged = await room.request(ADMIN_MESSAGES.grant, { uid: "security-admin", admin: true, token: "test:security-admin", amount: 99999, requestId: "security-forged-admin" }) as HubResponse;
    assert.equal(forged.ok, false);
    assert.equal(mem.progress.get(uid)!.nexium, before);
    assert.ok(((await room.request(HUB_MESSAGES.buy, { ...request, requestId: "security-purchase-2" })) as HubResponse).ok);
    await room.request(MISSION_MESSAGES.get);
    assert.equal(mem.progress.get(uid)!.daily!.missions[0]!.done, true, "a new paid purchase still counts");
  } finally {
    await room.leave();
  }
});

test("Firestore transaction retries do not accumulate mission level-up notifications", () => {
  const p = defaultProgress();
  p.daily = { day: watDay(Date.now()), missions: [{ id: "m1", kind: "purchase", target: 1, reward: 30, progress: 0, done: false }] };
  const completed: NonNullable<typeof p.daily>["missions"] = [];
  const gained = { xp: 0, levels: 0 };
  const rule = missionRule("retry", [{ kind: "purchase" }], Date.now(), completed, gained);
  assert.ok(rule(p).ok);
  const xp = gained.xp;
  assert.ok(xp > 0);
  assert.ok(rule(p).ok); // Firestore retries after a conflict with the same snapshot.
  assert.equal(completed.length, 1);
  assert.equal(gained.xp, xp);
});

test("a banked dungeon session cannot keep attacking, descending, banking or rejoin its completed run", async () => {
  const uid = "security-dungeon";
  mem.legends.set(uid, { name: "SecurityDungeon", classId: "mage", appearance: DEFAULT_APPEARANCE });
  mem.admins.add(uid);
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  const ticket = socialHub().issueRunTicket({ partyId: "security-test", members: [uid], start: 100 });
  const created = await matchMaker.createRoom("terra", { ticket, start: 100 });
  const room = await c.joinById(created.roomId, { start: 100 });
  try {
    await room.request(DUNGEON_MESSAGES.hello);
    const live = matchMaker.getLocalRoomById(room.roomId) as unknown as { sim: DungeonSim };
    const player = [...live.sim.players.values()][0]!;
    player.uncollected = 100;
    const before = mem.progress.get(uid)!.nexium;
    const banked = await room.request(DUNGEON_MESSAGES.leave) as { ok: boolean };
    assert.ok(banked.ok);
    assert.equal(mem.progress.get(uid)!.nexium, before + 100);
    assert.equal(player.away, true);
    assert.equal((await room.request(DUNGEON_MESSAGES.leave) as { ok: boolean }).ok, false);
    assert.equal((await room.request(DUNGEON_MESSAGES.descend) as { ok: boolean }).ok, false);
    assert.equal((await room.request(DUNGEON_MESSAGES.skill, { skillId: "mana-bolt", aim: 0 }) as { ok: boolean }).ok, false);
    await assert.rejects(c.joinById(created.roomId, { start: 100 }), /ended/);
    assert.equal(live.sim.players.size, 1);
    assert.equal(mem.progress.get(uid)!.nexium, before + 100);
  } finally {
    await room.leave();
  }
});

test("private HTTP replies are not cacheable and malformed bodies do not expose stack traces", async () => {
  const invalid = await fetch(`http://localhost:${PORT}/account/age`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{broken-private-data",
  });
  assert.equal(invalid.status, 400);
  const body = await invalid.text();
  assert.equal(body.includes("broken-private-data"), false);
  assert.equal(body.includes("SyntaxError"), false);
  assert.equal(body.includes("/workspace"), false);
  assert.deepEqual(JSON.parse(body), { ok: false, error: "Bad request." });
  const privateReply = await fetch(`http://localhost:${PORT}/store/purchases/EN-not-found`, {
    headers: { Authorization: "Bearer test:private-reader" },
  });
  assert.equal(privateReply.headers.get("cache-control"), "no-store");
  mem.unconfirmed.add("private-reader");
  const underage = await fetch(`http://localhost:${PORT}/store/purchases/EN-not-found`, {
    headers: { Authorization: "Bearer test:private-reader" },
  });
  assert.equal(underage.status, 403);
});

test("overlapping real dungeon joins create only one body for the authenticated account", async () => {
  const uid = "security-concurrent";
  mem.legends.set(uid, { name: "Concurrent", classId: "mage", appearance: DEFAULT_APPEARANCE });
  const ticket = socialHub().issueRunTicket({ partyId: "security-concurrent-party", members: [uid], start: 1 });
  const created = await matchMaker.createRoom("terra", { ticket, start: 1 });
  const original = mem.store.mutate;
  let release!: () => void;
  let entered!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const started = new Promise<void>((resolve) => { entered = resolve; });
  let paused = false;
  mem.store.mutate = async (user, opId, rule) => {
    if (user === uid && opId?.startsWith("portal-") && !paused) {
      paused = true;
      entered();
      await gate;
    }
    return original(user, opId, rule);
  };
  const a = new Client(`http://localhost:${PORT}`);
  const b = new Client(`http://localhost:${PORT}`);
  a.auth.token = b.auth.token = `test:${uid}`;
  try {
    const first = a.joinById(created.roomId, { start: 1 });
    await started;
    const second = b.joinById(created.roomId, { start: 1 });
    // The first join is still waiting on its store operation when the second arrives.
    await new Promise((resolve) => setTimeout(resolve, 50));
    release();
    const results = await Promise.allSettled([first, second]);
    const live = matchMaker.getLocalRoomById(created.roomId) as unknown as { sim: DungeonSim };
    assert.equal(live.sim.players.size, 1);
    assert.ok(results.some((r) => r.status === "fulfilled"));
    for (const r of results) if (r.status === "fulfilled") await r.value.leave();
  } finally {
    release();
    mem.store.mutate = original;
  }
});
