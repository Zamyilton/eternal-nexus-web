// End-to-end test of the Aetheria hub room: a real Colyseus server and real
// WebSocket clients, with the in-memory store standing in for Firestore.
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import {
  DEFAULT_APPEARANCE,
  defaultProgress,
  GROWTH_MESSAGES,
  HUB_MESSAGES,
  MAGIC_MESSAGES,
  SKILLS,
  skillBarOf,
  STARTING_NEXIUM,
  INTERACT_RADIUS,
  aetheriaTown,
  clearDistance,
  isWalkable,
  visitSpot,
  type HubResponse,
  type WelcomeMessage,
} from "@eternal-nexus/shared";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";

const PORT = 25670;
const mem = memoryServices();
setServices(mem);
const server = makeServer();

mem.legends.set("ava", { name: "Ava", classId: "swordsman", appearance: DEFAULT_APPEARANCE });
mem.legends.set("bram", { name: "Bram", classId: "mage", appearance: DEFAULT_APPEARANCE });
// An existing Legend from before the starting grant: has Nexium but no grant yet.
mem.progress.set("cyr", { ...defaultProgress(), nexium: 40 });
mem.legends.set("cyr", { name: "Cyr", classId: "merchant", appearance: DEFAULT_APPEARANCE });
// A Mage from before affinities, holding the old starter spell.
mem.progress.set("dara", { ...defaultProgress(), nexium: 1000, grants: { initialSpawn: true }, skills: ["mana-bolt"] });
mem.legends.set("dara", { name: "Dara", classId: "mage", appearance: DEFAULT_APPEARANCE });
mem.progress.set("eli", { ...defaultProgress(), nexium: 2000, grants: { initialSpawn: true } });
mem.legends.set("eli", { name: "Eli", classId: "swordsman", appearance: DEFAULT_APPEARANCE });

before(async () => {
  await server.listen(PORT);
});
after(async () => {
  await server.gracefullyShutdown(false);
});

const endpoint = `http://localhost:${PORT}`;
let reqN = 0;
const rid = () => `req-${Date.now()}-${++reqN}`;

async function join(uid: string) {
  const client = new Client(endpoint);
  client.auth.token = `test:${uid}`;
  const room = await client.joinOrCreate("aetheria");
  const welcome = (await room.request(HUB_MESSAGES.hello)) as WelcomeMessage;
  return { room, welcome };
}

async function waitFor(check: () => boolean, ms = 3000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}

const legendCount = (room: Room) => (room.state as { legends: Map<string, unknown> }).legends.size;
const presenceOf = (room: Room, sessionId: string) =>
  (room.state as { legends: Map<string, { x: number; z: number; name: string }> }).legends.get(sessionId);

test("Legends see each other, get the starting Nexium once, and walk", async () => {
  const a = await join("ava");
  const b = await join("bram");
  assert.equal(a.welcome.progress.nexium, STARTING_NEXIUM);
  assert.equal(b.welcome.progress.nexium, STARTING_NEXIUM);
  await waitFor(() => legendCount(a.room) === 2 && legendCount(b.room) === 2);
  assert.equal(presenceOf(b.room, a.room.sessionId)?.name, "Ava");

  // A short step is accepted and seen by the other player.
  const start = { x: a.welcome.x, z: a.welcome.z };
  a.room.send(HUB_MESSAGES.move, { x: start.x + 0.2, z: start.z, y: 0, rotY: 1, gait: 1, air: false });
  await waitFor(() => Math.abs((presenceOf(b.room, a.room.sessionId)?.x ?? 0) - (start.x + 0.2)) < 0.01);

  // Teleporting across town is refused and the client is snapped back.
  const snap = new Promise<{ x: number; z: number }>((resolve) => a.room.onMessage(HUB_MESSAGES.snap, resolve));
  a.room.send(HUB_MESSAGES.move, { x: start.x + 25, z: start.z, y: 0, rotY: 1, gait: 1, air: false });
  const back = await snap;
  assert.ok(Math.abs(back.x - (start.x + 0.2)) < 0.01);

  // Walking into the well (a wall) is refused too.
  a.room.send(HUB_MESSAGES.move, { x: 0, z: -0.675, y: 0, rotY: 1, gait: 1, air: false });
  await new Promise((r) => setTimeout(r, 150));
  assert.ok(Math.abs((presenceOf(b.room, a.room.sessionId)?.x ?? 0) - (start.x + 0.2)) < 0.01);

  await a.room.leave();
  await waitFor(() => legendCount(b.room) === 1);

  // Rejoining doesn't pay the grant again.
  const again = await join("ava");
  assert.equal(again.welcome.progress.nexium, STARTING_NEXIUM);
  await again.room.leave();
  await b.room.leave();
});

test("Existing Legends get the grant once, on top of what they had", async () => {
  const c = await join("cyr");
  assert.equal(c.welcome.progress.nexium, 40 + STARTING_NEXIUM);
  await c.room.leave();
  const c2 = await join("cyr");
  assert.equal(c2.welcome.progress.nexium, 40 + STARTING_NEXIUM);
  await c2.room.leave();
});

test("Trainers check class, distance and Nexium; purchases are idempotent", async () => {
  const b = await join("bram"); // mage
  const learn = (skillId: string, requestId = rid()) => b.room.request(HUB_MESSAGES.learn, { skillId, requestId }) as Promise<HubResponse>;

  // Too far from Thalorin.
  let r = await learn("arcane-ward");
  assert.equal(r.ok, false);

  // Travel to Thalorin, then learn.
  const t = (await b.room.request(HUB_MESSAGES.travel, { npcId: "thalorin" })) as { ok: boolean };
  assert.equal(t.ok, true);
  await new Promise((res) => setTimeout(res, 50));
  const id = rid();
  r = await learn("arcane-ward", id);
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.progress.nexium, STARTING_NEXIUM - 180);
  assert.deepEqual(r.progress.skills, ["arcane-ward"]);

  // Same request id again: no second charge (one skill charge in the ledger; a daily
  // "buy something" mission may have paid its reward in between, so the balance alone can't tell).
  r = await learn("arcane-ward", id);
  assert.ok(r.ok);
  assert.equal(mem.ledgerEntries.get("bram")!.filter((e) => e.kind === "skill").length, 1);

  // A new request for a known skill is refused.
  r = await learn("arcane-ward");
  assert.equal(r.ok, false);

  // Class lock: a mage can't learn a sword skill (even standing at Kaelan).
  await new Promise((res) => setTimeout(res, 2100)); // travel cooldown
  await b.room.request(HUB_MESSAGES.travel, { npcId: "kaelan" });
  r = await learn("rising-slash");
  assert.equal(r.ok, false);
  assert.match(r.ok ? "" : r.error, /another class/);
  await b.room.leave();
});

test("The market sells potions and gear; gear can be equipped; Nexium can't go negative", async () => {
  const a = await join("ava");
  const buy = (itemId: string, quantity = 1, requestId = rid()) =>
    a.room.request(HUB_MESSAGES.buy, { itemId, quantity, requestId }) as Promise<HubResponse>;
  const buyGear = (baseId: string, rarity = "common", requestId = rid()) =>
    a.room.request(GROWTH_MESSAGES.buyGear, { baseId, rarity, requestId }) as Promise<HubResponse>;

  let r = await buy("health-potion");
  assert.equal(r.ok, false, "too far from the market");

  await a.room.request(HUB_MESSAGES.travel, { npcId: "market-trader" });
  r = await buy("health-potion", 2);
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.progress.inventory["health-potion"], 2);
  assert.equal(r.progress.nexium, STARTING_NEXIUM - 50);

  r = await buy("health-potion", 11);
  assert.equal(r.ok, false, "more than 10 at once");
  r = await buy("greater-health-potion");
  assert.equal(r.ok, false, "greater potions need level 15");

  r = await buyGear("leather-cap");
  assert.ok(r.ok, JSON.stringify(r));
  const cap = r.progress.gear.find((g) => g.base === "leather-cap")!;
  assert.equal(cap.rarity, "common");
  assert.equal(cap.plus, 0);
  r = await buyGear("head-2");
  assert.equal(r.ok, false, "grade 2 needs level 4");
  r = await buyGear("leather-cap", "elite");
  assert.equal(r.ok, false, "Elite gear only drops");
  r = await buyGear("sword-1");
  assert.equal(r.ok, false, "weapons are sold by the class's trainer");

  // Equip needs ownership.
  r = (await a.room.request(HUB_MESSAGES.equip, { gearId: "g999" })) as HubResponse;
  assert.equal(r.ok, false);
  r = (await a.room.request(HUB_MESSAGES.equip, { gearId: cap.id })) as HubResponse;
  assert.ok(r.ok);
  assert.equal(r.progress.equipped.head, cap.id);

  // Spend down: the balance never goes below zero.
  for (const item of ["padded-jerkin", "travellers-boots", "copper-charm"]) await buyGear(item);
  let last: HubResponse = { ok: true, progress: mem.progress.get("ava")! };
  for (let i = 0; i < 20; i++) {
    last = await buy("mana-potion");
    if (!last.ok) break;
  }
  assert.equal(last.ok, false);
  assert.ok(mem.progress.get("ava")!.nexium >= 0);
  assert.ok(mem.progress.get("ava")!.nexium < 25);
  await a.room.leave();
});

test("Joining needs a valid token and an existing Legend", async () => {
  const anon = new Client(endpoint);
  await assert.rejects(anon.joinOrCreate("aetheria"));
  const stranger = new Client(endpoint);
  stranger.auth.token = "test:nobody";
  await assert.rejects(stranger.joinOrCreate("aetheria"));
  const forged = new Client(endpoint);
  forged.auth.token = "forged";
  await assert.rejects(forged.joinOrCreate("aetheria"));
});

test("Every NPC stands where a Legend can reach and talk to them", () => {
  const town = aetheriaTown();
  assert.equal(town.npcs.length, 7);
  for (const n of town.npcs) {
    const spot = visitSpot(town, n.id);
    assert.ok(spot, `${n.id}: has a clear spot to travel to`);
    assert.ok(isWalkable(town, spot.x, spot.z, 0.35), `${n.id}: a Legend fits there`);
    assert.ok(Math.hypot(spot.x - n.x, spot.z - n.z) < INTERACT_RADIUS - 0.5, `${n.id}: close enough to talk`);
    // And they can walk away again: at least one step in some direction is clear.
    const free = [0, 1, 2, 3, 4, 5, 6, 7].some((i) => isWalkable(town, spot.x + Math.cos(i) * 0.3, spot.z + Math.sin(i) * 0.3, 0.35));
    assert.ok(free, `${n.id}: not boxed in`);
  }
});

test("The camera stops in front of buildings but sees over low things", () => {
  const town = aetheriaTown();
  // From the plaza, looking north-east straight at the Swordmaster's Guild (a tall building ~9 m away).
  const guild = town.blockers.reduce((best, b) => (b.h > 5 && Math.hypot(b.x, b.z) < Math.hypot(best.x, best.z) ? b : best));
  const from = { x: 0, y: 1.25, z: 3 };
  const len = Math.hypot(guild.x - from.x, guild.z - from.z);
  const flat = { x: (guild.x - from.x) / len, y: 0, z: (guild.z - from.z) / len };
  const hit = clearDistance(town, from, flat, 30);
  assert.ok(hit < len, `blocked before the guild's centre (${hit} < ${len})`);
  // Looking steeply down from high above, nothing is in the way.
  assert.equal(clearDistance(town, { x: 0, y: 40, z: 3 }, { x: 0.3, y: 0.95, z: 0 }, 18), 18);
});

test("Magic: an existing Mage picks an affinity free (Mana Bolt converted and refunded), the Church teaches every class, light is seen by others, the skill bar saves", async () => {
  const d = await join("dara");
  const a = await join("eli"); // swordsman
  const choose = (element: string, requestId = rid()) =>
    d.room.request(MAGIC_MESSAGES.choose, { element, requestId }) as Promise<HubResponse>;

  const id = rid();
  let r = await choose("ice", id);
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(r.progress.magic?.affinities, ["ice"]);
  assert.ok(r.progress.skills.includes("frost-bolt") && !r.progress.skills.includes("mana-bolt"));
  assert.equal(r.progress.nexium, 1000 + SKILLS["mana-bolt"]!.price);
  assert.ok(skillBarOf(r.progress, "mage").includes("frost-bolt"));
  // The same request again changes nothing; a second affinity needs a mastered element.
  r = await choose("ice", id);
  assert.equal(r.ok && r.progress.nexium, 1000 + SKILLS["mana-bolt"]!.price);
  r = await choose("fire");
  assert.equal(r.ok, false);
  // A Swordsman has no affinity to choose.
  r = (await a.room.request(MAGIC_MESSAGES.choose, { element: "fire", requestId: rid() })) as HubResponse;
  assert.equal(r.ok, false);

  // Light needs Light Orb, learned from Lyanna at the Church: any class can.
  let light = (await a.room.request(HUB_MESSAGES.light, { on: true })) as { ok: boolean };
  assert.equal(light.ok, false);
  await a.room.request(HUB_MESSAGES.travel, { npcId: "lyanna" });
  await new Promise((res) => setTimeout(res, 50));
  r = (await a.room.request(HUB_MESSAGES.learn, { skillId: "light-orb", requestId: rid() })) as HubResponse;
  assert.ok(r.ok, JSON.stringify(r));
  r = (await a.room.request(HUB_MESSAGES.learn, { skillId: "mend", requestId: rid() })) as HubResponse;
  assert.ok(r.ok, JSON.stringify(r));
  light = (await a.room.request(HUB_MESSAGES.light, { on: true })) as { ok: boolean };
  assert.equal(light.ok, true);
  await waitFor(() => (presenceOf(d.room, a.room.sessionId) as unknown as { light: boolean } | undefined)?.light === true);

  // The skill bar: learned skills only, no repeats; potions are always allowed.
  const bar = (b: string[]) => a.room.request(GROWTH_MESSAGES.skillBar, { bar: b, requestId: rid() }) as Promise<HubResponse>;
  assert.equal((await bar(["whirlwind"])).ok, false);
  assert.equal((await bar(["mend", "mend"])).ok, false);
  r = await bar(["mend", "", "potion:hp", "light-orb"]);
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(r.progress.skillBar, ["mend", "", "potion:hp", "light-orb", "", "", "", ""]);
  // Learning a new skill puts it in the first free slot.
  await new Promise((res) => setTimeout(res, 2100)); // travel cooldown
  await a.room.request(HUB_MESSAGES.travel, { npcId: "kaelan" });
  await new Promise((res) => setTimeout(res, 50));
  r = (await a.room.request(HUB_MESSAGES.learn, { skillId: "rising-slash", requestId: rid() })) as HubResponse;
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.progress.skillBar?.[1], "rising-slash");
  await a.room.leave();
  await d.room.leave();
});
