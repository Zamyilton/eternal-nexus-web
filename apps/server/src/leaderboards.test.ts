// Leaderboards with many Legends (in-memory store): every board's order and
// tie-breaks, the top 100 with your own place beyond it, owner, closed and
// banned accounts left out, ranking on a timer from cached standings (not
// live), milestone dates stamped as progress is saved, the counts (monsters,
// bounties, dragons) and the public HTTP route.
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client } from "@colyseus/sdk";
import {
  DEFAULT_APPEARANCE,
  HUB_MESSAGES,
  LEADERBOARD,
  LEADERBOARD_MESSAGES,
  defaultProgress,
  type BoardId,
  type ClassId,
  type LeaderboardResponse,
  type LeaderboardView,
  type MartialRankTier,
} from "@eternal-nexus/shared";
import { memoryServices } from "./memoryStore";
import { leaderboards } from "./leaderboards";
import { trackMissions } from "./missions";
import { killerRule } from "./economy/standing";
import { makeServer } from "./server";
import { getServices, setServices } from "./services";

const PORT = 25712;
const mem = memoryServices();
setServices(mem);
const server = makeServer();

const CLASSES: ClassId[] = ["swordsman", "mage", "merchant"];
const T0 = Date.UTC(2026, 9, 1);

/** 240 test Legends with spread-out levels, ranks, floors and counts. */
function seed() {
  for (let i = 0; i < 240; i++) {
    const uid = `t${i}`;
    const classId = CLASSES[i % 3]!;
    mem.legends.set(uid, { name: `Tester${String(i).padStart(3, "0")}`, classId, appearance: DEFAULT_APPEARANCE });
    const p = defaultProgress();
    p.level = 1 + (i % 60);
    p.xp = i * 37;
    p.martialRank = (1 + (i % 7)) as MartialRankTier;
    p.deepestFloor = i % 50;
    p.records = {
      ...(i % 4 ? { kills: i * 3 } : {}),
      ...(i % 9 === 0 ? { bounties: i % 5 } : {}),
      ...(i % 11 === 0 && i ? { dragons: 1 + (i % 3), dragonAt: T0 + i } : {}),
      levelAt: T0 + 1000 * (240 - i),
      rankAt: T0 + 1000 * i,
      deepestAt: T0 + 7 * ((i * 13) % 240),
    };
    mem.progress.set(uid, p);
  }
  // Owner, closed and banned accounts at the very top of everything: never shown.
  for (const [uid, name] of [
    ["owner", "TheOwner"],
    ["shut", "ClosedOne"],
    ["bad", "Banned"],
  ] as const) {
    mem.legends.set(uid, { name, classId: "swordsman", appearance: DEFAULT_APPEARANCE });
    mem.progress.set(uid, { ...defaultProgress(), level: 99, xp: 9e6, martialRank: 10, deepestFloor: 99, records: { kills: 99999, bounties: 99, dragons: 99 } });
  }
  mem.admins.add("owner");
  mem.closed.add("shut");
  mem.banned.add("bad");
  // The asker: low on every board.
  mem.legends.set("me", { name: "Wanderer", classId: "mage", appearance: DEFAULT_APPEARANCE });
  mem.progress.set("me", { ...defaultProgress(), level: 2, xp: 10, deepestFloor: 1, records: { deepestAt: T0 + 999_999, kills: 1 }, grants: { initialSpawn: true, levelGrant: true, controlsCard: true } });
}
seed();

before(async () => {
  await server.listen(PORT);
  leaderboards().reset();
  await leaderboards().load();
});
after(() => {
  leaderboards().stop();
  return server.gracefullyShutdown(false);
});

const view = (board: BoardId, uid?: string, top?: number) => leaderboards().view(board, top, uid);
const hidden = (v: LeaderboardView) => v.rows.filter((r) => ["TheOwner", "ClosedOne", "Banned"].includes(r.name));

test("Every board: top 100 in order, ties to whoever got there first, owner/closed/banned left out", async () => {
  const floor = await view("floor", "me");
  assert.equal(floor.rows.length, LEADERBOARD.size);
  assert.deepEqual(hidden(floor), []);
  for (let i = 1; i < floor.rows.length; i++) {
    const [a, b] = [floor.rows[i - 1]!, floor.rows[i]!];
    assert.ok(a.value >= b.value, "deepest first");
    assert.equal(b.place, i + 1);
  }
  // Ties at floor 49: Testers 49, 99, 149, 199 reached it at T0 + 7·((i·13) mod 240).
  const at49 = floor.rows.filter((r) => r.value === 49).map((r) => r.name);
  const when = (i: number) => T0 + 7 * ((i * 13) % 240);
  const expected = [49, 99, 149, 199].sort((x, y) => when(x) - when(y)).map((i) => `Tester${String(i).padStart(3, "0")}`);
  assert.deepEqual(at49, expected, "ties go to whoever reached it first");
  // Floor 0 isn't on the floor board; the asker (floor 1) is far below the top 100 but sees their place.
  assert.equal(floor.total, 240 - 5 + 1, "everyone with a floor cleared (5 testers never cleared one), plus the asker");
  assert.ok(floor.you && floor.you.place > 100, `you: ${JSON.stringify(floor.you)}`);
  assert.equal(floor.you?.name, "Wanderer");

  const level = await view("level");
  assert.equal(level.rows[0]!.value, 60);
  assert.ok(level.rows.every((r, i) => i === 0 || level.rows[i - 1]!.value >= r.value));
  // Ties on level go to more XP.
  const l60 = level.rows.filter((r) => r.value === 60).map((r) => r.name);
  assert.deepEqual(l60, ["Tester239", "Tester179", "Tester119", "Tester059"]);
  assert.equal(level.you, null, "no asker, no line");

  const rank = await view("rank");
  assert.equal(rank.rows[0]!.rank, 7);
  // Rank ties: earliest rankAt first (T0 + 1000·i → lowest i).
  assert.deepEqual(
    rank.rows.filter((r) => r.rank === 7).slice(0, 3).map((r) => r.name),
    ["Tester006", "Tester013", "Tester020"],
  );

  for (const c of CLASSES) {
    const v = await view(c);
    assert.ok(v.rows.every((r) => r.classId === c), `${c} only`);
    assert.equal(v.total, 80 + (c === "mage" ? 1 : 0));
    assert.ok(v.rows.every((r, i) => i === 0 || v.rows[i - 1]!.level > r.level || (v.rows[i - 1]!.level === r.level && v.rows[i - 1]!.rank >= r.rank)));
  }
  const kills = await view("kills", "me");
  assert.equal(kills.rows[0]!.name, "Tester239");
  assert.ok(kills.rows.every((r) => r.value > 0));
  assert.equal(kills.you?.value, 1);
  const bounties = await view("bounties");
  assert.ok(bounties.rows.every((r) => r.value > 0) && bounties.rows.length > 0);
  const dragons = await view("dragons");
  assert.deepEqual(hidden(dragons), []);
  assert.ok(dragons.rows[0]!.value >= dragons.rows.at(-1)!.value);
});

test("Ranked on a timer from cached standings: progress saved now shows at the next ranking, with its date stamped", async () => {
  const before = await view("floor", "me");
  const updatedAt = before.updatedAt;
  // The asker clears floor 49 (the store stamps when).
  const t = Date.now();
  await getServices().store.mutate("me", null, (p) => ({ ok: true, progress: { ...p, deepestFloor: 49 }, changed: true }));
  assert.ok((mem.progress.get("me")!.records?.deepestAt ?? 0) >= t, "deepestAt stamped");
  const same = await view("floor", "me");
  assert.equal(same.you?.place, before.you?.place, "not live: the cached ranking still stands");
  assert.equal(same.updatedAt, updatedAt);
  leaderboards().rank();
  const after = await view("floor", "me");
  assert.ok(after.updatedAt >= updatedAt);
  // Reached floor 49 last of all: behind the four testers there, ahead of floor 48.
  assert.equal(after.you?.value, 49);
  assert.equal(after.you?.place, 5);
  assert.equal(after.rows[4]!.name, "Wanderer");
});

test("The counts: monsters slain (mission events), bounties collected, dragons slain", async () => {
  await trackMissions("me", [{ kind: "kill", type: "Undead", count: 4 }, { kind: "kill", type: "Beasts", count: 2 }, { kind: "dragonSlain" }]);
  const r = mem.progress.get("me")!.records!;
  assert.equal(r.kills, 7);
  assert.equal(r.dragons, 1);
  assert.ok((r.dragonAt ?? 0) > T0);
  const out = killerRule(mem.progress.get("me")!, { kind: "bounty", amount: 300 }, "Rogue", Date.now());
  assert.ok(out.ok && out.progress.records?.bounties === 1);
  leaderboards().rank();
  assert.equal((await view("kills", "me")).you?.value, 7);
  assert.equal((await view("dragons", "me")).you?.value, 1);
});

test("In a room and on the public route; your own line only with your sign-in", async () => {
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = "test:me";
  const room = await c.joinOrCreate("aetheria");
  room.onMessage("*", () => {});
  await room.request(HUB_MESSAGES.hello);
  const res = (await room.request(LEADERBOARD_MESSAGES.get, { board: "floor", top: 5 })) as LeaderboardResponse;
  assert.ok(res.ok);
  assert.equal(res.ok && res.view.rows.length, 5);
  assert.equal(res.ok && res.view.you?.name, "Wanderer");
  assert.deepEqual(await room.request(LEADERBOARD_MESSAGES.get, { board: "nope" }), { ok: false, error: "No such board." });
  await room.leave();

  const pub = (await (await fetch(`http://localhost:${PORT}/leaderboards/level?top=10`)).json()) as LeaderboardResponse;
  assert.ok(pub.ok && pub.view.rows.length === 10 && pub.view.you === null);
  const mine = await fetch(`http://localhost:${PORT}/leaderboards/kills`, { headers: { Authorization: "Bearer test:me" } });
  assert.equal(mine.headers.get("cache-control"), "private, no-store");
  const body = (await mine.json()) as LeaderboardResponse;
  assert.equal(body.ok && body.view.you?.name, "Wanderer");
  assert.equal((await fetch(`http://localhost:${PORT}/leaderboards/everything`)).status, 404);
});
