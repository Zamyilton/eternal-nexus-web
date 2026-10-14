// Interior decorating with real WebSocket players (in-memory store): the
// catalogue and its rules, a house's own furniture becoming decor, buying,
// placing, moving, turning, storing, selling back and throwing away, the
// placement rules (overlaps, doorways, a way through, Legends in the way),
// decorating permissions, gifts, the house chest, doors, sitting (one Legend
// a seat), lights, reading, trophies, meals, plants, training dummies and
// room purposes, sleeping (rest, checkpoint, well rested once a game day),
// waking at home after a fall, and the decor surviving the house coming down.
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import {
  DECOR,
  DECOR_LIST,
  DECOR_MESSAGES,
  DECOR_MODELS,
  DECOR_RULES,
  DEFAULT_APPEARANCE,
  HOUSE_IDS,
  HOUSE_MESSAGES,
  INVASION_MESSAGES,
  CAPITAL_INVASION,
  HUB_MESSAGES,
  ROOM_PURPOSE_IDS,
  aetheriaTown,
  carriedBy,
  comfortOf,
  decorSolids,
  decorWalkable,
  defaultProgress,
  footprint,
  homeMods,
  houseDoor,
  interiorLayout,
  interiorOrigin,
  keepsWayThrough,
  normalizeHouse,
  normalizeProgress,
  perksOf,
  placementError,
  poseAt,
  refitDecor,
  restedBonus,
  roomStatus,
  seedDecor,
  sellValue,
  snapPlacement,
  standSpot,
  useOf,
  type DecorAct,
  type DecorFloat,
  type DecorResponse,
  type DecorView,
  type HouseMoveResponse,
  type HouseNotice,
  type HouseResponse,
  type PlacedDecor,
  type Plot,
} from "@eternal-nexus/shared";
import { memoryServices } from "./memoryStore";
import type { AetheriaRoom } from "./rooms/AetheriaRoom";
import { makeServer } from "./server";
import { setServices } from "./services";
import { sky } from "./world/sky";
import { WorldEvents, resetWorldEvents, worldEvents } from "./world/events";
import { capitalInvasions } from "./world/capitalInvasions";
import { resetMoveTracker } from "./movement";
import { awardXp } from "./economy/growth";
import { masteryRule } from "./economy/rules";
import { upgradeHouseRule } from "./economy/housing";

const PORT = 25710;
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

function legend(uid: string, name: string, nexium = 60_000) {
  mem.legends.set(uid, { name, classId: "swordsman", appearance: DEFAULT_APPEARANCE });
  mem.progress.set(uid, { ...defaultProgress(), level: 8, nexium, grants: { initialSpawn: true, levelGrant: true } });
}
const progressOf = (uid: string) => mem.progress.get(uid)!;

interface Cap {
  uid: string;
  room: Room;
  notices: HouseNotice[];
  view: DecorView | null;
  floats: DecorFloat[];
  acts: DecorAct[];
}

async function capital(uid: string, at: { x: number; z: number }, leftBy: "fell" | null = null): Promise<Cap> {
  mem.whereabouts.set(uid, { zone: "aetheria", leftBy, spots: { aetheria: { x: at.x, z: at.z, rotY: 0, at: Date.now() } }, updatedAt: Date.now() });
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  const room = await c.joinOrCreate("aetheria");
  const cap: Cap = { uid, room, notices: [], view: null, floats: [], acts: [] };
  room.onMessage(HOUSE_MESSAGES.notice, (m: HouseNotice) => cap.notices.push(m));
  room.onMessage(DECOR_MESSAGES.view, (v: DecorView) => {
    if (!cap.view || v.rev >= cap.view.rev || v.plotId !== cap.view.plotId) cap.view = v;
  });
  room.onMessage(DECOR_MESSAGES.float, (f: DecorFloat) => cap.floats.push(f));
  room.onMessage(DECOR_MESSAGES.act, (a: DecorAct) => cap.acts.push(a));
  room.onMessage("*", () => {});
  await room.request(HUB_MESSAGES.hello);
  return cap;
}

const capRoom = (c: Cap) => matchMaker.getLocalRoomById(c.room.roomId) as unknown as AetheriaRoom;
const presence = (c: Cap) => capRoom(c).state.legends.get(c.room.sessionId)!;
function standAt(c: Cap, x: number, z: number) {
  const p = presence(c);
  p.x = x;
  p.z = z;
  resetMoveTracker((capRoom(c) as unknown as { sessions: Map<string, Parameters<typeof resetMoveTracker>[0]> }).sessions.get(c.room.sessionId)!);
}
const req = <T>(c: { room: Room }, type: string, body: unknown = {}) => c.room.request(type, body) as Promise<T>;
const op = (c: Cap, body: Record<string, unknown>) => req<DecorResponse>(c, DECOR_MESSAGES.op, body);
const plotById = (id: string): Plot => town.plots.find((p) => p.id === id)!;

/** Buys a house at a plot and goes in. */
async function ownHouse(c: Cap, plotId: string, type: (typeof HOUSE_IDS)[number]) {
  const plot = plotById(plotId);
  standAt(c, plot.sign.x, plot.sign.z);
  const bought = await req<HouseResponse>(c, HOUSE_MESSAGES.buy, { plotId, type, requestId: rid() });
  assert.ok(bought.ok, JSON.stringify(bought));
  await req<HouseResponse>(c, HOUSE_MESSAGES.access, { access: "public" });
  return plot;
}
async function goIn(c: Cap, plot: Plot, type: (typeof HOUSE_IDS)[number]) {
  const d = houseDoor(plot, type);
  standAt(c, d.x, d.z);
  const r = await req<HouseMoveResponse>(c, HOUSE_MESSAGES.enter, { plotId: plot.id });
  assert.ok(r.ok, JSON.stringify(r));
  await waitFor(() => c.view?.plotId === plot.id, 3000, "decor view on entering");
}
/** Stands a Legend in front of an item (house local coordinates → zone). */
function standBy(c: Cap, plot: Plot, type: (typeof HOUSE_IDS)[number], item: PlacedDecor) {
  const layout = interiorLayout(type);
  const view = c.view!;
  const solids = decorSolids(layout, { items: view.items, doors: view.doors });
  const s = standSpot(layout, solids, item) ?? { x: item.x, z: item.z + 1 };
  const o = interiorOrigin(plot);
  standAt(c, o.x + s.x, o.z + s.z);
}
const find = (c: Cap, kind: string) => c.view!.items.find((i) => i.kind === kind)!;

/* ---------- The catalogue and its rules ---------- */

test("Every catalogue item has a price (or comes with houses only), comfort, a size and at least one use; the models are in the bundle", () => {
  assert.ok(DECOR_LIST.length >= 80, `${DECOR_LIST.length} items`);
  const categories = new Set(DECOR_LIST.map((d) => d.category));
  for (const c of ["beds", "chairs", "sofas", "tables", "shelves", "bookcases", "wardrobes", "chests", "lamps", "candles", "fireplaces", "rugs", "plants", "curtains", "trophies", "banners", "mirrors", "dummies"])
    assert.ok(categories.has(c as never), `a ${c} section`);
  for (const d of DECOR_LIST) {
    assert.ok(d.uses.length >= 1, `${d.id} does something`);
    assert.ok(d.price === null || (Number.isInteger(d.price) && d.price > 0), `${d.id} price`);
    assert.ok(d.comfort >= 0 && d.w > 0 && d.d > 0 && d.h > 0, `${d.id} size and comfort`);
    assert.ok(!!d.parts?.length !== !!d.proc, `${d.id} drawn one way`);
    if (d.place === "wall") assert.ok(d.mount !== undefined && d.mount + d.h <= 3.6, `${d.id} fits on a wall`);
  }
  // interiors.glb names its models (one root node each).
  const here = path.dirname(fileURLToPath(import.meta.url));
  const buf = readFileSync(path.join(here, "../../web/public/models/interiors.glb"));
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString("utf8")) as { nodes: Array<{ name?: string }> };
  const names = new Set(json.nodes.map((n) => n.name));
  for (const m of DECOR_MODELS) assert.ok(names.has(m), `interiors.glb has ${m}`);
  for (const id of ROOM_PURPOSE_IDS) assert.ok(id, "purposes listed");
});

test("Every house's own furniture becomes decor: all placed, every room furnished for its purpose, a way through kept", () => {
  for (const id of HOUSE_IDS) {
    const d = seedDecor(id);
    const layout = interiorLayout(id);
    assert.equal(d.stored.length, 0, `${id}: nothing left over`);
    assert.ok(d.items.every((i) => i.starter), `${id}: starter items`);
    for (const s of roomStatus(layout, d)) if (s.purpose) assert.ok(s.furnished, `${id} room ${s.index} (${s.purpose}) furnished: missing ${s.missing.join(", ")}`);
    // Every item would pass today's rules where it stands.
    for (const item of d.items)
      assert.equal(placementError(layout, d, item.kind, item, { ignore: new Set([item.id, ...carriedBy(d.items, item.id).map((c) => c.id)]), noLimit: true }), null, `${id}: ${item.kind} fits`);
    // Starter items sell for nothing.
    assert.ok(d.items.every((i) => sellValue(i) === 0));
  }
});

test("Placement rules: the grid, walls, overlaps, doorways, a way through, Legends in the way; comfort and the rested bonus", () => {
  const layout = interiorLayout("cottage");
  const empty = { items: [] as PlacedDecor[] };
  const room = layout.rooms[1]!;
  const cx = (room.x0 + room.x1) / 2;
  const cz = (room.z0 + room.z1) / 2;
  // The grid.
  const s = snapPlacement(layout, DECOR.chair_A!, cx + 0.13, cz - 0.11, 1);
  assert.deepEqual([s.x % DECOR_RULES.grid, s.z % DECOR_RULES.grid].map((v) => Math.abs(v) < 1e-9 || Math.abs(Math.abs(v) - DECOR_RULES.grid) < 1e-9), [true, true]);
  // Wall items snap to the nearest wall, facing in.
  const w = snapPlacement(layout, DECOR.pictureframe_large_B!, cx, room.z0 + 0.4, 2);
  assert.equal(w.r, 0);
  assert.equal(w.z, room.z0);
  assert.equal(placementError(layout, empty, "pictureframe_large_B", w), null);
  assert.ok(placementError(layout, empty, "pictureframe_large_B", { x: cx, z: cz, r: 0 }), "not in the middle of a room");
  // Overlaps.
  const bed: PlacedDecor = { id: "d1", kind: "bed_single_A", x: cx, z: cz, r: 0 };
  assert.equal(placementError(layout, empty, "bed_single_A", bed), null);
  assert.match(placementError(layout, { items: [bed] }, "chair_A", { x: cx, z: cz, r: 0 }) ?? "", /already there/);
  assert.equal(placementError(layout, { items: [bed] }, "rug_oval_A", { x: cx, z: cz + 0.5, r: 0 }), null, "a rug under a bed is fine");
  // Small things go on surfaces; tables carry them.
  const table: PlacedDecor = { id: "d2", kind: "table_small", x: cx + 2, z: cz, r: 0 };
  const candle: PlacedDecor = { id: "d3", kind: "candle_lit", x: cx + 2, z: cz, r: 0 };
  assert.equal(placementError(layout, { items: [table] }, "candle_lit", candle), null);
  assert.deepEqual(carriedBy([table, candle], "d2").map((i) => i.id), ["d3"]);
  assert.match(placementError(layout, { items: [candle] }, "table_small", table) ?? "", /small things/);
  // Doorways and the front door stay clear.
  const door = layout.doorways.find((d) => d.a === 0 && d.b === 1)!;
  assert.match(placementError(layout, empty, "chair_A", { x: (door.x0 + door.x1) / 2 + 0.6, z: (door.z0 + door.z1) / 2, r: 0 }) ?? "", /doorway/);
  assert.match(placementError(layout, empty, "chair_A", { x: layout.entry.x, z: layout.entry.z, r: 0 }) ?? "", /front door|way in/);
  // Legends in the way.
  assert.match(placementError(layout, empty, "chair_A", { x: cx, z: cz, r: 0 }, { bodies: [{ x: cx, z: cz }] }) ?? "", /standing/);
  // Furniture right across the hall, between the front door and the bedroom door, would cut the house in two.
  const hall = layout.rooms[0]!;
  const side = layout.doorways.find((d) => d.a === 0 && d.b === 1)!;
  const across = { x0: hall.x0, x1: hall.x1, z0: side.z1 + 0.2, z1: side.z1 + 0.8 };
  const cut = { rects: [across], shut: [], byRoom: new Map([[0, [across]]]) };
  assert.equal(keepsWayThrough(layout, cut, 0), false);
  const gap = { ...across, x1: hall.x1 - 1.2 };
  assert.equal(keepsWayThrough(layout, { rects: [gap], shut: [], byRoom: new Map([[0, [gap]]]) }, 0), true, "a gap to walk through");
  // Comfort: further copies of the same item add less; a furnished living room adds 20%.
  const one = comfortOf(layout, { items: [{ id: "a", kind: "armchair", x: cx, z: cz, r: 0 }], purposes: [], watered: {} }, 0);
  const two = comfortOf(layout, { items: [{ id: "a", kind: "armchair", x: cx, z: cz, r: 0 }, { id: "b", kind: "armchair", x: cx + 2, z: cz, r: 0 }], purposes: [], watered: {} }, 0);
  assert.equal(one, DECOR.armchair!.comfort);
  assert.equal(two, Math.round(DECOR.armchair!.comfort * (1 + DECOR_RULES.copyFalloff)));
  // Rested: grows with comfort, capped, and a furnished bedroom makes it 25% stronger.
  assert.ok(restedBonus(400, perksOf(layout, { items: [], purposes: [] })) <= DECOR_RULES.restedMax);
  assert.ok(restedBonus(100, { ...perksOf(layout, { items: [], purposes: [] }), bedroom: true }) > restedBonus(100, perksOf(layout, { items: [], purposes: [] })));
});

test("Upgrading a house: bought furniture goes to storage, the new house comes furnished, the chest and decorators stay", () => {
  const d = seedDecor("cottage");
  d.items.push({ id: `d${d.seq++}`, kind: "armchair", x: 1, z: -3, r: 0 });
  d.chest.items["health-potion"] = 3;
  d.editors.push({ uid: "x", name: "Friend" });
  const p = { ...defaultProgress(), nexium: 100_000, house: { type: "cottage" as const, registered: "capital" as const, condition: 100, access: "friends" as const, invites: [], boughtAt: 1, decor: d } };
  const up = upgradeHouseRule(normalizeProgress(p), "lodge", "aetheria");
  assert.ok(up.ok);
  const nd = up.progress.house!.decor!;
  assert.equal(nd.layout, "lodge");
  assert.ok(nd.stored.some((s) => s.kind === "armchair" && !s.starter), "bought armchair in storage");
  assert.ok(!nd.stored.some((s) => s.starter), "the old house's own furniture stays behind");
  assert.equal(nd.chest.items["health-potion"], 3);
  assert.equal(nd.editors[0]?.name, "Friend");
  assert.deepEqual(refitDecor(d, "lodge").editors, d.editors);
});

test("Home bonuses: well rested adds XP, a furnished study adds mastery, well fed and a trophy room help in fights", () => {
  const now = Date.now();
  const p = normalizeProgress({ ...defaultProgress(), homeBuffs: { rested: { pct: 0.2, until: now + 60_000, day: 1 } } });
  const r = awardXp(p, 100, 0, now);
  assert.ok(r.ok);
  assert.equal(r.xp, 120);
  assert.equal(r.progress.xp - p.xp, 120);
  const later = awardXp(p, 100, 0, now + 120_000);
  assert.ok(later.ok && later.xp === 100, "runs out");
  // Study: with a furnished study, 100 mastery points become 105.
  const d = seedDecor("lodge");
  const withStudy = normalizeProgress({ ...defaultProgress(), magic: { affinities: ["fire"], mastery: {} }, house: { type: "lodge", registered: "capital", condition: 100, access: "friends", invites: [], boughtAt: 1, decor: d } });
  assert.ok(perksOf(interiorLayout("lodge"), d).study, "the lodge's study is furnished");
  const m = masteryRule({ fire: 100 }, [])(withStudy);
  assert.ok(m.ok);
  assert.equal(m.progress.magic?.mastery.fire, 105);
  // Well fed and a trophy room.
  assert.deepEqual(homeMods({ homeBuffs: { fed: { until: now + 1000, day: 1 } } }, now), { regen: 1 + DECOR_RULES.fedManaRegen, nexium: 1 });
  const trophy = seedDecor("fortified-manor");
  assert.ok(perksOf(interiorLayout("fortified-manor"), trophy).trophy, "the armoury is a furnished trophy room");
  assert.equal(homeMods({ house: { type: "fortified-manor", decor: trophy } }, now).nexium, 1 + DECOR_RULES.trophyNexium);
});

/* ---------- Decorating with several Legends ---------- */

test("Decorating: buy, place, move, turn, store, sell back, throw away; visitors can't, decorators can until the owner says no", async () => {
  legend("dc-own", "Homemaker");
  legend("dc-vis", "Guestly");
  const plot = plotById("a-02");
  const owner = await capital("dc-own", plot.sign);
  const visitor = await capital("dc-vis", plot.sign);
  await ownHouse(owner, plot.id, "cottage");
  await goIn(owner, plot, "cottage");
  await goIn(visitor, plot, "cottage");
  assert.equal(visitor.view!.you.owner, false);
  assert.equal(visitor.view!.stored, undefined, "visitors don't see the storage");
  assert.ok(owner.view!.items.length > 5, "the cottage came furnished");
  await waitFor(() => (progressOf("dc-own").house?.decor?.items.length ?? 0) > 5, 3000, "first arrangement saved");

  // Buy into storage: exactly the price.
  const before = progressOf("dc-own").nexium;
  const bought = await op(owner, { op: "buy", kind: "armchair_pillows", requestId: rid() });
  assert.ok(bought.ok, JSON.stringify(bought));
  assert.equal(before - progressOf("dc-own").nexium, DECOR.armchair_pillows!.price);
  const stored = owner.view!.stored!.find((s) => s.kind === "armchair_pillows")!;
  assert.ok(stored);
  assert.equal((await op(visitor, { op: "buy", kind: "stool", requestId: rid() })).ok, false, "visitors don't buy for the house");

  // Place it in the bedroom, somewhere valid; a bad spot is refused.
  const layout = interiorLayout("cottage");
  const room = layout.rooms[1]!;
  let at: { x: number; z: number; r: 0 } | null = null;
  for (let x = room.x0 + 1; x < room.x1 - 1 && !at; x += 0.5)
    for (let z = room.z0 + 1.5; z < room.z1 - 1 && !at; z += 0.5) {
      const spot = { x, z, r: 0 as const };
      if (!placementError(layout, owner.view!, "armchair_pillows", spot, { bodies: [] })) at = spot;
    }
  assert.ok(at, "a free spot");
  const bad = await op(owner, { op: "place", id: stored.id, x: layout.entry.x, z: layout.entry.z, r: 0 });
  assert.equal(bad.ok, false);
  const placed = await op(owner, { op: "place", id: stored.id, ...at });
  assert.ok(placed.ok, JSON.stringify(placed));
  // Everyone inside sees it.
  await waitFor(() => !!visitor.view!.items.find((i) => i.id === stored.id), 2000, "visitor sees the armchair");

  // Visitors can't move things.
  const nope = await op(visitor, { op: "move", id: stored.id, x: at!.x, z: at!.z, r: 1 });
  assert.equal(nope.ok, false);
  // Allowed to decorate: they can.
  const permit = await op(owner, { op: "permit", name: "Guestly" });
  assert.ok(permit.ok, JSON.stringify(permit));
  await waitFor(() => visitor.view!.you.editor, 2000, "visitor told they can decorate");
  assert.ok(visitor.view!.stored, "decorators see the storage");
  const turned = await op(visitor, { op: "move", id: stored.id, x: at!.x, z: at!.z, r: 1 });
  assert.ok(turned.ok, JSON.stringify(turned));
  await waitFor(() => owner.view!.items.find((i) => i.id === stored.id)?.r === 1, 2000, "turned");
  assert.equal((await op(visitor, { op: "sell", id: stored.id, requestId: rid() })).ok, false, "only the owner sells");
  // Permission taken away.
  assert.ok((await op(owner, { op: "unpermit", name: "Guestly" })).ok);
  await waitFor(() => !visitor.view!.you.editor, 2000, "no longer a decorator");
  assert.equal((await op(visitor, { op: "move", id: stored.id, x: at!.x, z: at!.z, r: 0 })).ok, false);

  // Store, then sell back from storage for half.
  assert.ok((await op(owner, { op: "store", id: stored.id })).ok);
  const mid = progressOf("dc-own").nexium;
  const sold = await op(owner, { op: "sell", id: stored.id, requestId: rid() });
  assert.ok(sold.ok, JSON.stringify(sold));
  assert.equal(progressOf("dc-own").nexium - mid, Math.floor(DECOR.armchair_pillows!.price! * DECOR_RULES.sellBack));
  assert.ok(!owner.view!.stored!.some((s) => s.id === stored.id));

  // Furniture that came with the house: rearranged, stored, can't be sold, can be thrown away.
  const lamp = owner.view!.items.find((i) => i.starter && i.kind === "lamp_standing")!;
  assert.equal((await op(owner, { op: "sell", id: lamp.id, requestId: rid() })).ok, false);
  assert.ok((await op(owner, { op: "store", id: lamp.id })).ok);
  assert.ok((await op(owner, { op: "discard", id: lamp.id })).ok);
  assert.ok(!owner.view!.items.some((i) => i.id === lamp.id) && !owner.view!.stored!.some((s) => s.id === lamp.id));

  // Room purposes: switched at any time.
  assert.ok((await op(owner, { op: "purpose", room: 1, purpose: "study" })).ok);
  await waitFor(() => visitor.view!.purposes[1] === "study", 2000, "purpose seen");
  assert.ok((await op(owner, { op: "purpose", room: 1, purpose: "bedroom" })).ok);

  owner.room.leave();
  visitor.room.leave();
  await waitFor(() => !capRoom(owner)?.state.plots.get(plot.id), 3000, "house down");
});

test("Using things: one Legend a seat, lights and doors everyone sees, reading needs light at night, trophies, meals, plants, the chest is the owner's", async () => {
  legend("du-own", "Lampwright");
  legend("du-vis", "Sitwell");
  const plot = plotById("a-03");
  const owner = await capital("du-own", plot.sign);
  const visitor = await capital("du-vis", plot.sign);
  await ownHouse(owner, plot.id, "lodge");
  await goIn(owner, plot, "lodge");
  await goIn(visitor, plot, "lodge");
  const layout = interiorLayout("lodge");
  const o = interiorOrigin(plot);

  // The couch: three seats. Both sit; the same seat twice is refused.
  const couch = find(owner, "couch_pillows");
  standBy(owner, plot, "lodge", couch);
  standBy(visitor, plot, "lodge", couch);
  const sat = await op(owner, { op: "use", id: couch.id, action: "sit", spot: 0 });
  assert.ok(sat.ok, JSON.stringify(sat));
  assert.equal(presence(owner).pose, "sit");
  const seat0 = poseAt(couch, 0, "sit")!;
  assert.ok(Math.abs(presence(owner).x - (o.x + seat0.x)) < 1e-3);
  const clash = await op(visitor, { op: "use", id: couch.id, action: "sit", spot: 0 });
  assert.equal(clash.ok, false, "two Legends can't sit in the same seat");
  const other = await op(visitor, { op: "use", id: couch.id, action: "sit" });
  assert.ok(other.ok, JSON.stringify(other));
  await waitFor(() => Object.keys(owner.view!.taken).length === 2, 2000, "both seats shown taken");
  // Nobody moves furniture someone sits on.
  assert.equal((await op(owner, { op: "move", id: couch.id, x: couch.x, z: couch.z, r: 1 })).ok, false);
  // Walking away gets them up.
  visitor.room.send(HUB_MESSAGES.move, { x: presence(visitor).x + 0.5, z: presence(visitor).z, y: 0, rotY: 0, gait: 1, air: false });
  await waitFor(() => presence(visitor).pose === "", 2000, "visitor stood up");
  assert.ok((await op(owner, { op: "stand" })).ok);
  assert.equal(presence(owner).pose, "");
  await waitFor(() => Object.keys(owner.view!.taken).length === 0, 2000, "seats free");

  // Lights: switched off and on, everyone sees.
  const lamp = owner.view!.items.find((i) => i.kind === "lamp_standing")!;
  assert.equal(lamp.on, true);
  standBy(visitor, plot, "lodge", lamp);
  assert.ok((await op(visitor, { op: "use", id: lamp.id, action: "toggle" })).ok, "visitors can switch lights");
  await waitFor(() => owner.view!.items.find((i) => i.id === lamp.id)?.on === false, 2000, "lamp off for the owner");

  // Doors: shut blocks the way; open again.
  const doorIndex = layout.doorways.findIndex((d) => d.a === 0 && d.b === 1);
  const d = layout.doorways[doorIndex]!;
  standAt(owner, o.x + (d.x0 + d.x1) / 2 - 1.2, o.z + (d.z0 + d.z1) / 2);
  standAt(visitor, o.x + (d.x0 + d.x1) / 2, o.z + (d.z0 + d.z1) / 2);
  assert.equal((await op(owner, { op: "door", door: doorIndex })).ok, false, "not on someone in the doorway");
  standAt(visitor, o.x + (d.x0 + d.x1) / 2 - 2, o.z + (d.z0 + d.z1) / 2);
  assert.ok((await op(owner, { op: "door", door: doorIndex })).ok);
  await waitFor(() => visitor.view!.doors.includes(doorIndex), 2000, "door shut for the visitor");
  const solids = decorSolids(layout, { items: owner.view!.items, doors: owner.view!.doors });
  assert.equal(decorWalkable(layout, solids, (d.x0 + d.x1) / 2, (d.z0 + d.z1) / 2, 0.3), false, "can't walk through a shut door");
  assert.equal(capRoom(owner).houses.walkable(o.x + (d.x0 + d.x1) / 2, o.z + (d.z0 + d.z1) / 2, 0.3, () => true), false, "the server agrees");
  assert.ok((await op(owner, { op: "door", door: doorIndex })).ok);

  // Reading: at night, only with a light on in the room.
  const shelf = owner.view!.items.find((i) => DECOR[i.kind]!.uses.some((u) => u.kind === "read"))!;
  standBy(owner, plot, "lodge", shelf);
  sky().forceNight = true;
  const roomOf = (i: PlacedDecor) => layout.rooms.findIndex((r) => { const f = footprint(DECOR[i.kind]!, i); const cx = (f.x0 + f.x1) / 2; const cz = (f.z0 + f.z1) / 2; return cx >= r.x0 && cx <= r.x1 && cz >= r.z0 && cz <= r.z1; });
  const lights = owner.view!.items.filter((i) => DECOR[i.kind]!.uses.some((u) => u.kind === "light") && roomOf(i) === roomOf(shelf));
  for (const l of lights) {
    standBy(owner, plot, "lodge", l);
    await sleep(260);
    assert.ok((await op(owner, { op: "use", id: l.id, action: "toggle" })).ok);
  }
  standBy(owner, plot, "lodge", shelf);
  await sleep(300);
  const dark = await op(owner, { op: "use", id: shelf.id, action: "read" });
  assert.equal(dark.ok, false);
  assert.match(dark.ok ? "" : dark.error, /dark/);
  standBy(owner, plot, "lodge", lights[0]!);
  await sleep(1100);
  const relit = await op(owner, { op: "use", id: lights[0]!.id, action: "toggle" });
  assert.ok(relit.ok, JSON.stringify(relit));
  standBy(owner, plot, "lodge", shelf);
  await sleep(300);
  const read = await op(owner, { op: "use", id: shelf.id, action: "read" });
  assert.ok(read.ok && read.read && /Placeholder/.test(read.read.title), JSON.stringify(read));
  sky().forceNight = false;

  // The chest: the owner's alone.
  const buyChest = await op(owner, { op: "buy", kind: "trunk_large_A", requestId: rid() });
  assert.ok(buyChest.ok);
  const room = layout.rooms[4]!;
  let chestAt: { x: number; z: number; r: 0 } | null = null;
  for (let x = room.x0 + 1; x < room.x1 - 1 && !chestAt; x += 0.5)
    for (let z = room.z0 + 1.5; z < room.z1 - 1 && !chestAt; z += 0.5) if (!placementError(layout, owner.view!, "trunk_large_A", { x, z, r: 0 })) chestAt = { x, z, r: 0 };
  const trunkStored = owner.view!.stored!.find((s) => s.kind === "trunk_large_A")!;
  assert.ok((await op(owner, { op: "place", id: trunkStored.id, ...chestAt! })).ok);
  const trunk = owner.view!.items.find((i) => i.id === trunkStored.id)!;
  standBy(visitor, plot, "lodge", trunk);
  standBy(owner, plot, "lodge", trunk);
  await sleep(260);
  assert.equal((await op(visitor, { op: "use", id: trunk.id, action: "chest" })).ok, false, "visitors can't open chests");
  mem.progress.set("du-own", { ...progressOf("du-own"), inventory: { "health-potion": 4 } });
  const put = await op(owner, { op: "chestPut", id: trunk.id, item: "health-potion", count: 3 });
  assert.ok(put.ok && put.chest?.items["health-potion"] === 3, JSON.stringify(put));
  assert.equal(progressOf("du-own").inventory["health-potion"], 1);
  const take = await op(owner, { op: "chestTake", id: trunk.id, item: "health-potion", count: 2 });
  assert.ok(take.ok && take.chest?.items["health-potion"] === 1);
  assert.equal(progressOf("du-own").inventory["health-potion"], 3);
  assert.equal(progressOf("du-own").house?.decor?.chest.items["health-potion"], 1, "saved with the house");

  // A meal in the furnished kitchen: well fed once a game day.
  const meal = owner.view!.items.find((i) => i.kind === "plate_food_A")!;
  standBy(owner, plot, "lodge", meal);
  await sleep(260);
  const ate = await op(owner, { op: "use", id: meal.id, action: "meal" });
  assert.ok(ate.ok && /Well fed/.test(ate.note ?? ""), JSON.stringify(ate));
  assert.ok((progressOf("du-own").homeBuffs?.fed?.until ?? 0) > Date.now());
  await sleep(260);
  const again = await op(owner, { op: "use", id: meal.id, action: "meal" });
  assert.ok(again.ok && /already/.test(again.note ?? ""));
  await waitFor(() => visitor.acts.some((a) => a.what === "meal"), 2000, "others see the meal");

  // Trophies show the owner's record.
  mem.progress.set("du-own", { ...progressOf("du-own"), deepestFloor: 23, checkpointFloor: 20 });
  const crest = await op(owner, { op: "buy", kind: "sword_shield", requestId: rid() });
  assert.ok(crest.ok);
  const crestStored = owner.view!.stored!.find((s) => s.kind === "sword_shield")!;
  const wallSpot = (() => {
    for (const r of layout.rooms)
      for (let x = r.x0 + 1; x < r.x1 - 1; x += 0.5) {
        const s = snapPlacement(layout, DECOR.sword_shield!, x, r.z0 + 0.1, 0);
        if (!placementError(layout, owner.view!, "sword_shield", s)) return s;
      }
    return null;
  })()!;
  assert.ok((await op(owner, { op: "place", id: crestStored.id, ...wallSpot })).ok);
  const crestItem = owner.view!.items.find((i) => i.id === crestStored.id)!;
  standBy(visitor, plot, "lodge", crestItem);
  await sleep(260);
  const trophy = await op(visitor, { op: "use", id: crestItem.id, action: "trophy" });
  assert.ok(trophy.ok && trophy.trophy?.lines.some((l) => l.includes("23")), JSON.stringify(trophy));

  // Plants: watered once a game day, double comfort today.
  assert.ok((await op(owner, { op: "buy", kind: "cactus_medium_A", requestId: rid() })).ok);
  const cStored = owner.view!.stored!.find((s) => s.kind === "cactus_medium_A")!;
  let cAt: { x: number; z: number; r: 0 } | null = null;
  for (let x = room.x0 + 1; x < room.x1 - 1 && !cAt; x += 0.5)
    for (let z = room.z0 + 1.5; z < room.z1 - 1 && !cAt; z += 0.5) if (!placementError(layout, owner.view!, "cactus_medium_A", { x, z, r: 0 })) cAt = { x, z, r: 0 };
  assert.ok((await op(owner, { op: "place", id: cStored.id, ...cAt! })).ok);
  const comfortBefore = owner.view!.comfort;
  standBy(owner, plot, "lodge", owner.view!.items.find((i) => i.id === cStored.id)!);
  await sleep(260);
  assert.ok((await op(owner, { op: "use", id: cStored.id, action: "water" })).ok);
  await waitFor(() => owner.view!.comfort > comfortBefore, 2000, "comfort up");
  await sleep(260);
  assert.equal((await op(owner, { op: "use", id: cStored.id, action: "water" })).ok, false, "once a day");

  owner.room.leave();
  visitor.room.leave();
  await sleep(300);
});

test("Training dummies work only in a furnished training room; everyone inside sees the numbers", async () => {
  legend("dt-own", "Drillmaster");
  legend("dt-vis", "Watcher");
  const plot = plotById("a-04");
  const owner = await capital("dt-own", plot.sign);
  const visitor = await capital("dt-vis", plot.sign);
  await ownHouse(owner, plot.id, "cottage");
  await goIn(owner, plot, "cottage");
  await goIn(visitor, plot, "cottage");
  const layout = interiorLayout("cottage");
  assert.ok((await op(owner, { op: "buy", kind: "dummy", requestId: rid() })).ok);
  const s = owner.view!.stored!.find((x) => x.kind === "dummy")!;
  const room = layout.rooms[1]!;
  let at: { x: number; z: number; r: 0 } | null = null;
  for (let x = room.x0 + 1; x < room.x1 - 1 && !at; x += 0.5)
    for (let z = room.z0 + 1.5; z < room.z1 - 1 && !at; z += 0.5) if (!placementError(layout, owner.view!, "dummy", { x, z, r: 0 })) at = { x, z, r: 0 };
  assert.ok((await op(owner, { op: "place", id: s.id, ...at! })).ok);
  const dummy = owner.view!.items.find((i) => i.id === s.id)!;
  standBy(owner, plot, "cottage", dummy);
  const notYet = await op(owner, { op: "use", id: dummy.id, action: "train" });
  assert.equal(notYet.ok, false);
  assert.match(notYet.ok ? "" : notYet.error, /Training room/);
  assert.ok((await op(owner, { op: "purpose", room: 1, purpose: "training" })).ok);
  await waitFor(() => owner.view!.rooms[1]!.furnished, 2000, "training room furnished (dummy and a light)");
  await sleep(260);
  const hit = await op(owner, { op: "use", id: dummy.id, action: "train" });
  assert.ok(hit.ok && (hit.practice?.damage ?? 0) > 0, JSON.stringify(hit));
  await waitFor(() => visitor.floats.some((f) => f.itemId === dummy.id && f.amount === hit.practice!.damage), 2000, "visitor sees the number");
  const tooSoon = await op(owner, { op: "use", id: dummy.id, action: "train" });
  assert.equal(tooSoon.ok, false, "cooldown");
  assert.equal((await op(owner, { op: "use", id: dummy.id, action: "train", skill: "whirlwind" })).ok, false, "only learned skills");
  owner.room.leave();
  visitor.room.leave();
  await sleep(300);
});

test("Gifts: from storage to a Legend with a house (it waits in their storage), can't be sold, a daily limit; the decor survives the house coming down", async () => {
  legend("dg-own", "Giver");
  legend("dg-rec", "Getter");
  legend("dg-none", "Homeless");
  const plotA = plotById("a-05");
  const plotB = plotById("a-06");
  const giver = await capital("dg-own", plotA.sign);
  const getter = await capital("dg-rec", plotB.sign);
  await ownHouse(giver, plotA.id, "hut");
  await ownHouse(getter, plotB.id, "hut");
  await goIn(giver, plotA, "hut");
  await goIn(getter, plotB, "hut");
  assert.ok((await op(giver, { op: "buy", kind: "banner_triple_blue", requestId: rid() })).ok);
  const item = giver.view!.stored!.find((s) => s.kind === "banner_triple_blue")!;
  assert.equal((await op(giver, { op: "gift", id: item.id, name: "Homeless", requestId: rid() })).ok, false, "they need a house");
  const gave = await op(giver, { op: "gift", id: item.id, name: "Getter", requestId: rid() });
  assert.ok(gave.ok, JSON.stringify(gave));
  assert.ok(!giver.view!.stored!.some((s) => s.id === item.id));
  // The getter's house is standing: the gift arrives in their storage now.
  await waitFor(() => !!getter.view!.stored?.some((s) => s.kind === "banner_triple_blue" && s.gifted), 3000, "gift in storage");
  await waitFor(() => getter.notices.some((n) => n.kind === "gift"), 2000, "told about the gift");
  const got = getter.view!.stored!.find((s) => s.kind === "banner_triple_blue")!;
  const sell = await op(getter, { op: "sell", id: got.id, requestId: rid() });
  assert.equal(sell.ok, false, "gifts can't be sold back");
  assert.equal(sellValue(got), 0);
  // The daily limit.
  mem.progress.set("dg-own", { ...progressOf("dg-own"), decorGifts: { day: (await import("@eternal-nexus/shared")).gameDayOf(sky().time()), sent: DECOR_RULES.giftsPerDay } });
  assert.ok((await op(giver, { op: "buy", kind: "stool", requestId: rid() })).ok);
  const stool = giver.view!.stored!.find((s) => s.kind === "stool")!;
  const limited = await op(giver, { op: "gift", id: stool.id, name: "Getter", requestId: rid() });
  assert.equal(limited.ok, false);
  assert.ok(giver.view!.stored!.some((s) => s.id === stool.id), "back in storage");

  // Decor, item states and purposes survive the house coming down and going up again.
  const lamp = getter.view!.items.find((i) => i.kind === "lamp_standing")!;
  standBy(getter, plotB, "hut", lamp);
  assert.ok((await op(getter, { op: "use", id: lamp.id, action: "toggle" })).ok);
  assert.ok((await op(getter, { op: "purpose", room: 0, purpose: "study" })).ok);
  getter.room.leave();
  await waitFor(() => !capRoom(giver).state.plots.get(plotB.id), 3000, "getter's house down");
  const saved = progressOf("dg-rec").house!.decor!;
  assert.equal(saved.items.find((i) => i.id === lamp.id)?.on, false);
  assert.equal(saved.purposes[0], "study");
  assert.ok(saved.stored.some((s) => s.kind === "banner_triple_blue" && s.gifted));
  const back = await capital("dg-rec", plotB.sign);
  standAt(back, plotB.sign.x, plotB.sign.z);
  assert.ok((await req<HouseResponse>(back, HOUSE_MESSAGES.load, { plotId: plotB.id, requestId: rid() })).ok);
  await goIn(back, plotB, "hut");
  assert.equal(back.view!.items.find((i) => i.id === lamp.id)?.on, false);
  assert.equal(back.view!.purposes[0], "study");
  giver.room.leave();
  back.room.leave();
  await sleep(300);
});

test("Sleeping: health and mana back, the owner's bed becomes their checkpoint, well rested once a game day; after a fall they wake at home", async () => {
  legend("ds-own", "Dozer");
  legend("ds-vis", "Napper");
  const plot = plotById("a-07");
  const owner = await capital("ds-own", plot.sign);
  const visitor = await capital("ds-vis", plot.sign);
  await ownHouse(owner, plot.id, "townhouse");
  await goIn(owner, plot, "townhouse");
  await goIn(visitor, plot, "townhouse");
  const bed = owner.view!.items.find((i) => i.kind === "bed_double_A")!;
  standBy(owner, plot, "townhouse", bed);
  standBy(visitor, plot, "townhouse", bed);
  // Two places in a double bed.
  const zzz = await op(owner, { op: "use", id: bed.id, action: "sleep" });
  assert.ok(zzz.ok, JSON.stringify(zzz));
  assert.equal(presence(owner).pose, "sleep");
  const lie = await op(visitor, { op: "use", id: bed.id, action: "sleep" });
  assert.ok(lie.ok, "the other side of the bed");
  assert.equal((await op(visitor, { op: "use", id: bed.id, action: "sit", spot: 0 })).ok, false, "the owner's side is taken");
  await waitFor(() => !!progressOf("ds-own").rest, (DECOR_RULES.sleepSeconds + 3) * 1000, "rest saved");
  const rest = progressOf("ds-own").rest!;
  assert.equal(rest.itemId, bed.id);
  const rested = progressOf("ds-own").homeBuffs?.rested;
  assert.ok(rested && rested.pct > 0 && rested.until > Date.now(), "well rested");
  assert.equal(rested.pct, owner.view!.rested, "as the house panel said");
  await waitFor(() => owner.notices.some((n) => /checkpoint/.test(n.text)), 2000, "told");
  await waitFor(() => !!progressOf("ds-vis").homeBuffs?.rested, 3000, "visitor rested too");
  assert.equal(progressOf("ds-vis").rest, undefined, "only your own bed is a checkpoint");

  // Again the same game day: no second bonus.
  const until = rested.until;
  assert.ok((await op(owner, { op: "stand" })).ok);
  standBy(owner, plot, "townhouse", bed);
  await sleep(300);
  assert.ok((await op(owner, { op: "use", id: bed.id, action: "sleep" })).ok);
  await sleep((DECOR_RULES.sleepSeconds + 1) * 1000);
  assert.equal(progressOf("ds-own").homeBuffs?.rested?.until, until);
  assert.ok(owner.notices.some((n) => /already had/.test(n.text)));

  // A fall (in the wilds or Terra): back in the capital, they wake beside that bed.
  owner.room.leave();
  visitor.room.leave();
  await sleep(500);
  const woke = await capital("ds-own", town.spawn, "fell");
  await waitFor(() => presence(woke).inside !== "", 3000, "inside their house");
  const p = presence(woke);
  const o = interiorOrigin(plotById(p.inside));
  const fb = footprint(DECOR.bed_double_A!, bed);
  const dist = Math.hypot(Math.max(fb.x0 - (p.x - o.x), 0, p.x - o.x - fb.x1), Math.max(fb.z0 - (p.z - o.z), 0, p.z - o.z - fb.z1));
  assert.ok(dist < 1.5, `woke beside the bed (${dist.toFixed(2)} m)`);
  woke.room.leave();
  await sleep(300);
});

test("Saved decor is tidied when read back (bad items dropped, the chest and purposes kept)", () => {
  const d = seedDecor("hut");
  const raw = JSON.parse(JSON.stringify(d));
  raw.items.push({ id: "d999", kind: "no-such-thing", x: 0, z: 0, r: 0 }, { id: "bad", kind: "stool", x: 0, z: 0, r: 0 }, { id: "d998", kind: "stool", x: 0, z: 0, r: 7 });
  raw.chest = { items: { "health-potion": 2, "Bad Key!": 3 }, gear: [{ id: "g-1", base: "nope" }] };
  const p = normalizeProgress({ ...defaultProgress(), house: { type: "hut", registered: "capital", condition: 100, access: "friends", invites: [], boughtAt: 1, decor: raw } });
  const back = p.house!.decor!;
  assert.equal(back.items.length, d.items.length);
  assert.deepEqual(back.chest, { items: { "health-potion": 2 }, gear: [] });
  assert.ok(back.seq >= d.seq);
  assert.equal(useOf(DECOR.bed_single_A!, "bed")?.spots.length, 1);
  // Arranged for another house type: dropped (an upgrade rearranges it).
  assert.equal(normalizeProgress({ ...defaultProgress(), house: { type: "cottage", registered: "capital", condition: 100, access: "friends", invites: [], boughtAt: 1, decor: raw } }).house?.decor, undefined);
});


test("Atomic decor gifts cannot double-deliver, cannot reuse the same request for another item, and roll back failures", async () => {
  const standalone = memoryServices();
  standalone.legends.set("gift-atomic-a", { name: "A", classId: "swordsman", appearance: DEFAULT_APPEARANCE });
  standalone.legends.set("gift-atomic-b", { name: "B", classId: "swordsman", appearance: DEFAULT_APPEARANCE });
  const homeA = seedDecor("hut");
  homeA.stored.push({ id: "d999", kind: "stool" });
  homeA.seq = 1000;
  const homeB = seedDecor("hut");
  const ownership = { type: "hut" as const, registered: "capital" as const, condition: 100, access: "public" as const, invites: [], boughtAt: Date.now() };
  const a = defaultProgress(), b = defaultProgress();
  a.house = { ...ownership, decor: homeA };
  b.house = { ...ownership, decor: homeB };
  standalone.progress.set("gift-atomic-a", a);
  standalone.progress.set("gift-atomic-b", b);
  const transfer = { id: "dg-atomic-test-1", from: "gift-atomic-a", to: "gift-atomic-b", kind: "stool" };
  const rule: Parameters<typeof standalone.store.sendDecorGift>[1] = (from, to) => {
    const senderHouse = normalizeHouse(from.house)!;
    const receiverHouse = normalizeHouse(to.house)!;
    const item = senderHouse.decor!.stored.find((i) => i.id === "d999");
    if (!item) return { ok: false, error: "Furniture was already sent." };
    const sender = structuredClone(from), recipient = structuredClone(to);
    sender.house = { ...senderHouse, decor: { ...senderHouse.decor!, stored: senderHouse.decor!.stored.filter((i) => i.id !== item.id) } };
    recipient.house = { ...receiverHouse, gifts: [...(receiverHouse.gifts ?? []), { kind: item.kind, from: "A", at: 100 }] };
    return { ok: true, from: sender, to: recipient };
  };
  const sent = await standalone.store.sendDecorGift(transfer, rule);
  assert.equal(sent.ok, true);
  if (!sent.ok) return;
  assert.equal(sent.duplicate, false);
  assert.equal(normalizeHouse(sent.from.house)!.decor!.stored.some((i) => i.id === "d999"), false);
  assert.equal(normalizeHouse(sent.to.house)!.gifts?.length, 1);
  const repeated = await standalone.store.sendDecorGift(transfer, rule);
  assert.equal(repeated.ok, true);
  if (repeated.ok) {
    assert.equal(repeated.duplicate, true);
    assert.equal(normalizeHouse(repeated.to.house)!.gifts?.length, 1);
  }
  assert.equal((await standalone.store.sendDecorGift({ ...transfer, kind: "lamp" }, rule)).ok, false);
  const invalid = await standalone.store.sendDecorGift({ ...transfer, id: "dg-atomic-test-2" }, () => ({ ok: false, error: "Recipient has no room" }));
  assert.equal(invalid.ok, false);
  assert.equal(normalizeHouse(standalone.progress.get("gift-atomic-b")!.house)!.gifts?.length, 1);
});


test("House furniture approach is server-authoritative and moves only the requesting Legend to a clear spot", async () => {
  legend("approach-owner", "Approacher");
  legend("approach-visitor", "ApproachGuest");
  const plot = plotById("a-08");
  const owner = await capital("approach-owner", plot.sign);
  const visitor = await capital("approach-visitor", plot.sign);
  await ownHouse(owner, plot.id, "cottage");
  await goIn(owner, plot, "cottage");
  await goIn(visitor, plot, "cottage");
  const target = owner.view!.items.find((i) => !!DECOR[i.kind] && (DECOR[i.kind]!.uses.length > 0))!;
  const visitorWas = { x: presence(visitor).x, z: presence(visitor).z };
  const started = await op(owner, { op: "approach", id: target.id });
  assert.ok(started.ok && started.approach, JSON.stringify(started));
  if (started.ok && started.approach) {
    assert.equal(presence(owner).x, started.approach.x);
    assert.equal(presence(owner).z, started.approach.z);
    assert.ok(insideSafe(owner, target), "owner ends near the target");
  }
  assert.equal(presence(visitor).x, visitorWas.x, "a furniture request must not teleport visitors");
  assert.equal(presence(visitor).z, visitorWas.z);
  assert.equal((await op(visitor, { op: "approach", id: "d-does-not-exist" })).ok, false, "invalid item rejected");
  owner.room.leave();
  visitor.room.leave();
  await sleep(250);
});

function insideSafe(c: Cap, item: PlacedDecor) {
  const plot = plotById(c.view!.plotId);
  const origin = interiorOrigin(plot);
  const def = DECOR[item.kind]!;
  const r = footprint(def, item);
  const x = presence(c).x - origin.x, z = presence(c).z - origin.z;
  return x >= r.x0 - 2.3 && x <= r.x1 + 2.3 && z >= r.z0 - 2.3 && z <= r.z1 + 2.3;
}


test("Three WebSocket Legends defend one capital invasion; contributions credit each, houses stay safe and PvP remains off", async () => {
  const ids = ["raid-live-1", "raid-live-2", "raid-live-3"] as const;
  ids.forEach((id, i) => legend(id, ["RaiderOne", "RaiderTwo", "RaiderThree"][i]!, 80_000));
  const hireAt = Date.now();
  progressOf(ids[0]).apprentice = {
    id: "ap-raidtest12345", trainer: "kaelan", rank: 6, hiredAt: hireAt,
    expiresAt: hireAt + 86_400_000,
  };
  const players: Cap[] = [];
  try {
    for (const id of ids) players.push(await capital(id, town.spawn));
    const room = capRoom(players[0]!);
    assert.ok(room.state.guards.has("ap-raidtest12345"), "hired capital guard is visible to all clients");
    const plot = plotById("a-08");
    await ownHouse(players[0]!, plot.id, "hut");
    const beforeCondition = progressOf(ids[0]).house!.condition;
    const started = capitalInvasions().trigger(Date.now());
    assert.ok(started, "admin / server schedule starts a capital raid");
    await waitFor(() => room.state.invaders.size === CAPITAL_INVASION.invadersPerCopy, 5000, "invasion spawn");
    assert.equal(room.state.invasionEndsAt > Date.now(), true, "event timer synchronized across clients");
    const invaderId = [...room.state.invaders.keys()][0]!;
    const before = ids.map((id) => ({ xp: progressOf(id).xp, nexium: progressOf(id).nexium, seals: progressOf(id).invasionSeals ?? 0 }));
    // 2D/mobile support requests are actual client messages and cannot carry damage, currency or PvP targets.
    for (const player of players) {
      const response = await req<{ ok: boolean; damage?: number }>(player, INVASION_MESSAGES.support, { damage: 999_999, victimId: players[0]!.room.sessionId });
      assert.equal(response.ok, true, "all three clients contribute using server-owned strength");
      assert.equal(response.damage, CAPITAL_INVASION.supportDamage, "client-supplied power ignored");
    }
    const firstEnemy = room.state.invaders.get(invaderId);
    assert.ok(firstEnemy && firstEnemy.hp < firstEnemy.maxHp, "all three attacks reached same invader");
    // A server-side Denizen deals the killing blow. It must not steal each Legend's reward.
    (room as unknown as { hitInvader(id: string, damage: number, uid: null, denizen: boolean): void })
      .hitInvader(invaderId, 50_000, null, true);
    await waitFor(() => ids.every((id, i) =>
      (progressOf(id).invasionSeals ?? 0) === before[i]!.seals + CAPITAL_INVASION.playerSealsPerKill), 6000, "all participant rewards");
    ids.forEach((id, i) => {
      const after = progressOf(id);
      assert.ok(after.xp > before[i]!.xp, id + " earns XP");
      assert.equal(after.nexium, before[i]!.nexium + CAPITAL_INVASION.playerNexiumPerKill, id + " earns Nexium once");
      assert.equal(after.invasionSeals, before[i]!.seals + CAPITAL_INVASION.playerSealsPerKill, id + " earns reward token once");
    });
    assert.equal(progressOf(ids[0]).house!.condition, beforeCondition, "capital house is never damaged");
    // No player-to-player target is accepted in the capital invasion strike protocol.
    const reply = await req<{ ok: boolean }>(players[0]!, INVASION_MESSAGES.strike, { id: players[1]!.room.sessionId });
    assert.equal(reply.ok, false, "an actual Legend cannot be targeted as a capital invader");
    assert.equal(room.state.legends.get(players[1]!.room.sessionId)!.raidHp, 100, "other Legend remains untouched");
  } finally {
    for (const player of players) player.room.leave();
    capitalInvasions().stop();
    await sleep(200);
  }
});
