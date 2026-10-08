// The wilds with real WebSocket players (in-memory store): the Forest Gate
// and travel tickets, Legends fighting Legends (new-player and spawn
// protection, friends), karma and bounties (canon), falling and the pouch,
// combat logging, the Enforcers' Bureau and the guards, the dragon landing
// and its fire, and monsters levelling Legends.
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import {
  BOUNTY,
  DEATH_DROP,
  DEFAULT_APPEARANCE,
  DRAGON_TUNING,
  DUNGEON_MESSAGES,
  FIRE_TUNING,
  GROWTH_MESSAGES,
  HUB_MESSAGES,
  KARMA,
  LANDING_AT,
  PVP_RULES,
  WILDS_MESSAGES,
  WORLD_MESSAGES,
  aetheriaTown,
  bountyFor,
  defaultProgress,
  redemptionFee,
  wildsLayout,
  type BoardResponse,
  type ChatLine,
  type ClassId,
  type CombatEvent,
  type FellInWilds,
  type GateResponse,
  type HubResponse,
  type PvpBlockedMessage,
  type RedeemResponse,
  type StandingMessage,
  type WelcomeMessage,
  type WildsWelcome,
  type WorldEvent,
} from "@eternal-nexus/shared";
import { FireField } from "./wilds/fire";
import { memoryServices } from "./memoryStore";
import type { WildsRoom } from "./rooms/WildsRoom";
import type { AetheriaRoom } from "./rooms/AetheriaRoom";
import { makeServer } from "./server";
import { setServices } from "./services";
import { sky } from "./world/sky";
import { WorldEvents, resetWorldEvents, worldEvents } from "./world/events";

const PORT = 25693;
const mem = memoryServices();
setServices(mem);
sky().forceNight = false;
resetWorldEvents(new WorldEvents());
const server = makeServer();
const town = aetheriaTown();

before(() => server.listen(PORT));
after(() => {
  worldEvents().stop();
  return server.gracefullyShutdown(false);
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check: () => boolean, ms = 5000, what = "condition") {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}

function legend(uid: string, name: string, classId: ClassId, level: number, nexium = 100) {
  mem.legends.set(uid, { name, classId, appearance: DEFAULT_APPEARANCE });
  const progress = defaultProgress();
  Object.assign(progress.stats, { hp: 30, defense: 10, strength: 30, intelligence: 30, luck: 10 });
  mem.progress.set(uid, { ...progress, level, nexium, grants: { initialSpawn: true, levelGrant: true } });
}

function clientFor(uid: string) {
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  return c;
}

/** A player in the wilds, with everything they were sent. */
interface Wild {
  uid: string;
  room: Room;
  welcome: WildsWelcome;
  events: CombatEvent[];
  lines: ChatLine[];
  blocked: string[];
  standing: StandingMessage[];
  fell: FellInWilds | null;
  world: WorldEvent[];
}

function listenWild(uid: string, room: Room): Omit<Wild, "welcome"> {
  const w: Omit<Wild, "welcome"> = { uid, room, events: [], lines: [], blocked: [], standing: [], fell: null, world: [] };
  room.onMessage(DUNGEON_MESSAGES.fx, (batch: CombatEvent[]) => w.events.push(...batch));
  room.onMessage("chatLine", (l: ChatLine) => w.lines.push(l));
  room.onMessage(WILDS_MESSAGES.blocked, (m: PvpBlockedMessage) => w.blocked.push(m.text));
  room.onMessage(WILDS_MESSAGES.standing, (m: StandingMessage) => w.standing.push(m));
  room.onMessage(WILDS_MESSAGES.fell, (m: FellInWilds) => (w.fell = m));
  room.onMessage(WORLD_MESSAGES.event, (e: WorldEvent) => w.world.push(e));
  for (const t of [DUNGEON_MESSAGES.cooldown, DUNGEON_MESSAGES.snap, GROWTH_MESSAGES.progress, WORLD_MESSAGES.now, "sky:state", "social:state", "social:notice"])
    room.onMessage(t, () => {});
  room.onMessage("*", () => {});
  return w;
}

/** Into the capital, standing at the Forest Gate (their saved spot). */
async function atForestGate(uid: string) {
  const { stand } = town.forestGate;
  mem.whereabouts.set(uid, { zone: "aetheria", leftBy: null, spots: { aetheria: { x: stand.x, z: stand.z, rotY: 0, at: Date.now() } }, updatedAt: Date.now() });
  const room = await clientFor(uid).joinOrCreate("aetheria");
  room.onMessage("*", () => {});
  const welcome = (await room.request(HUB_MESSAGES.hello)) as WelcomeMessage;
  return { room, welcome };
}

/** Capital → Forest Gate → the Old Forest. */
async function intoForest(uid: string): Promise<Wild> {
  const cap = await atForestGate(uid);
  const res = (await cap.room.request(WILDS_MESSAGES.gate, { gateId: "forest" })) as GateResponse;
  assert.ok(res.ok, `gate: ${JSON.stringify(res)}`);
  await cap.room.leave();
  const room = await clientFor(uid).joinOrCreate("wilds", { zone: "forest", ticket: res.ticket });
  const w = listenWild(uid, room) as Wild;
  w.welcome = (await room.request(DUNGEON_MESSAGES.hello)) as WildsWelcome;
  return w;
}

const local = (w: Wild) => matchMaker.getLocalRoomById(w.room.roomId) as unknown as WildsRoom;
const body = (w: Wild) => local(w).sim.players.get(w.welcome.playerId)!;

/** Clears monsters away and stands the Legends side by side at a quiet spot, unshielded (everyone else well away). */
function arena(...ws: Wild[]) {
  const sim = local(ws[0]!).sim;
  sim.monsters.clear();
  const ids = new Set(ws.map((w) => w.welcome.playerId));
  let k = 0;
  for (const p of sim.players.values()) {
    if (ids.has(p.id)) continue;
    p.x = 40 + (k++ % 8) * 4;
    p.z = 30;
  }
  ws.forEach((w, i) => {
    const p = body(w);
    p.x = -60 + i * 1.2;
    p.z = 0;
    p.shieldUntil = 0;
  });
}

/** `a` swings at `b` until `until` holds (or it times out). */
async function hit(a: Wild, b: Wild, until: () => boolean, ms = 6000) {
  const start = Date.now();
  while (!until()) {
    if (Date.now() - start > ms) throw new Error(`${a.uid} never managed it on ${b.uid} (${JSON.stringify({ a: [body(a).x, body(a).z, body(a).alive], b: [body(b).x, body(b).z, body(b).alive, body(b).hp, body(b).shieldUntil], t: local(a).sim.time, blocked: a.blocked })})`);
    const pa = body(a);
    const pb = body(b);
    a.room.send(DUNGEON_MESSAGES.attack, { aim: Math.atan2(pb.x - pa.x, pb.z - pa.z) });
    await sleep(120);
  }
}

test("Through the Forest Gate with a ticket, and back to the gate in the capital", async () => {
  legend("g1", "Gatewright", "swordsman", 4);
  // Too far from the gate: no ticket.
  const far = await clientFor("g1").joinOrCreate("aetheria");
  far.onMessage("*", () => {});
  await far.request(HUB_MESSAGES.hello);
  const refused = (await far.request(WILDS_MESSAGES.gate, { gateId: "forest" })) as GateResponse;
  assert.equal(refused.ok, false);
  await far.leave();
  // No ticket, or someone else's: the wilds won't let them in.
  await assert.rejects(clientFor("g1").joinOrCreate("wilds", { zone: "forest", ticket: "made-up" }));

  const cap = await atForestGate("g1");
  const res = (await cap.room.request(WILDS_MESSAGES.gate, { gateId: "forest" })) as GateResponse;
  assert.ok(res.ok);
  await cap.room.leave();
  legend("g2", "Tagalong", "mage", 4);
  await assert.rejects(clientFor("g2").joinOrCreate("wilds", { zone: "forest", ticket: res.ticket }), "a ticket is made out to one Legend");
  await assert.rejects(clientFor("g1").joinOrCreate("wilds", { zone: "plains", ticket: res.ticket }), "and to one zone");
  const room = await clientFor("g1").joinOrCreate("wilds", { zone: "forest", ticket: res.ticket });
  const w = listenWild("g1", room) as Wild;
  w.welcome = (await room.request(DUNGEON_MESSAGES.hello)) as WildsWelcome;
  assert.equal(w.welcome.zone, "forest");
  const gate = wildsLayout("forest").gates.find((g) => g.to === "aetheria")!;
  assert.ok(Math.hypot(w.welcome.spot.x - gate.stand.x, w.welcome.spot.z - gate.stand.z) < 6, "they arrive at the forest's gate from the capital");
  assert.ok(body(w).shieldUntil > local(w).sim.time, "spawn protection on arrival");
  assert.deepEqual(mem.whereabouts.get("g1")?.zone, "forest");
  // Used tickets don't work twice.
  await assert.rejects(clientFor("g1").joinOrCreate("wilds", { zone: "forest", ticket: res.ticket }));

  // The far gate (to the plains) needs walking to.
  const toPlains = (await room.request(WILDS_MESSAGES.gate, { gateId: "to-plains" })) as GateResponse;
  assert.equal(toPlains.ok, false);
  // Carrying a little Nexium, back through the gate: it's banked and they arrive at the capital's Forest Gate.
  const p = body(w);
  p.uncollected = 37;
  p.x = gate.stand.x;
  p.z = gate.stand.z;
  const before = mem.progress.get("g1")!.nexium;
  const back = (await room.request(WILDS_MESSAGES.gate, { gateId: gate.id })) as GateResponse;
  assert.ok(back.ok && back.to === "aetheria");
  assert.equal(mem.progress.get("g1")!.nexium, before + 37, "carried Nexium banked at the gate");
  await room.leave();
  const home = await clientFor("g1").joinOrCreate("aetheria");
  home.onMessage("*", () => {});
  const welcome = (await home.request(HUB_MESSAGES.hello)) as WelcomeMessage;
  assert.equal(welcome.arrival, "forestGate");
  assert.ok(Math.hypot(welcome.x - town.forestGate.stand.x, welcome.z - town.forestGate.stand.z) < 2);
  await home.leave();
});

test("New players and the just-arrived can't be fought; friends can't hurt each other; the rest is PvP at reduced damage", async () => {
  legend("p1", "Ironvale", "swordsman", 14);
  legend("p2", "Quillon", "swordsman", 14);
  legend("p3", "Sproutling", "swordsman", 3);
  legend("p4", "Hearthmate", "swordsman", 14);
  mem.friends.set("p1", { friends: [{ uid: "p4", name: "Hearthmate", at: 1 }], incoming: [], outgoing: [] });
  mem.friends.set("p4", { friends: [{ uid: "p1", name: "Ironvale", at: 1 }], incoming: [], outgoing: [] });
  const a = await intoForest("p1");
  const b = await intoForest("p2");
  const n = await intoForest("p3");
  const f = await intoForest("p4");
  assert.equal(new Set([a, b, n, f].map((w) => w.room.roomId)).size, 1, "one copy of the forest");
  arena(a, b, n, f);

  // A newcomer can't attack, and can't be attacked.
  const nHp = body(n).hp;
  body(b).x = body(n).x + 1.1;
  body(a).x = body(n).x - 1.1;
  await hit(n, b, () => n.blocked.length > 0);
  assert.match(n.blocked[0]!, /level/i);
  await hit(a, n, () => a.blocked.length > 0);
  assert.equal(body(n).hp, nHp, "the newcomer took nothing");
  assert.ok(a.events.some((e) => e.t === "nullify"), "the blow is shown as nullified");

  // Spawn protection: shielded Legends can't be hurt (until they attack).
  arena(a, b);
  local(a).sim.shield(body(b));
  a.blocked.length = 0;
  const bHp = body(b).hp;
  await sleep(2600); // the blocked-message throttle
  await hit(a, b, () => a.blocked.length > 0);
  assert.equal(body(b).hp, bHp);

  // Friends: never (their blows pass them by).
  arena(a, f);
  const fHp = body(f).hp;
  for (let i = 0; i < 10; i++) {
    a.room.send(DUNGEON_MESSAGES.attack, { aim: Math.atan2(body(f).x - body(a).x, body(f).z - body(a).z) });
    await sleep(120);
  }
  assert.equal(body(f).hp, fHp);

  // Otherwise: real damage, at the PvP share.
  arena(a, b);
  await hit(a, b, () => body(b).hp < bHp);
  assert.ok(bHp - body(b).hp > 0);
  for (const w of [a, b, n, f]) await w.room.leave();
});

test("An unprovoked kill posts a bounty (canon); the victim drops part of what they carried and wakes in the capital; collecting a bounty pays", async () => {
  legend("k1", "Grimhollow", "swordsman", 14);
  legend("k2", "Wrenfield", "mage", 14);
  legend("k3", "Ashmantle", "swordsman", 14);
  const killer = await intoForest("k1");
  const victim = await intoForest("k2");
  const hunter = await intoForest("k3");
  arena(killer, victim, hunter);
  const v = body(victim);
  v.uncollected = 100;
  v.hp = 3;
  const victimBank = mem.progress.get("k2")!.nexium;
  await hit(killer, victim, () => !v.alive);
  await waitFor(() => victim.fell !== null, 5000, "the fall notice");
  assert.equal(victim.fell!.droppedNexium, Math.floor(100 * DEATH_DROP.nexiumShare));
  await waitFor(() => mem.progress.get("k2")!.nexium === victimBank + 100 - victim.fell!.droppedNexium, 3000, "the rest banked");
  assert.equal(mem.whereabouts.get("k2")?.leftBy, "fell");
  // A pouch lies where they fell, for anyone to pick up (the killer, standing on it, has it at once).
  await waitFor(() => killer.events.some((e) => e.t === "pickup") || local(killer).state.pouches.size === 1, 2000, "the pouch");
  if (killer.events.some((e) => e.t === "pickup")) assert.ok(body(killer).uncollected >= victim.fell!.droppedNexium);

  await waitFor(() => (mem.progress.get("k1")!.bounty?.amount ?? 0) > 0, 3000, "the bounty");
  const kp = mem.progress.get("k1")!;
  assert.equal(kp.bounty!.amount, bountyFor(1));
  assert.equal(kp.karma, KARMA.unprovokedKill);
  await waitFor(() => killer.standing.length > 0 && hunter.lines.some((l) => /bounty/i.test(l.text)), 3000, "the bounty announced");
  await waitFor(() => (local(killer).state.legends.get(killer.welcome.playerId)?.bounty ?? 0) > 0, 2000, "the mark above their name");

  // Collecting it is sanctioned: the hunter gets the bounty and karma.
  const hunterBank = mem.progress.get("k3")!.nexium;
  const k = body(killer);
  k.hp = 3;
  body(hunter).x = k.x + 1.1;
  body(hunter).z = k.z;
  await hit(hunter, killer, () => !k.alive);
  await waitFor(() => mem.progress.get("k3")!.nexium >= hunterBank + bountyFor(1), 3000, "the bounty paid");
  assert.equal(mem.progress.get("k3")!.karma, KARMA.bountyKill);
  assert.equal(mem.progress.get("k3")!.bounty, undefined, "no bounty for the hunter");
  assert.equal(mem.progress.get("k1")!.bounty, undefined, "the bounty is gone once claimed");
  for (const w of [killer, victim, hunter]) await w.room.leave();
});

test("Self-defence carries no penalty", async () => {
  legend("s1", "Bristlecone", "swordsman", 14);
  legend("s2", "Larkspur", "swordsman", 14);
  const a = await intoForest("s1");
  const b = await intoForest("s2");
  arena(a, b);
  // b strikes first; a fights back and wins.
  await hit(b, a, () => body(a).hp < body(a).maxHp);
  body(b).hp = 3;
  await hit(a, b, () => !body(b).alive);
  await sleep(500);
  assert.equal(mem.progress.get("s1")!.bounty, undefined);
  assert.equal(mem.progress.get("s1")!.karma ?? 0, 0);
  for (const w of [a, b]) await w.room.leave();
});

test("Disconnecting mid-fight leaves the body standing, defenceless, for a few seconds", async () => {
  legend("c1", "Thornquist", "swordsman", 14);
  legend("c2", "Mossgrave", "swordsman", 14);
  const a = await intoForest("c1");
  const b = await intoForest("c2");
  arena(a, b);
  await hit(a, b, () => body(b).hp < body(b).maxHp);
  const id = b.welcome.playerId;
  const room = local(a);
  // b drops (not a clean leave).
  b.room.connection.close();
  await waitFor(() => room.state.legends.get(id)?.defenceless === true, 3000, "defenceless");
  assert.equal(room.sim.players.get(id)?.away, false, "still in the world");
  // Still hittable while defenceless.
  const hp = room.sim.players.get(id)!.hp;
  await hit(a, b, () => room.sim.players.get(id)!.hp < hp);
  await waitFor(() => room.sim.players.get(id)?.away === true || !room.sim.players.has(id), (PVP_RULES.logoutLinger + 3) * 1000, "vanishing");
  // A quiet drop (no fight) vanishes at once.
  legend("c3", "Fernhallow", "mage", 6);
  const q = await intoForest("c3");
  const qid = q.welcome.playerId;
  q.room.connection.close();
  await waitFor(() => local(a).sim.players.get(qid)?.away === true, 3000, "away at once");
  assert.notEqual(local(a).state.legends.get(qid)?.defenceless, true);
  await a.room.leave();
});

test("Bounty Legends: refused service in the capital, detained if they linger, cleared by the Redemption Fee at the Enforcers' Bureau", async () => {
  legend("b1", "Vexmoor", "swordsman", 14, 5000);
  const now = Date.now();
  mem.progress.set("b1", { ...mem.progress.get("b1")!, karma: -150, bounty: { amount: 300, kills: 2, since: now, lastKillAt: now } });
  const { stand } = town.bureau;
  mem.whereabouts.set("b1", { zone: "aetheria", leftBy: null, spots: { aetheria: { x: stand.x, z: stand.z, rotY: 0, at: now } }, updatedAt: now });
  const room = await clientFor("b1").joinOrCreate("aetheria");
  const standing: StandingMessage[] = [];
  room.onMessage(WILDS_MESSAGES.standing, (m: StandingMessage) => standing.push(m));
  room.onMessage("*", () => {});
  await room.request(HUB_MESSAGES.hello);
  const live = matchMaker.getLocalRoomById(room.roomId) as unknown as AetheriaRoom;
  await waitFor(() => (live.state.legends.get(room.sessionId)?.bounty ?? 0) > 0, 2000, "the mark");

  // Denizens refuse them (here: the market, from the bureau, by travel).
  const trader = town.npcs.find((n) => n.id === "market-trader")!;
  await room.request(HUB_MESSAGES.travel, { npcId: trader.id });
  const buy = (await room.request(HUB_MESSAGES.buy, { itemId: "health-potion", quantity: 1, requestId: "req-bounty-buy-1" })) as HubResponse;
  assert.equal(buy.ok, false);
  assert.match((buy as { error: string }).error, /bounty/i);

  // The board lists them, and what they'd pay.
  const board = (await room.request(WILDS_MESSAGES.board)) as BoardResponse;
  assert.ok(board.ok && board.bounties.some((b) => b.name === "Vexmoor"));
  assert.ok(board.ok && board.mine && board.mine.fee === redemptionFee(board.mine.amount));

  // Lingering: the guards march them to the Bureau.
  const s = (live as unknown as { sessions: Map<string, { wantedSince: number | null }> }).sessions.get(room.sessionId)!;
  s.wantedSince = Date.now() - BOUNTY.lingerSeconds * 1000 - 1;
  await waitFor(() => standing.some((m) => /guard/i.test(m.note ?? "")), 7000, "detained");
  const p = live.state.legends.get(room.sessionId)!;
  assert.ok(Math.hypot(p.x - stand.x, p.z - stand.z) < 0.01);

  // The fee, at the Bureau.
  const before = mem.progress.get("b1")!.nexium;
  const paid = (await room.request(WILDS_MESSAGES.redeem)) as RedeemResponse;
  assert.ok(paid.ok, JSON.stringify(paid));
  assert.equal(mem.progress.get("b1")!.bounty, undefined);
  assert.equal(mem.progress.get("b1")!.nexium, before - paid.paid);
  assert.equal(mem.progress.get("b1")!.karma, -150, "karma isn't restored by the fee (canon)");
  await waitFor(() => live.state.legends.get(room.sessionId)?.bounty === 0, 2000, "mark lifted");
  await room.request(HUB_MESSAGES.travel, { npcId: trader.id });
  await sleep(2100);
  const again = (await room.request(HUB_MESSAGES.buy, { itemId: "health-potion", quantity: 1, requestId: "req-bounty-buy-2" })) as HubResponse;
  assert.ok(again.ok, JSON.stringify(again));
  await room.leave();
});

test("Monsters give XP, Nexium and loot through the usual systems; deeper is higher level", async () => {
  legend("m1", "Hollowbrook", "swordsman", 2);
  const w = await intoForest("m1");
  const sim = local(w).sim;
  arena(w);
  const p = body(w);
  const m = sim.spawnWild("moss-slime", p.x + 1.2, p.z, 1, null, 0);
  m.hp = 1;
  while (sim.monsters.has(m.id) && m.hp > 0) {
    w.room.send(DUNGEON_MESSAGES.attack, { aim: Math.atan2(m.x - p.x, m.z - p.z) });
    await sleep(150);
  }
  await waitFor(() => w.events.some((e) => e.t === "xp"), 2000, "xp");
  assert.ok(p.uncollected > 0, "Nexium carried");
  const levels = wildsLayout("forest").camps.map((c) => ({ x: c.x, level: c.level }));
  const near = levels.filter((c) => c.x < -40).map((c) => c.level);
  const deep = levels.filter((c) => c.x > 40).map((c) => c.level);
  assert.ok(Math.max(...near) < Math.max(...deep), "levels rise with distance from the capital");
  await w.room.leave();
  // XP saved as they left.
  await waitFor(() => (mem.progress.get("m1")!.xp ?? 0) > 0, 3000, "xp saved");
});

test("The dragon flies over every zone at once; a landing brings a world boss to the plains, with fire that burns and hurts", async () => {
  legend("d1", "Skyreach", "swordsman", 20);
  const cap = await clientFor("d1").joinOrCreate("aetheria");
  const capWorld: WorldEvent[] = [];
  cap.onMessage(WORLD_MESSAGES.event, (e: WorldEvent) => capWorld.push(e));
  cap.onMessage("*", () => {});
  await cap.request(HUB_MESSAGES.hello);
  legend("d2", "Emberline", "mage", 20);
  const w = await intoForest("d2");
  const f = worldEvents().launch("flyover");
  assert.ok(f);
  await waitFor(() => capWorld.some((e) => e.kind === "dragon") && w.world.some((e) => e.kind === "dragon"), 3000, "the flight everywhere");
  assert.equal(worldEvents().launch("flyover"), null, "one dragon at a time");

  // A landing, fast-forwarded: the plains copy brings the dragon down and the ground catches.
  worldEvents().flight = null;
  const flight = { id: "dragon-test", kind: "landing" as const, startAt: Date.now() - LANDING_AT * 1000 + 300, seed: 7 };
  worldEvents().landed = { id: flight.id, until: Date.now() + DRAGON_TUNING.stayMinutes * 60_000 };
  const plains = await matchMaker.createRoom("wilds", { zone: "plains" });
  const pr = matchMaker.getLocalRoomById(plains.roomId) as unknown as WildsRoom;
  (pr as unknown as { plan(f: unknown): void }).plan(flight);
  await waitFor(() => pr.sim.dragonId !== null, 3000, "the landing");
  const dragon = pr.sim.monsters.get(pr.sim.dragonId!)!;
  assert.equal(dragon.kind, "sky-tyrant");
  assert.ok(pr.fire.burning.size > 0, "the landing sets the grass alight");
  await waitFor(() => w.lines.some((l) => /landed/i.test(l.text)), 3000, "announced in every zone");

  // Burning ground hurts (the room must have a ready Legend to tick: use the forest copy's).
  const fire = new FireField(wildsLayout("plains"), () => 0.5);
  const L = wildsLayout("plains").landing!;
  assert.ok(fire.ignite(L.x, L.z, 6) > 0);
  // Rain burns it out faster than dry weather.
  const dry = new FireField(wildsLayout("plains"), () => 0.99);
  const wet = new FireField(wildsLayout("plains"), () => 0.99);
  dry.ignite(L.x, L.z, 6);
  wet.ignite(L.x, L.z, 6);
  for (let i = 0; i < 40; i++) {
    dry.step(FIRE_TUNING.tick, "clear", 0);
    wet.step(FIRE_TUNING.tick, "rain", 0);
  }
  assert.ok(wet.burning.size < dry.burning.size, `rain puts fires out faster (${wet.burning.size} vs ${dry.burning.size})`);
  assert.ok(wet.scorched.size > 0, "burnt ground stays scorched");
  // Scorch grows back slowly.
  const scorched = [...dry.scorched][0];
  for (let i = 0; i < (FIRE_TUNING.regrowMinutes * 60) / FIRE_TUNING.tick + 400; i++) dry.step(FIRE_TUNING.tick, "rain", 0);
  assert.ok(scorched === undefined || !dry.scorched.has(scorched), "it recovers");

  // Standing in flames in the forest hurts.
  const ff = local(w);
  arena(w);
  const p = body(w);
  ff.fire.ignite(p.x, p.z, 4);
  const hp = p.hp;
  await waitFor(() => p.hp < hp, 6000, "burning ground damage");

  // Slain: every zone hears, and the landing is over.
  dragon.hp = 0;
  worldEvents().end(flight.id, true, "Skyreach");
  await waitFor(() => capWorld.some((e) => e.kind === "dragonEnd"), 2000, "dragonEnd");
  await w.room.leave();
  await cap.leave();
});

test("A landed dragon flies off when its stay is over, even with no plains open; the landing is announced once", () => {
  let now = 1_000_000;
  const w = new WorldEvents(() => now, () => 0.5);
  const ends: WorldEvent[] = [];
  w.listeners.add((e) => e.kind === "dragonEnd" && ends.push(e));
  const lines: string[] = [];
  w.announcers.add((t) => lines.push(t));
  const f = w.launch("landing");
  assert.ok(f && w.landed);
  assert.equal(w.launch("landing"), null, "one dragon down at a time");
  w.announceOnce(`${f.id}:landed`, "landed");
  w.announceOnce(`${f.id}:landed`, "landed");
  assert.deepEqual(lines, ["landed"]);
  now = w.landed.until + 1;
  assert.deepEqual(w.current(), []);
  assert.equal(w.landed, null);
  assert.equal(ends.length, 1);
  assert.ok(w.launch("landing"), "a new landing can come down");
});
