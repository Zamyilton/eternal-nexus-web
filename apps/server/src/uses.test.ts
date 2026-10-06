// New things to spend Nexium on (economy.ts "Nexium services"): the Revival
// Charm in Terra, bigger gear bags, daily mission rerolls and upgrade
// materials at the market. All server-checked.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import {
  BAG_UPGRADE,
  DEFAULT_APPEARANCE,
  DUNGEON_MESSAGES,
  ECONOMY_TUNING,
  GROWTH_MESSAGES,
  HUB_MESSAGES,
  MISSION_MESSAGES,
  MISSION_REROLL_COST,
  PORTAL_FEE_TERRA,
  REVIVAL_CHARM,
  bagCapacity,
  bagUpgradePrice,
  defaultProgress,
  revivalCost,
  type CombatEvent,
  type DungeonWelcome,
  type GearInstance,
  type HubResponse,
  type MissionsState,
  type RerollResponse,
  type RevivalOffer,
  type ReviveResponse,
  type WelcomeMessage,
} from "@eternal-nexus/shared";
import type { DungeonSim } from "./dungeon/sim";
import { buyGear, buyStackable } from "./economy/growth";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";
import { sky } from "./world/sky";

const PORT = 25696;
const mem = memoryServices();
setServices(mem);
sky().forceNight = false;
const server = makeServer();
for (const [uid, name, nexium] of [
  ["rex", "Rexmund", 1000],
  ["sid", "Sidwell", 12],
  ["rio", "Riona", 500],
  ["bo", "Bodrin", 2000],
] as const) {
  mem.legends.set(uid, { name, classId: "swordsman", appearance: DEFAULT_APPEARANCE });
  mem.progress.set(uid, { ...defaultProgress(), nexium, grants: { initialSpawn: true } });
}

before(async () => {
  await server.listen(PORT);
});
after(async () => {
  await server.gracefullyShutdown(false);
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check: () => boolean, ms = 3000, what = "condition") {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}
const nexium = (uid: string) => mem.progress.get(uid)!.nexium;
let rid = 0;
const requestId = () => `test-request-${++rid}-${Date.now()}`;

async function enterTerra(uid: string) {
  const client = new Client(`http://localhost:${PORT}`);
  client.auth.token = `test:${uid}`;
  const room = await client.create("terra", { start: 1 });
  const events: CombatEvent[] = [];
  const offers: RevivalOffer[] = [];
  let sentHome = false;
  room.onMessage(DUNGEON_MESSAGES.fx, (batch: CombatEvent[]) => events.push(...batch));
  room.onMessage(DUNGEON_MESSAGES.revivalOffer, (m: RevivalOffer) => offers.push(m));
  room.onMessage(DUNGEON_MESSAGES.sentHome, () => (sentHome = true));
  room.onMessage("*", () => {});
  const welcome = (await room.request(DUNGEON_MESSAGES.hello)) as DungeonWelcome;
  const sim = (matchMaker.getLocalRoomById(room.roomId) as unknown as { sim: DungeonSim }).sim;
  const me = sim.players.get(welcome.playerId)!;
  return { room, welcome, sim, me, events, offers, isHome: () => sentHome };
}

test("Prices: the Revival Charm grows with depth; the bag grows in steps; rerolls and materials", () => {
  assert.deepEqual([1, 10, 30, 50, 99].map(revivalCost), [40, 90, 270, 540, 1610]);
  assert.equal(bagCapacity({}), ECONOMY_TUNING.gearCapacity);
  assert.deepEqual(
    [0, 10, 20, 30, 40, 50, 60].map((bagSlots) => bagUpgradePrice({ bagSlots })),
    [300, 600, 900, 1200, 1500, 1800, null],
  );
  assert.equal(bagCapacity({ bagSlots: 999 }), ECONOMY_TUNING.gearCapacity + BAG_UPGRADE.maxExtra);
  assert.equal(MISSION_REROLL_COST, 30);
});

test("Revival Charm: once per run, paid from the bank, the Legend gets up with their uncollected rewards", async () => {
  const rex = await enterTerra("rex");
  const banked = nexium("rex");
  assert.equal(banked, 1000 - PORTAL_FEE_TERRA);

  // Falls with 77 Nexium uncollected: offered the charm, at floor 1's price.
  rex.me.uncollected = 77;
  rex.me.invulnerableUntil = 0;
  rex.sim.hurtPlayer(rex.me, 99_999, "shade:touch");
  assert.equal(rex.me.alive, false);
  assert.equal(rex.me.uncollected, 0, "held aside, not in hand");
  await waitFor(() => rex.offers.length === 1, 3000, "the offer");
  assert.deepEqual(rex.offers[0], { cost: 40, uncollected: 77, items: 0, seconds: REVIVAL_CHARM.decideSeconds, banked });

  // Not sent home while deciding (the old wait was 2.5 seconds).
  await sleep(3000);
  assert.equal(rex.isHome(), false);

  const up = (await rex.room.request(DUNGEON_MESSAGES.revive)) as ReviveResponse;
  assert.ok(up.ok, JSON.stringify(up));
  assert.equal(nexium("rex"), banked - 40);
  assert.equal(up.ok && up.progress.nexium, banked - 40);
  assert.equal(rex.me.alive, true);
  assert.equal(rex.me.uncollected, 77, "rewards kept");
  assert.equal(rex.me.hp, Math.ceil(rex.me.maxHp * REVIVAL_CHARM.restore));
  assert.ok(rex.sim.time < rex.me.invulnerableUntil, "untouchable for a moment");
  await waitFor(() => rex.events.some((e) => e.t === "revive" && e.id === rex.me.id), 3000, "the revive event");
  assert.equal(mem.ledgerEntries.get("rex")!.filter((e) => e.kind === "revive").length, 1);

  // Once per run: the next fall forfeits for good, no offer, and home after the usual short wait.
  rex.me.invulnerableUntil = 0;
  rex.sim.hurtPlayer(rex.me, 99_999, "shade:touch");
  assert.equal(rex.me.alive, false);
  const again = (await rex.room.request(DUNGEON_MESSAGES.revive)) as ReviveResponse;
  assert.equal(again.ok, false);
  await waitFor(() => rex.isHome(), 5000, "sent home");
  assert.equal(rex.offers.length, 1);
  assert.equal(nexium("rex"), banked - 40, "charged once");
  assert.equal(rex.me.fallen, null, "forfeit");
  await rex.room.leave();
});

test("Revival Charm: not enough Nexium is refused and changes nothing; saying no sends the Legend home", async () => {
  const sid = await enterTerra("sid");
  const banked = nexium("sid");
  sid.me.uncollected = 50;
  sid.me.invulnerableUntil = 0;
  sid.sim.hurtPlayer(sid.me, 99_999, "shade:touch");
  await waitFor(() => sid.offers.length === 1, 3000, "the offer");
  assert.equal(sid.offers[0]!.banked, banked);
  const poor = (await sid.room.request(DUNGEON_MESSAGES.revive)) as ReviveResponse;
  assert.equal(poor.ok, false);
  assert.match(poor.ok ? "" : poor.error, /costs 40 Nexium/);
  assert.equal(nexium("sid"), banked);
  assert.equal(sid.me.alive, false);

  sid.room.send(DUNGEON_MESSAGES.decline);
  await waitFor(() => sid.isHome(), 5000, "sent home after declining");
  assert.equal(sid.me.fallen, null);
  await sid.room.leave();
});

test("Mission reroll: once per mission per day, for Nexium, never a kind already on the list", async () => {
  const client = new Client(`http://localhost:${PORT}`);
  client.auth.token = "test:rio";
  const room = await client.joinOrCreate("aetheria");
  room.onMessage("*", () => {});
  (await room.request(HUB_MESSAGES.hello)) as WelcomeMessage;
  const today = (await room.request(MISSION_MESSAGES.get)) as MissionsState;
  assert.equal(today.missions.length, 3);
  assert.ok(today.missions.every((m) => !m.rerolled));
  const before = nexium("rio");

  const swapped = (await room.request(MISSION_MESSAGES.reroll, { missionId: "m1", requestId: requestId() })) as RerollResponse;
  assert.ok(swapped.ok, JSON.stringify(swapped));
  assert.equal(nexium("rio"), before - MISSION_REROLL_COST);
  const after = mem.progress.get("rio")!.daily!.missions;
  assert.equal(after[0]!.rerolled, true);
  assert.equal(after[0]!.progress, 0);
  assert.equal(new Set(after.map((m) => m.kind)).size, 3, "still three different kinds");
  assert.ok(swapped.ok && swapped.state.missions[0]!.rerolled);

  // The same mission again: refused, nothing charged.
  const twice = (await room.request(MISSION_MESSAGES.reroll, { missionId: "m1", requestId: requestId() })) as RerollResponse;
  assert.equal(twice.ok, false);
  // A finished mission can't be swapped.
  mem.progress.get("rio")!.daily!.missions[1]!.done = true;
  const done = (await room.request(MISSION_MESSAGES.reroll, { missionId: "m2", requestId: requestId() })) as RerollResponse;
  assert.equal(done.ok, false);
  // Not enough Nexium.
  mem.progress.get("rio")!.nexium = 5;
  const poor = (await room.request(MISSION_MESSAGES.reroll, { missionId: "m3", requestId: requestId() })) as RerollResponse;
  assert.equal(poor.ok, false);
  assert.equal(nexium("rio"), 5);
  // Bad requests.
  const bad = (await room.request(MISSION_MESSAGES.reroll, { missionId: "m3", requestId: "x" })) as RerollResponse;
  assert.equal(bad.ok, false);
  assert.equal(mem.ledgerEntries.get("rio")!.filter((e) => e.kind === "reroll").length, 1);
  await room.leave();
});

test("Bigger bag: bought in steps from Aetheria, up to the cap; the shop and loot use the new size", async () => {
  const client = new Client(`http://localhost:${PORT}`);
  client.auth.token = "test:bo";
  const room = await client.joinOrCreate("aetheria");
  room.onMessage("*", () => {});
  await room.request(HUB_MESSAGES.hello);
  const start = nexium("bo");
  const first = (await room.request(GROWTH_MESSAGES.bag, { requestId: requestId() })) as HubResponse;
  assert.ok(first.ok, JSON.stringify(first));
  assert.equal(first.ok && first.progress.bagSlots, 10);
  const second = (await room.request(GROWTH_MESSAGES.bag, { requestId: requestId() })) as HubResponse;
  assert.ok(second.ok);
  assert.equal(nexium("bo"), start - 300 - 600);
  // Full size: refused.
  mem.progress.get("bo")!.bagSlots = BAG_UPGRADE.maxExtra;
  const full = (await room.request(GROWTH_MESSAGES.bag, { requestId: requestId() })) as HubResponse;
  assert.equal(full.ok, false);
  await room.leave();

  // The shop: a full 60-piece bag takes more once it's bigger.
  const gear: GearInstance[] = Array.from({ length: ECONOMY_TUNING.gearCapacity }, (_, i) => ({ id: `g${i}`, base: "sword-1", rarity: "common", plus: 0 }));
  const p = { ...defaultProgress(), nexium: 5000, gear };
  assert.equal(buyGear(p, "swordsman", "sword-1", "common").ok, false);
  assert.equal(buyGear({ ...p, bagSlots: 10 }, "swordsman", "sword-1", "common").ok, true);
});

test("Upgrade materials: Etherite and Starmetal at the market (Starmetal from level 20); Void Crystals never", () => {
  const p = { ...defaultProgress(), nexium: 10_000 };
  const shards = buyStackable(p, "etherite-shard", 5);
  assert.ok(shards.ok);
  assert.equal(shards.ok && shards.progress.inventory["etherite-shard"], 5);
  assert.equal(buyStackable(p, "starmetal-ingot", 1).ok, false, "level 1");
  assert.equal(buyStackable({ ...p, level: 20 }, "starmetal-ingot", 1).ok, true);
  assert.equal(buyStackable({ ...p, level: 60 }, "void-crystal", 1).ok, false, "drop only");
});
