// Owner tools, friends, party damage and daily missions, with real WebSocket
// players (in-memory store):
//  - the admin claim: invisible and refused for everyone else, every use logged;
//  - friend requests by name (online or not), accept/decline/remove, status and
//    location in the list, and blocking ending a friendship;
//  - damage dealt per Legend and the floor summary;
//  - daily missions: the draw, midnight WAT, progress only from the server, and
//    rewards paid once.
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import {
  ADMIN_MESSAGES,
  DEFAULT_APPEARANCE,
  DUNGEON_MESSAGES,
  HUB_MESSAGES,
  MISSION_MESSAGES,
  MISSION_POOL,
  NOT_A_REQUEST,
  SOCIAL_MESSAGES,
  applyMissionEvents,
  defaultProgress,
  drawMissions,
  missionReward,
  nextWatMidnight,
  reachableMonsterTypes,
  watDay,
  type AdminResponse,
  type ClassId,
  type CombatEvent,
  type MissionsState,
  type SocialNotice,
  type SocialResponse,
  type SocialState,
} from "@eternal-nexus/shared";
import type { DungeonSim, SimPlayer } from "./dungeon/sim";
import { memoryServices } from "./memoryStore";
import { missionRule } from "./missions";
import { makeServer } from "./server";
import { setServices } from "./services";
import { sky } from "./world/sky";

const PORT = 25679;
const mem = memoryServices();
setServices(mem);
// Daytime: the night bonus would make these checks depend on the hour they run (sky.test.ts covers night).
sky().forceNight = false;
const server = makeServer();

const PLAYERS: Record<string, { name: string; classId: ClassId }> = {
  owner: { name: "Ownerling", classId: "swordsman" },
  gia: { name: "Giadra", classId: "mage" },
  hal: { name: "Halvard", classId: "merchant" },
  ivo: { name: "Ivoren", classId: "swordsman" },
  jun: { name: "Junipa", classId: "mage" },
};
for (const [uid, p] of Object.entries(PLAYERS)) {
  mem.legends.set(uid, { ...p, appearance: DEFAULT_APPEARANCE });
  const progress = defaultProgress();
  Object.assign(progress.stats, { hp: 40, defense: 22, strength: 28, intelligence: 28, luck: 28 });
  mem.progress.set(uid, { ...progress, nexium: 200, checkpointFloor: 0, grants: { initialSpawn: true } });
}
mem.admins.add("owner");

before(() => server.listen(PORT));
after(() => server.gracefullyShutdown(false));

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
  missions: MissionsState[];
  events: CombatEvent[];
}

function listen(uid: string, room: Room): Player {
  const p: Player = { uid, room, state: null, notices: [], missions: [], events: [] };
  room.onMessage(SOCIAL_MESSAGES.state, (s: SocialState) => (p.state = s));
  room.onMessage(SOCIAL_MESSAGES.notice, (n: SocialNotice) => p.notices.push(n.text));
  room.onMessage(MISSION_MESSAGES.state, (m: MissionsState) => p.missions.push(m));
  room.onMessage(DUNGEON_MESSAGES.fx, (batch: CombatEvent[]) => p.events.push(...batch));
  for (const t of [HUB_MESSAGES.chatLine, HUB_MESSAGES.snap, DUNGEON_MESSAGES.cooldown, DUNGEON_MESSAGES.snap, DUNGEON_MESSAGES.sentHome])
    room.onMessage(t, () => {});
  return p;
}

function clientFor(uid: string) {
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  return c;
}

async function town(uid: string): Promise<Player> {
  const room = await clientFor(uid).joinOrCreate("aetheria");
  const p = listen(uid, room);
  await room.request(HUB_MESSAGES.hello);
  await waitFor(() => p.state !== null, 3000, `${uid}'s social state`);
  return p;
}

async function run(uid: string, start = 1): Promise<Player> {
  const room = await clientFor(uid).create("terra", { start });
  const p = listen(uid, room);
  await room.request(DUNGEON_MESSAGES.hello);
  return p;
}

const ask = <T = SocialResponse>(p: Player, type: string, body: unknown = {}) => p.room.request(type, body) as Promise<T>;
const rid = () => `req-${Math.random().toString(36).slice(2, 12)}`;
const sim = (p: Player) => (matchMaker.getLocalRoomById(p.room.roomId) as unknown as { sim: DungeonSim }).sim;

test("Owner tools: invisible and refused without the admin claim; with it they work and every use is logged", async () => {
  const gia = await town("gia");
  assert.equal(gia.state!.admin, undefined, "players are never told the tools exist");
  for (const [type, body] of [
    [ADMIN_MESSAGES.floor, { floor: 40 }],
    [ADMIN_MESSAGES.grant, { amount: 5000, requestId: rid() }],
    [ADMIN_MESSAGES.refill, {}],
  ] as const) {
    assert.deepEqual(await ask<AdminResponse>(gia, type, body), { ok: false, error: NOT_A_REQUEST });
  }
  assert.equal(mem.progress.get("gia")!.nexium, 200, "nothing granted");
  assert.equal(mem.adminLog.length, 0, "non-admin attempts don't fill the log");
  // A player can't start a run on a floor they haven't reached.
  await assert.rejects(() => clientFor("gia").create("terra", { start: 37 }));
  await gia.room.leave();

  const owner = await town("owner");
  assert.equal(owner.state!.admin, true);
  const floor = await ask<AdminResponse>(owner, ADMIN_MESSAGES.floor, { floor: 37 });
  assert.equal(floor.ok && floor.start, 37);
  assert.equal((await ask<AdminResponse>(owner, ADMIN_MESSAGES.floor, { floor: 101 })).ok, false);

  const requestId = rid();
  const self = await ask<AdminResponse>(owner, ADMIN_MESSAGES.grant, { amount: 500, requestId });
  assert.equal(self.ok && self.progress?.nexium, 700);
  // The same request id never grants twice.
  await ask<AdminResponse>(owner, ADMIN_MESSAGES.grant, { amount: 500, requestId });
  assert.equal(mem.progress.get("owner")!.nexium, 700);
  // Another Legend, by name, even offline.
  const other = await ask<AdminResponse>(owner, ADMIN_MESSAGES.grant, { amount: 250, to: "halvard", requestId: rid() });
  assert.ok(other.ok, JSON.stringify(other));
  assert.equal(mem.progress.get("hal")!.nexium, 450);
  assert.equal((await ask<AdminResponse>(owner, ADMIN_MESSAGES.grant, { amount: 0, requestId: rid() })).ok, false);
  await owner.room.leave();

  // In Terra: any start floor, jump the run, refill.
  const down = await run("owner", 37);
  const s = sim(down);
  assert.equal(s.floor, 37);
  const jump = await ask<AdminResponse>(down, ADMIN_MESSAGES.floor, { floor: 52 });
  assert.ok(jump.ok);
  assert.equal(s.floor, 52);
  const me = [...s.players.values()][0]!;
  me.hp = 1;
  me.mana = 0;
  assert.ok((await ask<AdminResponse>(down, ADMIN_MESSAGES.refill)).ok);
  assert.equal(me.hp, me.maxHp);
  assert.equal(me.mana, me.maxMana);
  await down.room.leave();

  // Who, what, when, where, and whether it worked: every owner use is in the log.
  const actions = mem.adminLog.map((e) => `${e.uid}:${e.action}:${e.ok}`);
  assert.deepEqual(actions, [
    "owner:floor:true",
    "owner:floor:false",
    "owner:grant:true",
    "owner:grant:true",
    "owner:grant:true",
    "owner:grant:false",
    "owner:floor:true",
    "owner:refill:true",
  ]);
  const grant = mem.adminLog.find((e) => e.details.to === "halvard")!;
  assert.equal(grant.name, "Ownerling");
  assert.equal(grant.details.amount, 250);
  assert.ok(grant.at > 0 && grant.where === "aetheria");
  assert.match(mem.adminLog.at(-1)!.where, /^terra:/);
});

test("Friends: requests by name (online or not), accept, decline, remove, status and location, and blocking", async () => {
  const hal = await town("hal");
  // Ivoren isn't online: a request still reaches them.
  assert.deepEqual(await ask(hal, SOCIAL_MESSAGES.friendRequest, { name: "ivoren" }), { ok: true, note: "Friend request sent to Ivoren." });
  assert.deepEqual(
    hal.state!.friendRequests.outgoing.map((r) => r.name),
    ["Ivoren"],
  );
  assert.equal(mem.friends.get("ivo")!.incoming[0]!.name, "Halvard", "saved for when they come online");
  assert.equal((await ask(hal, SOCIAL_MESSAGES.friendRequest, { name: "Nobody" })).ok, false);
  assert.equal((await ask(hal, SOCIAL_MESSAGES.friendRequest, { name: "Halvard" })).ok, false);

  const ivo = await town("ivo");
  assert.deepEqual(
    ivo.state!.friendRequests.incoming.map((r) => r.name),
    ["Halvard"],
  );
  assert.deepEqual(await ask(ivo, SOCIAL_MESSAGES.friendReply, { name: "Halvard", accept: true }), {
    ok: true,
    note: "You and Halvard are now friends.",
  });
  await waitFor(() => hal.state!.friends.length === 1, 3000, "Halvard's friend list");
  assert.deepEqual(hal.state!.friends[0], { name: "Ivoren", online: true, location: "aetheria", floor: 0 });
  assert.ok(hal.notices.includes("Ivoren accepted your friend request."));

  // Location follows them into Terra; offline when they go.
  await ivo.room.leave();
  const ivoDown = await run("ivo");
  await waitFor(() => hal.state!.friends[0]!.location === "terra", 3000, "friend in Terra");
  assert.equal(hal.state!.friends[0]!.floor, 1);
  await ivoDown.room.leave();
  await waitFor(() => !hal.state!.friends[0]!.online, 3000, "friend offline");

  // Asking someone who already asked you accepts.
  const jun = await town("jun");
  await ask(jun, SOCIAL_MESSAGES.friendRequest, { name: "Halvard" });
  await waitFor(() => hal.state!.friendRequests.incoming.length === 1, 3000, "Junipa's request");
  assert.equal((await ask(hal, SOCIAL_MESSAGES.friendRequest, { name: "Junipa" })).ok, true);
  await waitFor(() => jun.state!.friends.some((f) => f.name === "Halvard"), 3000, "mutual friends");

  // Remove a friend: both lists.
  assert.deepEqual(await ask(hal, SOCIAL_MESSAGES.friendRemove, { name: "Junipa" }), {
    ok: true,
    note: "Junipa is no longer your friend.",
  });
  await waitFor(() => jun.state!.friends.length === 0, 3000, "removed on both sides");

  // Decline, and withdraw.
  await ask(jun, SOCIAL_MESSAGES.friendRequest, { name: "Halvard" });
  await waitFor(() => hal.state!.friendRequests.incoming.length === 1, 3000, "request again");
  assert.deepEqual(await ask(hal, SOCIAL_MESSAGES.friendReply, { name: "Junipa", accept: false }), { ok: true });
  await waitFor(() => jun.state!.friendRequests.outgoing.length === 0, 3000, "declined");
  assert.equal(hal.state!.friends.length, 1);
  await ask(jun, SOCIAL_MESSAGES.friendRequest, { name: "Halvard" });
  assert.deepEqual(await ask(jun, SOCIAL_MESSAGES.friendRemove, { name: "Halvard" }), {
    ok: true,
    note: "Friend request to Halvard withdrawn.",
  });
  await waitFor(() => hal.state!.friendRequests.incoming.length === 0, 3000, "withdrawn");

  // Blocking ends the friendship and stops requests, both ways.
  const ivo2 = await town("ivo");
  await ask(hal, SOCIAL_MESSAGES.block, { name: "Ivoren" });
  await waitFor(() => hal.state!.friends.length === 0 && ivo2.state!.friends.length === 0, 3000, "block ends friendship");
  assert.deepEqual(mem.friends.get("ivo")!.friends, []);
  assert.equal((await ask(ivo2, SOCIAL_MESSAGES.friendRequest, { name: "Halvard" })).ok, false);
  assert.equal((await ask(hal, SOCIAL_MESSAGES.friendRequest, { name: "Ivoren" })).ok, false);
  await ask(hal, SOCIAL_MESSAGES.unblock, { name: "Ivoren" });
  for (const p of [hal, jun, ivo2]) await p.room.leave();
});

test("Daily missions: a fixed draw per account and day, reset at midnight WAT, rewards paid once", () => {
  // Midnight in Lagos is 23:00 UTC.
  assert.equal(watDay(Date.UTC(2026, 9, 4, 22, 59)), "2026-10-04");
  assert.equal(watDay(Date.UTC(2026, 9, 4, 23, 0)), "2026-10-05");
  assert.equal(nextWatMidnight(Date.UTC(2026, 9, 4, 12, 0)), Date.UTC(2026, 9, 4, 23, 0));
  assert.equal(nextWatMidnight(Date.UTC(2026, 9, 4, 23, 30)), Date.UTC(2026, 9, 5, 23, 0));

  const a = drawMissions("someone", "2026-10-05", 0);
  assert.deepEqual(a, drawMissions("someone", "2026-10-05", 0), "the same draw every time");
  assert.equal(a.missions.length, 3);
  assert.equal(new Set(a.missions.map((m) => m.kind)).size, 3, "three different kinds");
  // Over many accounts, every kind in the pool turns up, and monster types are always reachable.
  const kinds = new Set<string>();
  for (let i = 0; i < 300; i++) {
    for (const m of drawMissions(`u${i}`, "2026-10-05", 0).missions) {
      kinds.add(m.kind);
      if (m.type) assert.ok(reachableMonsterTypes(0).includes(m.type), `${m.type} reachable from floor 1`);
    }
  }
  assert.equal(kinds.size, new Set(MISSION_POOL.map((t) => t.kind)).size);

  const day = {
    day: "2026-10-05",
    missions: [{ id: "m1", kind: "defeatType" as const, type: "Spirits" as const, target: 5, reward: 70, progress: 0, done: false }],
  };
  const half = applyMissionEvents(day, [
    { kind: "kill", type: "Spirits", count: 3 },
    { kind: "kill", type: "Constructs", count: 9 },
  ]);
  assert.equal(half.daily.missions[0]!.progress, 3);
  assert.equal(half.completed.length, 0);
  const full = applyMissionEvents(half.daily, [{ kind: "kill", type: "Spirits", count: 4 }]);
  assert.equal(full.daily.missions[0]!.progress, 5, "never past the target");
  assert.equal(full.completed.length, 1);

  // The server rule: a new day draws new missions; finishing pays once, with a ledger entry.
  const now = Date.UTC(2026, 9, 5, 10, 0);
  const done: never[] = [];
  const p = { ...defaultProgress(), nexium: 100 };
  const fresh = missionRule("x", [], now, done)(p);
  assert.ok(fresh.ok && fresh.changed && fresh.progress.daily?.day === "2026-10-05");
  const purchase = fresh.ok ? fresh.progress : p;
  purchase.daily = { day: "2026-10-05", missions: [{ id: "m1", kind: "purchase", target: 1, reward: 30, progress: 0, done: false }] };
  const paid = missionRule("x", [{ kind: "purchase" }], now, [])(purchase);
  assert.ok(paid.ok && paid.progress.nexium === 130 && paid.entry?.kind === "mission" && paid.entry.nexium === 30);
  const again = missionRule("x", [{ kind: "purchase" }], now, [])(paid.ok ? paid.progress : p);
  assert.ok(again.ok && !again.changed, "a finished mission pays nothing more");
  // Next day (after midnight WAT): new missions.
  const tomorrow = missionRule("x", [], Date.UTC(2026, 9, 5, 23, 1), [])(paid.ok ? paid.progress : p);
  assert.ok(tomorrow.ok && tomorrow.progress.daily?.day === "2026-10-06");
});

test("Missions count only what the server saw: a purchase in Aetheria, kills and a floor in Terra; damage and the floor summary", async () => {
  const day = watDay(Date.now());
  const prog = mem.progress.get("jun")!;
  prog.daily = {
    day,
    missions: [
      { id: "m1", kind: "clearFloors", target: 1, reward: 60, progress: 0, done: false },
      { id: "m2", kind: "defeatType", type: "Spirits", target: 2, reward: 70, progress: 0, done: false },
      { id: "m3", kind: "purchase", target: 1, reward: 30, progress: 0, done: false },
    ],
  };
  const start = prog.nexium;

  const jun = await town("jun");
  const got = await ask<MissionsState>(jun, MISSION_MESSAGES.get);
  assert.deepEqual(
    got.missions.map((m) => [m.label, m.progress, m.target]),
    [
      ["Clear a floor in Terra", 0, 1],
      ["Defeat 2 Spirits", 0, 2],
      ["Buy from a trainer or the market", 0, 1],
    ],
  );
  // A purchase at the market.
  await jun.room.request(HUB_MESSAGES.travel, { npcId: "market-trader" });
  const bought = (await jun.room.request(HUB_MESSAGES.buy, { itemId: "health-potion", quantity: 1, requestId: rid() })) as { ok: boolean };
  assert.ok(bought.ok);
  await waitFor(() => jun.missions.some((m) => m.completed?.some((c) => c.id === "m3")), 3000, "purchase mission");
  await jun.room.leave();

  // A floor in Terra: the server counts the kills and the clear.
  const down = await run("jun");
  const s = sim(down);
  const me = [...s.players.values()][0]!;
  await waitFor(() => s.phase === "fight", 5000, "the fight");
  // Deal damage the honest way (through the sim), then finish the floor.
  const hurt = (s as unknown as { hurtMonster(m: unknown, raw: number, crit: boolean, by: SimPlayer, kb: number): void }).hurtMonster.bind(
    s,
  );
  while (s.phase === "fight") {
    for (const m of s.monsters.values()) if (m.anim !== "dead" && m.spawnLeft <= 0) hurt(m, 10_000, false, me, 0);
    await sleep(60);
  }
  assert.equal(s.phase, "cleared");
  await waitFor(() => down.events.some((e) => e.t === "summary"), 3000, "floor summary");
  const summary = down.events.find((e) => e.t === "summary") as Extract<CombatEvent, { t: "summary" }>;
  assert.equal(summary.floor, 1);
  assert.equal(summary.rows[0]!.name, "Junipa");
  assert.ok(summary.rows[0]!.kills >= 3, `kills: ${summary.rows[0]!.kills}`);
  assert.equal(summary.rows[0]!.damage, me.damage, "no overkill counted");
  const totalHp = summary.rows[0]!.damage;
  assert.ok(totalHp > 0 && totalHp < 10_000 * summary.rows[0]!.kills);
  await waitFor(
    () => (down.room.state as unknown as { legends: Map<string, { damage: number }> }).legends.get(me.id)?.damage === me.damage,
    3000,
    "damage in the state",
  );

  await waitFor(() => mem.progress.get("jun")!.daily!.missions.every((m) => m.done), 4000, "all three missions done");
  // 60 + 70 + 30, on top of the floor's banking (none yet: nothing banked mid-run) minus the potion and the gate fee.
  const after = mem.progress.get("jun")!.nexium;
  assert.equal(after, start + 160 - 25 - 10);
  await down.room.leave();
});

test("Daily mission rewards grow with the checkpoint, so they stay worth doing deep in Terra", () => {
  assert.equal(missionReward(100, 0), 100);
  assert.equal(missionReward(100, 9), 100);
  assert.equal(missionReward(100, 10), 180);
  assert.equal(missionReward(100, 90), 780);
  const shallow = drawMissions("deep-diver", "2026-11-30", 0).missions.map((m) => m.reward);
  const deep = drawMissions("deep-diver", "2026-11-30", 90).missions.map((m) => m.reward);
  deep.forEach((r, i) => assert.ok(r > shallow[i]! * 7, `mission ${i + 1}: ${shallow[i]} -> ${r}`));
});
