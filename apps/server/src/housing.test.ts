// Player housing with real WebSocket players (in-memory store): the price
// list and catalogue, buying and loading at plots in the capital and the
// wilds, walls, interiors and access (locked, friends, public, invites,
// removing a visitor), upgrading with credit, registering a wilds house in
// the capital, the plot freed on leaving, copies with free plots, and raids
// that batter wilds houses (never destroying them) and repairs.
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import {
  DEFAULT_APPEARANCE,
  DUNGEON_MESSAGES,
  HOUSES,
  HOUSE_IDS,
  HOUSE_LIST,
  HOUSE_MESSAGES,
  HOUSE_PRICES,
  HOUSING_RULES,
  HUB_MESSAGES,
  WILDS_MESSAGES,
  aetheriaTown,
  defaultProgress,
  houseDoor,
  housePrice,
  housesForSale,
  interiorLayout,
  interiorOrigin,
  interiorWalkable,
  registrationFee,
  repairPerPoint,
  upgradeCredit,
  wildsLayout,
  type ClassId,
  type CopiesResponse,
  type GateResponse,
  type HouseMoveResponse,
  type HouseNoteResponse,
  type HouseNotice,
  type HouseResponse,
  type MoveCopyResponse,
  type Plot,
  type WildsWelcome,
} from "@eternal-nexus/shared";
import { memoryServices } from "./memoryStore";
import type { AetheriaRoom } from "./rooms/AetheriaRoom";
import type { WildsRoom } from "./rooms/WildsRoom";
import { makeServer } from "./server";
import { setServices } from "./services";
import { sky } from "./world/sky";
import { WorldEvents, resetWorldEvents, worldEvents } from "./world/events";
import { buyHouseRule, damageHouseRule, registerHouseRule, repairHouseRule, upgradeHouseRule } from "./economy/housing";
import { copies } from "./housing/registry";
import { resetMoveTracker } from "./movement";

const PORT = 25700;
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
let n = 0;
const rid = () => `req-${Date.now()}-${++n}`;

function legend(uid: string, name: string, classId: ClassId = "swordsman", nexium = 50_000, level = 8) {
  mem.legends.set(uid, { name, classId, appearance: DEFAULT_APPEARANCE });
  const progress = defaultProgress();
  mem.progress.set(uid, { ...progress, level, nexium, grants: { initialSpawn: true, levelGrant: true } });
}
const progressOf = (uid: string) => mem.progress.get(uid)!;

function clientFor(uid: string) {
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  return c;
}

interface Cap {
  uid: string;
  room: Room;
  notices: HouseNotice[];
}

/** Into the capital, standing at a spot (their saved one). */
async function capital(uid: string, at: { x: number; z: number }, join?: { roomId?: string; plot?: string }): Promise<Cap> {
  mem.whereabouts.set(uid, { zone: "aetheria", leftBy: null, spots: { aetheria: { x: at.x, z: at.z, rotY: 0, at: Date.now() } }, updatedAt: Date.now() });
  const c = clientFor(uid);
  const room = join?.roomId ? await c.joinById(join.roomId, join.plot ? { plot: join.plot } : {}) : await c.joinOrCreate("aetheria");
  const notices: HouseNotice[] = [];
  room.onMessage(HOUSE_MESSAGES.notice, (m: HouseNotice) => notices.push(m));
  room.onMessage("*", () => {});
  await room.request(HUB_MESSAGES.hello);
  return { uid, room, notices };
}

const capRoom = (c: Cap) => matchMaker.getLocalRoomById(c.room.roomId) as unknown as AetheriaRoom;
const presence = (c: Cap) => capRoom(c).state.legends.get(c.room.sessionId)!;
/** Puts a Legend somewhere (as if they'd walked there). */
function standAt(c: Cap, x: number, z: number) {
  const p = presence(c);
  p.x = x;
  p.z = z;
  resetMoveTracker((capRoom(c) as unknown as { sessions: Map<string, Parameters<typeof resetMoveTracker>[0]> }).sessions.get(c.room.sessionId)!);
}
const req = <T>(c: { room: Room }, type: string, body: unknown = {}) => c.room.request(type, body) as Promise<T>;
const plotById = (id: string): Plot => town.plots.find((p) => p.id === id)!;

/* ---------- The price list and the catalogue ---------- */

test("Twenty houses, small to castle: prices climb, the wilds sell the first ten for less, bigger houses have more rooms", () => {
  assert.equal(HOUSE_IDS.length, 20);
  assert.equal(HOUSE_LIST[0]!.id, "hut");
  assert.equal(HOUSE_LIST[19]!.id, "castle");
  assert.ok(HOUSE_PRICES.hut.capital >= 800 && HOUSE_PRICES.hut.capital <= 1500, "about 1,000 for the smallest");
  assert.ok(HOUSE_PRICES.castle.capital >= 80_000 && HOUSE_PRICES.castle.capital <= 120_000, "about 100,000 for the castle");
  for (let i = 1; i < HOUSE_LIST.length; i++) {
    const [a, b] = [HOUSE_LIST[i - 1]!, HOUSE_LIST[i]!];
    assert.ok(HOUSE_PRICES[b.id].capital > HOUSE_PRICES[a.id].capital, `${b.id} dearer than ${a.id}`);
    assert.ok(b.rooms >= a.rooms, `${b.id} has at least ${a.id}'s rooms`);
  }
  assert.ok(HOUSES.castle.rooms > HOUSES.hut.rooms + 8);
  assert.equal(housesForSale("aetheria").length, 20);
  assert.deepEqual(
    housesForSale("forest").map((h) => h.id),
    HOUSE_IDS.slice(0, 10),
  );
  assert.deepEqual(housesForSale("plains").length, 10);
  for (const h of housesForSale("forest")) assert.ok(housePrice(h.id, "wilds")! < housePrice(h.id, "capital")!, `${h.id} cheaper in the wilds`);
  // Plots: 30 in the capital's Hearthward, 30 across the forest and plains.
  assert.equal(town.plots.length, 30);
  assert.equal(wildsLayout("forest").plots.length + wildsLayout("plains").plots.length, 30);
});

test("Every room of every house can be walked to from the front door", () => {
  for (const id of HOUSE_IDS) {
    const L = interiorLayout(id);
    assert.equal(L.rooms.length, HOUSES[id].rooms);
    assert.ok(interiorWalkable(L, L.entry.x, L.entry.z, 0.35), `${id}: the entry is clear`);
    // Flood fill on a 0.25 m grid from the entry.
    const step = 0.25;
    const key = (x: number, z: number) => `${Math.round(x / step)},${Math.round(z / step)}`;
    const seen = new Set<string>([key(L.entry.x, L.entry.z)]);
    const queue = [[L.entry.x, L.entry.z] as [number, number]];
    const reached = new Set<number>();
    while (queue.length) {
      const [x, z] = queue.pop()!;
      const r = L.rooms.findIndex((room) => x >= room.x0 && x <= room.x1 && z >= room.z0 && z <= room.z1);
      if (r >= 0) reached.add(r);
      for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]] as const) {
        const nx = x + dx;
        const nz = z + dz;
        const k = key(nx, nz);
        if (seen.has(k) || !interiorWalkable(L, nx, nz, 0.35)) continue;
        seen.add(k);
        queue.push([nx, nz]);
      }
    }
    assert.equal(reached.size, L.rooms.length, `${id}: every room reachable`);
  }
});

test("The model bundles hold every model the houses and their insides are built from", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const names = (file: string) => {
    const buf = readFileSync(path.join(here, "../../web/public/models", file));
    const len = buf.readUInt32LE(12);
    const json = JSON.parse(buf.subarray(20, 20 + len).toString("utf8")) as { nodes: Array<{ name?: string }> };
    return new Set(json.nodes.map((nd) => nd.name).filter(Boolean));
  };
  const outside = names("houses.glb");
  for (const h of HOUSE_LIST) for (const piece of h.pieces) assert.ok(outside.has(piece.model), `houses.glb has ${piece.model} (${h.id})`);
  assert.ok(outside.has("building_dirt"), "and the empty lot");
  const inside = names("interiors.glb");
  for (const id of HOUSE_IDS) for (const f of interiorLayout(id).furniture) assert.ok(inside.has(f.model), `interiors.glb has ${f.model} (${id})`);
});

/* ---------- The rules ---------- */

test("Buying, upgrading with credit, registering and repairing charge exactly the listed prices", () => {
  const p = { ...defaultProgress(), nexium: 200_000 };
  const bought = buyHouseRule(p, "lodge", "forest", 1);
  assert.ok(bought.ok);
  assert.equal(bought.progress.nexium, 200_000 - HOUSE_PRICES.lodge.wilds);
  assert.equal(bought.progress.house?.registered, "wilds");
  assert.equal(bought.entry?.kind, "house");
  assert.equal(buyHouseRule(bought.progress, "hut", "forest", 1).ok, false, "one house per Legend");
  assert.equal(buyHouseRule(p, "castle", "plains", 1).ok, false, "castles are only sold in the capital");
  assert.equal(buyHouseRule({ ...p, nexium: 500 }, "hut", "aetheria", 1).ok, false, "Nexium is checked");

  // Register in the capital: the difference between its two prices.
  const reg = registerHouseRule(bought.progress);
  assert.ok(reg.ok);
  assert.equal(bought.progress.nexium - reg.progress.nexium, registrationFee("lodge"));
  assert.equal(reg.progress.house?.registered, "capital");
  assert.equal(registerHouseRule(reg.progress).ok, false, "already registered");

  // Upgrade: the new price less half the old house's value where it's registered.
  const up = upgradeHouseRule(reg.progress, "manor", "aetheria");
  assert.ok(up.ok);
  assert.equal(reg.progress.nexium - up.progress.nexium, HOUSE_PRICES.manor.capital - upgradeCredit("lodge", "capital"));
  assert.equal(upgradeCredit("lodge", "capital"), Math.floor(HOUSE_PRICES.lodge.capital * HOUSING_RULES.upgradeCredit));
  assert.equal(upgradeHouseRule(up.progress, "hut", "aetheria").ok, false, "only to a bigger house");

  // Raids never take a house below the floor; repairs cost per point restored.
  const battered = damageHouseRule(up.progress, 500);
  assert.ok(battered.ok);
  assert.equal(battered.progress.house?.condition, HOUSING_RULES.minCondition);
  const fixed = repairHouseRule(battered.progress);
  assert.ok(fixed.ok);
  assert.equal(fixed.progress.house?.condition, 100);
  assert.equal(battered.progress.nexium - fixed.progress.nexium, (100 - HOUSING_RULES.minCondition) * repairPerPoint("manor"));
  assert.equal(repairHouseRule(fixed.progress).ok, false, "nothing to repair");
});

/* ---------- The capital ---------- */

test("Buy at a plot's sign, walls go up, visitors need the owner's leave, removed visitors stay out, leaving frees the plot", async () => {
  legend("h-own", "Hearthkeeper");
  legend("h-vis", "Wanderer");
  legend("h-pal", "Oldfriend");
  // Friends: Hearthkeeper and Oldfriend.
  mem.friends.set("h-own", { friends: [{ uid: "h-pal", name: "Oldfriend", at: 1 }], incoming: [], outgoing: [] });
  mem.friends.set("h-pal", { friends: [{ uid: "h-own", name: "Hearthkeeper", at: 1 }], incoming: [], outgoing: [] });
  const plot = plotById("a-01");
  const owner = await capital("h-own", plot.sign);
  const visitor = await capital("h-vis", plot.sign);
  const pal = await capital("h-pal", plot.sign);
  assert.equal(owner.room.roomId, visitor.room.roomId);

  // Away from the sign: refused.
  standAt(owner, town.spawn.x, town.spawn.z);
  const far = await req<HouseResponse>(owner, HOUSE_MESSAGES.buy, { plotId: plot.id, type: "cottage", requestId: rid() });
  assert.equal(far.ok, false);
  standAt(owner, plot.sign.x, plot.sign.z);
  const before = progressOf("h-own").nexium;
  const bought = await req<HouseResponse>(owner, HOUSE_MESSAGES.buy, { plotId: plot.id, type: "cottage", requestId: rid() });
  assert.ok(bought.ok, JSON.stringify(bought));
  assert.equal(before - progressOf("h-own").nexium, HOUSE_PRICES.cottage.capital);
  assert.equal(progressOf("h-own").house?.type, "cottage");
  assert.equal(progressOf("h-own").house?.registered, "capital");
  await waitFor(() => capRoom(owner).state.plots.get(plot.id)?.owner === "Hearthkeeper", 2000, "plot shown");

  // Taken: nobody else can claim it.
  const taken = await req<HouseResponse>(visitor, HOUSE_MESSAGES.buy, { plotId: plot.id, type: "hut", requestId: rid() });
  assert.equal(taken.ok, false);

  // Walls: the server refuses a walk through the house.
  const door = houseDoor(plot, "cottage");
  standAt(visitor, door.x, door.z);
  let snapped = false;
  visitor.room.onMessage(HUB_MESSAGES.snap, () => (snapped = true));
  visitor.room.send(HUB_MESSAGES.move, { x: plot.x + (door.x - plot.x) * 0.8, z: plot.z + (door.z - plot.z) * 0.8, y: 0, rotY: 0, gait: 1, air: false });
  await waitFor(() => snapped, 2000, "snap back from the wall");
  assert.ok(Math.hypot(presence(visitor).x - door.x, presence(visitor).z - door.z) < 0.01, "still outside");

  // Default: friends only. The stranger is refused, the friend comes in.
  standAt(visitor, door.x, door.z);
  standAt(pal, door.x, door.z);
  const refused = await req<HouseMoveResponse>(visitor, HOUSE_MESSAGES.enter, { plotId: plot.id });
  assert.equal(refused.ok, false);
  const palIn = await req<HouseMoveResponse>(pal, HOUSE_MESSAGES.enter, { plotId: plot.id });
  assert.ok(palIn.ok, JSON.stringify(palIn));
  assert.equal(presence(pal).inside, plot.id);
  const o = interiorOrigin(plot);
  assert.ok(presence(pal).x > o.x - 50, "they're in the house's pocket space");

  // Locked: the friend is shown out.
  standAt(owner, plot.sign.x, plot.sign.z);
  assert.ok((await req<HouseResponse>(owner, HOUSE_MESSAGES.access, { access: "locked" })).ok);
  await waitFor(() => presence(pal).inside === "", 2000, "friend shown out when locked");
  // Invited: in, even when locked.
  assert.ok((await req<HouseResponse>(owner, HOUSE_MESSAGES.invite, { name: "Wanderer" })).ok);
  await waitFor(() => visitor.notices.some((x) => x.kind === "invited"), 2000, "invite notice");
  standAt(visitor, door.x, door.z);
  const inv = await req<HouseMoveResponse>(visitor, HOUSE_MESSAGES.enter, { plotId: plot.id });
  assert.ok(inv.ok, JSON.stringify(inv));

  // Walking between rooms: inside the walls only.
  const roomTwo = await req<HouseMoveResponse>(visitor, HOUSE_MESSAGES.room, { room: 1 });
  assert.ok(roomTwo.ok);
  await waitFor(() => capRoom(owner).state.plots.get(plot.id)?.visitors === 1, 2000, "visitor count");

  // The owner goes in and shows the visitor out: they can't come straight back.
  standAt(owner, door.x, door.z);
  assert.ok((await req<HouseMoveResponse>(owner, HOUSE_MESSAGES.enter, { plotId: plot.id })).ok);
  const shown = await req<HouseNoteResponse>(owner, HOUSE_MESSAGES.remove, { name: "Wanderer" });
  assert.ok(shown.ok, JSON.stringify(shown));
  await waitFor(() => presence(visitor).inside === "" && visitor.notices.some((x) => x.kind === "removed"), 2000, "visitor removed");
  standAt(visitor, door.x, door.z);
  assert.equal((await req<HouseMoveResponse>(visitor, HOUSE_MESSAGES.enter, { plotId: plot.id })).ok, false, "removed visitors stay out a while");
  // Open to everyone: still not the removed visitor, but anyone else.
  assert.ok((await req<HouseResponse>(owner, HOUSE_MESSAGES.access, { access: "public" })).ok);
  standAt(pal, door.x, door.z);
  assert.ok((await req<HouseMoveResponse>(pal, HOUSE_MESSAGES.enter, { plotId: plot.id })).ok);

  // Upgrade from inside: the new price less the credit; everyone steps out while it's rebuilt.
  const n0 = progressOf("h-own").nexium;
  const up = await req<HouseResponse>(owner, HOUSE_MESSAGES.upgrade, { type: "townhouse", requestId: rid() });
  assert.ok(up.ok, JSON.stringify(up));
  assert.equal(n0 - progressOf("h-own").nexium, HOUSE_PRICES.townhouse.capital - upgradeCredit("cottage", "capital"));
  await waitFor(() => capRoom(owner).state.plots.get(plot.id)?.type === "townhouse" && presence(pal).inside === "", 2000, "rebuilt");

  // The owner leaves the capital: the house comes down and the plot is free.
  standAt(pal, houseDoor(plot, "townhouse").x, houseDoor(plot, "townhouse").z);
  assert.ok((await req<HouseMoveResponse>(pal, HOUSE_MESSAGES.enter, { plotId: plot.id })).ok);
  await owner.room.leave();
  await waitFor(() => !capRoom(pal).state.plots.has(plot.id) && presence(pal).inside === "", 3000, "plot freed, visitor out");
  assert.equal(progressOf("h-own").house?.type, "townhouse", "they still own it");

  // Back again: load it at another plot.
  const other = plotById("a-02");
  const back = await capital("h-own", other.sign);
  const loaded = await req<HouseResponse>(back, HOUSE_MESSAGES.load, { plotId: other.id, requestId: rid() });
  assert.ok(loaded.ok, JSON.stringify(loaded));
  await waitFor(() => capRoom(back).state.plots.get(other.id)?.owner === "Hearthkeeper", 2000, "loaded");
  // And a second load moves it.
  standAt(back, plot.sign.x, plot.sign.z);
  assert.ok((await req<HouseResponse>(back, HOUSE_MESSAGES.load, { plotId: plot.id, requestId: rid() })).ok);
  await waitFor(() => capRoom(back).state.plots.get(plot.id)?.owner === "Hearthkeeper" && !capRoom(back).state.plots.has(other.id), 2000, "moved");
  for (const c of [back, visitor, pal]) await c.room.leave();
});

test("Every plot in a copy taken: the Legend is offered another copy, moves there and claims a plot", async () => {
  legend("h-cp", "Latecomer");
  const plot = plotById("a-05");
  const a = await capital("h-cp", plot.sign);
  // Every plot in this copy is spoken for.
  const host = capRoom(a).houses as unknown as { claiming: Map<string, string> };
  for (const p of town.plots) host.claiming.set(p.id, "someone");
  const full = await req<HouseResponse>(a, HOUSE_MESSAGES.buy, { plotId: plot.id, type: "hut", requestId: rid() });
  assert.equal(full.ok, false);
  const offer = await req<CopiesResponse>(a, HOUSE_MESSAGES.copies);
  assert.ok(offer.ok);
  assert.equal(offer.here.freePlots, 0);
  // No other copy yet: a new one opens.
  const moved = await req<MoveCopyResponse>(a, HOUSE_MESSAGES.moveCopy, { copyId: offer.others[0]?.copyId ?? "new" });
  assert.ok(moved.ok, JSON.stringify(moved));
  assert.notEqual(moved.copyId, a.room.roomId);
  host.claiming.clear();
  await a.room.leave();
  const b = await capital("h-cp", { x: 0, z: 0 }, { roomId: moved.copyId, plot: moved.plotId });
  assert.equal(b.room.roomId, moved.copyId);
  const arrived = plotById(moved.plotId!);
  assert.ok(Math.hypot(presence(b).x - arrived.sign.x, presence(b).z - arrived.sign.z) < 0.5, "they arrive at the plot's sign");
  const labels = copies().of("aetheria").map((h) => h.label);
  assert.ok(labels.includes("Copy 2"), `copies are numbered: ${labels.join(", ")}`);
  const bought = await req<HouseResponse>(b, HOUSE_MESSAGES.buy, { plotId: arrived.id, type: "hut", requestId: rid() });
  assert.ok(bought.ok, JSON.stringify(bought));
  await b.room.leave();
});

/* ---------- The wilds ---------- */

interface Wild {
  uid: string;
  room: Room;
  welcome: WildsWelcome;
  notices: HouseNotice[];
}

async function intoForest(uid: string): Promise<Wild> {
  const { stand } = town.forestGate;
  const cap = await capital(uid, stand);
  const res = await req<GateResponse>(cap, WILDS_MESSAGES.gate, { gateId: "forest" });
  assert.ok(res.ok, JSON.stringify(res));
  await cap.room.leave();
  const room = await clientFor(uid).joinOrCreate("wilds", { zone: "forest", ticket: res.ticket });
  const notices: HouseNotice[] = [];
  room.onMessage(HOUSE_MESSAGES.notice, (m: HouseNotice) => notices.push(m));
  room.onMessage("*", () => {});
  const welcome = (await room.request(DUNGEON_MESSAGES.hello)) as WildsWelcome;
  return { uid, room, welcome, notices };
}
const wildRoom = (w: Wild) => matchMaker.getLocalRoomById(w.room.roomId) as unknown as WildsRoom;
const wildBody = (w: Wild) => wildRoom(w).sim.players.get(w.welcome.playerId)!;
function wildStand(w: Wild, x: number, z: number) {
  const p = wildBody(w);
  p.x = x;
  p.z = z;
  const s = [...(wildRoom(w) as unknown as { sessions: Map<string, { playerId: string; move: Parameters<typeof resetMoveTracker>[0] }> }).sessions.values()].find((x) => x.playerId === p.id)!;
  resetMoveTracker(s.move);
}

test("Wilds houses: cheaper, stand only in the wilds until registered, raided (never destroyed) and repaired", async () => {
  legend("h-wild", "Frontiersman", "swordsman", 20_000);
  mem.admins.add("h-wild");
  const w = await intoForest("h-wild");
  const plot = wildsLayout("forest").plots[0]!;
  wildStand(w, plot.sign.x, plot.sign.z);
  // The castle isn't sold out here.
  assert.equal((await req<HouseResponse>(w, HOUSE_MESSAGES.buy, { plotId: plot.id, type: "castle", requestId: rid() })).ok, false);
  const n0 = progressOf("h-wild").nexium;
  const bought = await req<HouseResponse>(w, HOUSE_MESSAGES.buy, { plotId: plot.id, type: "croft", requestId: rid() });
  assert.ok(bought.ok, JSON.stringify(bought));
  assert.equal(n0 - progressOf("h-wild").nexium, HOUSE_PRICES.croft.wilds);
  assert.equal(progressOf("h-wild").house?.registered, "wilds");
  await waitFor(() => wildRoom(w).state.plots.get(plot.id)?.type === "croft", 2000, "plot shown");
  // Solid to monsters and Legends.
  assert.equal(wildRoom(w).sim.walkable(plot.x, plot.z), false);

  // Inside: out of the monsters' reach, and no fighting.
  const door = houseDoor(plot, "croft");
  wildStand(w, door.x, door.z);
  assert.ok((await req<HouseMoveResponse>(w, HOUSE_MESSAGES.enter, { plotId: plot.id })).ok);
  assert.equal(wildRoom(w).sim.nearestPlayer(wildBody(w).x, wildBody(w).z), null, "monsters can't see Legends indoors");

  // A raid (owner tools start one now): raiders come and batter the walls.
  const started = await req<{ ok: boolean; note?: string; error?: string }>(w, "admin:raid", {});
  assert.ok(started.ok, JSON.stringify(started));
  await waitFor(() => w.notices.some((x) => x.kind === "raid"), 2000, "raid notice");
  assert.ok(wildRoom(w).state.plots.get(plot.id)?.raided);
  await waitFor(() => (wildRoom(w).state.plots.get(plot.id)?.condition ?? 100) < 100, 30_000, "a blow lands");
  // However hard they hit, it's never destroyed.
  wildRoom(w).houses.damage(plot.id, 1000);
  assert.equal(wildRoom(w).state.plots.get(plot.id)?.condition, HOUSING_RULES.minCondition);
  await wildRoom(w).houses.flushDamage();
  assert.equal(progressOf("h-wild").house?.condition, HOUSING_RULES.minCondition, "the damage is saved");
  // Repairs wait until the raid is over.
  assert.equal((await req<HouseResponse>(w, HOUSE_MESSAGES.repair, { requestId: rid() })).ok, false);
  wildRoom(w).raids.clear();
  const n1 = progressOf("h-wild").nexium;
  const fixed = await req<HouseResponse>(w, HOUSE_MESSAGES.repair, { requestId: rid() });
  assert.ok(fixed.ok, JSON.stringify(fixed));
  assert.equal(n1 - progressOf("h-wild").nexium, (100 - HOUSING_RULES.minCondition) * repairPerPoint("croft"));
  assert.equal(wildRoom(w).state.plots.get(plot.id)?.condition, 100);

  // Back in the capital: a wilds house won't load there until registered.
  assert.ok((await req<HouseMoveResponse>(w, HOUSE_MESSAGES.exit)).ok);
  const gate = wildsLayout("forest").gates.find((g) => g.to === "aetheria")!;
  wildStand(w, gate.stand.x, gate.stand.z);
  const back = await req<GateResponse>(w, WILDS_MESSAGES.gate, { gateId: gate.id });
  assert.ok(back.ok, JSON.stringify(back));
  const forestRoom = w.room.roomId;
  await w.room.leave();
  await waitFor(() => !(matchMaker.getLocalRoomById(forestRoom) as unknown as WildsRoom | undefined)?.state?.plots.has(plot.id), 3000, "forest plot freed");
  const capPlot = plotById("a-10");
  const c = await capital("h-wild", capPlot.sign);
  const refused = await req<HouseResponse>(c, HOUSE_MESSAGES.load, { plotId: capPlot.id, requestId: rid() });
  assert.equal(refused.ok, false);
  const n2 = progressOf("h-wild").nexium;
  const reg = await req<HouseResponse>(c, HOUSE_MESSAGES.register, { requestId: rid() });
  assert.ok(reg.ok, JSON.stringify(reg));
  assert.equal(n2 - progressOf("h-wild").nexium, registrationFee("croft"));
  assert.ok((await req<HouseResponse>(c, HOUSE_MESSAGES.load, { plotId: capPlot.id, requestId: rid() })).ok);
  await c.room.leave();
});

test("Copies of the wilds: a full copy offers another; the ticket only works for that copy, and arrives at a free plot", async () => {
  legend("h-wc", "Wayfarer");
  const w = await intoForest("h-wc");
  const host = wildRoom(w).houses as unknown as { claiming: Map<string, string> };
  for (const p of wildsLayout("forest").plots) host.claiming.set(p.id, "someone");
  const offer = await req<CopiesResponse>(w, HOUSE_MESSAGES.copies);
  assert.ok(offer.ok);
  assert.equal(offer.here.freePlots, 0);
  const moved = await req<MoveCopyResponse>(w, HOUSE_MESSAGES.moveCopy, { copyId: offer.others[0]?.copyId ?? "new" });
  assert.ok(moved.ok && moved.ticket, JSON.stringify(moved));
  host.claiming.clear();
  await w.room.leave();
  // The ticket is for that copy only.
  const other = (await matchMaker.query({ name: "wilds" })).find((r) => r.roomId !== moved.copyId && r.metadata?.zone === "forest");
  if (other) await assert.rejects(clientFor("h-wc").joinById(other.roomId, { zone: "forest", ticket: moved.ticket }));
  const room = await clientFor("h-wc").joinById(moved.copyId, { zone: "forest", ticket: moved.ticket });
  room.onMessage("*", () => {});
  const welcome = (await room.request(DUNGEON_MESSAGES.hello)) as WildsWelcome;
  const plot = wildsLayout("forest").plots.find((p) => p.id === moved.plotId)!;
  assert.ok(Math.hypot(welcome.spot.x - plot.sign.x, welcome.spot.z - plot.sign.z) < 0.5, "at the free plot's sign");
  await room.leave();
});
