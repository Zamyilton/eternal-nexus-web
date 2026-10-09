// Duels anywhere and party sparring, with real WebSocket players (in-memory
// store). Canon "Duels": any Legend may challenge any other, anywhere, Safe
// Zones included; the other must accept; a bubble isolates the fight; no
// karma, no bounty, no loot or XP lost. The capital has no fighting, so a duel
// there forms a bubble (DuelRoom) at the spot; Terra and the wilds fight where
// the two stand (names.test.ts covers the wilds). Blocked Legends can't
// challenge; a challenge can be declined. Party sparring: blows land only once
// every member agrees, and never fell anyone.
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import {
  DEFAULT_APPEARANCE,
  DUEL,
  DUNGEON_MESSAGES,
  HUB_MESSAGES,
  SOCIAL_MESSAGES,
  WILDS_MESSAGES,
  aetheriaTown,
  defaultProgress,
  type ClassId,
  type DuelGo,
  type DuelOffer,
  type DuelState,
  type DuelWelcome,
  type DungeonWelcome,
  type PartyTravelMessage,
  type ProgressDoc,
  type SocialResponse,
  type SocialState,
} from "@eternal-nexus/shared";
import type { DungeonSim, SimPlayer } from "./dungeon/sim";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";
import { sky } from "./world/sky";

const PORT = 25733;
const mem = memoryServices();
setServices(mem);
sky().forceNight = false;
const server = makeServer();

const PEOPLE: Array<[string, string, ClassId]> = [
  ["kes", "Kestrel", "swordsman"],
  ["lum", "Lumen", "mage"],
  ["orr", "Orrin", "merchant"],
  ["vex", "Vexa", "mage"],
  ["spa", "Sparrow", "swordsman"],
  ["spb", "Spindle", "mage"],
];
for (const [uid, name, classId] of PEOPLE) {
  mem.legends.set(uid, { name, classId, appearance: DEFAULT_APPEARANCE });
  const p = defaultProgress();
  Object.assign(p.stats, { hp: 40, defense: 20, strength: 30, intelligence: 30, luck: 10 });
  mem.progress.set(uid, { ...p, level: 12, nexium: 500, checkpointFloor: 10, grants: { initialSpawn: true, levelGrant: true, controlsCard: true } });
}
// Vexa blocked Kestrel.
mem.blocks.set("vex", [{ uid: "kes", name: "Kestrel" }]);

before(() => server.listen(PORT));
after(() => server.gracefullyShutdown(false));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check: () => boolean, ms = 5000, what = "condition") {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}

function clientFor(uid: string) {
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  return c;
}

interface Who {
  uid: string;
  room: Room;
  state: SocialState | null;
  notices: string[];
  offers: DuelOffer[];
  duel: DuelState[];
  go: DuelGo | null;
  travel: PartyTravelMessage | null;
}

function listen(w: Who, room: Room) {
  w.room = room;
  room.onMessage(SOCIAL_MESSAGES.state, (s: SocialState) => (w.state = s));
  room.onMessage(SOCIAL_MESSAGES.notice, (n: { text: string }) => w.notices.push(n.text));
  room.onMessage(SOCIAL_MESSAGES.travel, (t: PartyTravelMessage) => (w.travel = t));
  room.onMessage(WILDS_MESSAGES.duelOffer, (o: DuelOffer) => w.offers.push(o));
  room.onMessage(WILDS_MESSAGES.duelState, (d: DuelState) => w.duel.push(d));
  room.onMessage(WILDS_MESSAGES.duelGo, (g: DuelGo) => (w.go = g));
  room.onMessage("*", () => {});
}

/** Into the capital, all at the same spot of the plaza. */
async function capital(uid: string, roomId?: string): Promise<Who> {
  const spawn = aetheriaTown().spawn;
  mem.whereabouts.set(uid, { zone: "aetheria", leftBy: null, spots: { aetheria: { x: spawn.x, z: spawn.z, rotY: 0, at: Date.now() } }, updatedAt: Date.now() });
  const room = roomId ? await clientFor(uid).joinById(roomId) : await clientFor(uid).joinOrCreate("aetheria");
  const w = { uid, state: null, notices: [], offers: [], duel: [], go: null, travel: null } as unknown as Who;
  listen(w, room);
  await room.request(HUB_MESSAGES.hello);
  await waitFor(() => w.state !== null, 3000, `${uid}'s social state`);
  return w;
}

const ask = <T = SocialResponse>(w: { room: Room }, type: string, body: unknown = {}) => w.room.request(type, body) as Promise<T>;
const progressOf = (uid: string) => structuredClone(mem.progress.get(uid)!) as ProgressDoc;
/** What a duel must never touch: Nexium, XP, level, gear and items, karma and bounty. */
const stakes = (p: ProgressDoc) => ({ nexium: p.nexium, xp: p.xp, level: p.level, gear: p.gear.length, inventory: p.inventory, bounty: p.bounty, karma: (p as { karma?: number }).karma });

/** The fight inside a room (Terra or a duel bubble), and a blow between two of its Legends as the sim deals them. */
type FightRoom = { sim: DungeonSim & { hurtFoe(q: SimPlayer, raw: number, crit: boolean, by: SimPlayer): void }; state: { legends: Map<string, { duel?: string }> } };
const fight = (roomId: string) => matchMaker.getLocalRoomById(roomId) as unknown as FightRoom;
function strike(roomId: string, fromId: string, toId: string, raw: number) {
  const r = fight(roomId);
  const to = r.sim.players.get(toId)!;
  to.invulnerableUntil = 0;
  to.shieldUntil = 0;
  r.sim.hurtFoe(to, raw, false, r.sim.players.get(fromId)!);
}

test("A duel in the capital (a Safe Zone): blocked can't challenge, decline, accept, a bubble at the spot, nobody else gets in, the last blow spares, nothing lost", async () => {
  const kes = await capital("kes");
  const lum = await capital("lum", kes.room.roomId);
  const orr = await capital("orr", kes.room.roomId);
  const vex = await capital("vex", kes.room.roomId);

  // Blocked either way: no challenge (and no hint which way).
  assert.deepEqual(await ask(vex, WILDS_MESSAGES.duelChallenge, { name: "Kestrel" }), { ok: false, error: "You can't challenge Kestrel." });
  assert.deepEqual(await ask(kes, WILDS_MESSAGES.duelChallenge, { name: "Vexa" }), { ok: false, error: "You can't challenge Vexa." });

  // Declined.
  assert.deepEqual(await ask(kes, WILDS_MESSAGES.duelChallenge, { name: "Lum" }), { ok: true, note: "You challenged Lumen to a duel." });
  await waitFor(() => lum.offers.length === 1, 3000, "the offer");
  assert.deepEqual(await ask(lum, WILDS_MESSAGES.duelReply, { id: lum.offers[0]!.id, accept: false }), { ok: true });
  await waitFor(() => kes.notices.some((n) => /declined your duel/.test(n)), 3000, "declined");
  assert.equal(kes.go, null);

  // Accepted: a bubble forms at the spot, the two are sent its room and a ticket each.
  const before = { kes: stakes(progressOf("kes")), lum: stakes(progressOf("lum")) };
  assert.equal((await ask(kes, WILDS_MESSAGES.duelChallenge, { name: "Lumen" })).ok, true);
  await waitFor(() => lum.offers.length === 2, 3000, "the second offer");
  assert.deepEqual(await ask(lum, WILDS_MESSAGES.duelReply, { id: lum.offers[1]!.id, accept: true }), { ok: true });
  await waitFor(() => kes.go !== null && lum.go !== null, 3000, "the bubble");
  assert.equal(kes.go!.roomId, lum.go!.roomId);
  assert.notEqual(kes.go!.ticket, lum.go!.ticket);
  assert.equal(kes.go!.opponent, "Lumen");
  assert.ok(kes.go!.ring.r >= DUEL.capitalMinRadius && kes.go!.ring.r <= DUEL.capitalRadius);
  // Onlookers see the dome and the two names.
  const hub = matchMaker.getLocalRoomById(kes.room.roomId) as unknown as { state: { bubbles: Map<string, { a: string; b: string; r: number }> } };
  assert.equal(hub.state.bubbles.size, 1);
  assert.deepEqual([...hub.state.bubbles.values()].map((b) => [b.a, b.b]), [["Kestrel", "Lumen"]]);
  // Already in one: no second duel.
  assert.equal((await ask(kes, WILDS_MESSAGES.duelChallenge, { name: "Orrin" })).ok, true, "a challenge can be sent…");
  await waitFor(() => orr.offers.length === 1);
  const second = await ask(orr, WILDS_MESSAGES.duelReply, { id: orr.offers[0]!.id, accept: true });
  assert.deepEqual(second, { ok: false, error: "One of you is already in a duel." }, "…but not fought while the bubble stands");

  // Into the bubble (as their clients do on duelGo). Nobody else gets in, not even with a ticket that isn't theirs.
  const roomId = kes.go!.roomId;
  await assert.rejects(clientFor("orr").joinById(roomId, { ticket: kes.go!.ticket }));
  const into = async (w: Who) => {
    const ticket = w.go!.ticket;
    await w.room.leave();
    const room = await clientFor(w.uid).joinById(roomId, { ticket });
    w.duel = [];
    listen(w, room);
    const welcome = (await room.request(WILDS_MESSAGES.duelState)) as DuelWelcome;
    assert.equal(welcome.opponent, w === kes ? "Lumen" : "Kestrel");
    return (await room.request(DUNGEON_MESSAGES.hello)) as DungeonWelcome;
  };
  const wk = await into(kes);
  const wl = await into(lum);
  await waitFor(() => kes.duel.some((d) => d.kind === "started") && lum.duel.some((d) => d.kind === "started"), 3000, "the countdown");

  // During the countdown nothing lands; then blows do; the last one spares Lumen on 1 HP and ends it.
  const r = fight(roomId);
  const lumBody = r.sim.players.get(wl.playerId)!;
  const hp0 = lumBody.hp;
  strike(roomId, wk.playerId, wl.playerId, 50);
  assert.equal(lumBody.hp, hp0, "countdown");
  await sleep(DUEL.countdown * 1000 + 150);
  strike(roomId, wk.playerId, wl.playerId, 50);
  assert.ok(lumBody.hp < hp0, "blows land");
  strike(roomId, wk.playerId, wl.playerId, 1_000_000);
  assert.equal(lumBody.hp, 1);
  assert.equal(lumBody.alive, true);
  await waitFor(() => kes.duel.some((d) => d.kind === "ended") && lum.duel.some((d) => d.kind === "ended"), 3000, "the end");
  assert.deepEqual(kes.duel.at(-1), { kind: "ended", opponent: "Lumen", outcome: "won", why: "defeated" });
  assert.deepEqual(lum.duel.at(-1), { kind: "ended", opponent: "Kestrel", outcome: "lost", why: "defeated" });

  // The dome comes down in the capital; nothing was won or lost.
  await waitFor(() => hub.state.bubbles.size === 0, 3000, "the dome comes down");
  await sleep(200);
  assert.deepEqual({ kes: stakes(progressOf("kes")), lum: stakes(progressOf("lum")) }, before);
  await Promise.all([kes.room.leave(), lum.room.leave(), orr.room.leave(), vex.room.leave()]);
});

test("Party sparring and a duel in Terra: blows land only once every member agrees, never fell; a duel on the floor; nothing lost", async () => {
  const spa = await capital("spa");
  const spb = await capital("spb", spa.room.roomId);
  // A party of two.
  assert.equal((await ask(spa, SOCIAL_MESSAGES.invite, { name: "Spindle" })).ok, true);
  await waitFor(() => (spb.state?.invites.length ?? 0) > 0);
  assert.equal((await ask(spb, SOCIAL_MESSAGES.inviteReply, { id: spb.state!.invites[0]!.id, accept: true })).ok, true);
  await waitFor(() => spa.state?.party?.members.length === 2, 3000, "the party");
  // Sparring needs everyone: one agreeing isn't enough.
  assert.deepEqual(await ask(spa, SOCIAL_MESSAGES.spar, { on: true }), { ok: true });
  await waitFor(() => spa.state?.party?.spar.agreed.length === 1);
  assert.equal(spa.state!.party!.spar.on, false);
  assert.deepEqual(await ask(spb, SOCIAL_MESSAGES.spar, { on: true }), { ok: true });
  await waitFor(() => spa.state?.party?.spar.on === true, 3000, "sparring on");
  assert.deepEqual(spa.state!.party!.spar.agreed.sort(), ["Sparrow", "Spindle"]);

  // To Terra together (the leader at the Portal Gate).
  const hub = matchMaker.getLocalRoomById(spa.room.roomId) as unknown as { state: { legends: Map<string, { x: number; z: number }> } };
  Object.assign(hub.state.legends.get(spa.room.sessionId)!, aetheriaTown().portal.stand);
  assert.deepEqual(await ask(spa, SOCIAL_MESSAGES.partyRun, { start: 1 }), { ok: true });
  await waitFor(() => spa.travel !== null && spb.travel !== null, 3000, "travel");
  const { roomId, start } = spa.travel!;
  const ids = new Map<string, string>();
  for (const w of [spa, spb]) {
    await w.room.leave();
    const room = await clientFor(w.uid).joinById(roomId, { start });
    listen(w, room);
    ids.set(w.uid, ((await room.request(DUNGEON_MESSAGES.hello)) as DungeonWelcome).playerId);
  }
  // (After the portal fee: from here on, nothing may change hands.)
  await sleep(200);
  const before = { spa: stakes(progressOf("spa")), spb: stakes(progressOf("spb")) };
  const r = fight(roomId);
  await waitFor(() => r.sim.monsters.size > 0, 5000, "the first wave");
  // The monsters stand aside: this is about the two of them.
  for (const m of r.sim.monsters.values()) {
    m.damage = 0;
    m.speed = 0;
  }
  const a = r.sim.players.get(ids.get("spa")!)!;
  const b = r.sim.players.get(ids.get("spb")!)!;
  b.x = a.x + 2;
  b.z = a.z;
  b.fx.dodge = 0;

  // Sparring: a blow lands; the one that would fell leaves them on 1 HP.
  const hp0 = b.hp;
  strike(roomId, a.id, b.id, 40);
  assert.ok(b.hp < hp0, "sparring blows land");
  strike(roomId, a.id, b.id, 1_000_000);
  assert.equal(b.hp, 1);
  assert.equal(b.alive, true);

  // One stops agreeing: sparring is off, and nothing lands any more.
  assert.deepEqual(await ask(spb, SOCIAL_MESSAGES.spar, { on: false }), { ok: true });
  await waitFor(() => spa.state?.party?.spar.on === false, 3000, "sparring off");
  b.hp = b.maxHp;
  strike(roomId, a.id, b.id, 40);
  assert.equal(b.hp, b.maxHp, "no consent, no blow");

  // A duel on the floor (canon: anywhere): the bubble shows around them, and the last blow spares.
  assert.equal((await ask(spa, WILDS_MESSAGES.duelChallenge, { name: "Spindle" })).ok, true);
  await waitFor(() => spb.offers.length > 0, 3000, "the offer in Terra");
  assert.deepEqual(await ask(spb, WILDS_MESSAGES.duelReply, { id: spb.offers.at(-1)!.id, accept: true }), { ok: true });
  await waitFor(() => spa.duel.some((d) => d.kind === "started"), 3000, "started");
  await waitFor(() => r.state.legends.get(a.id)?.duel === b.id && r.state.legends.get(b.id)?.duel === a.id, 2000, "the bubble in the state");
  await sleep(DUEL.countdown * 1000 + 150);
  strike(roomId, a.id, b.id, 1_000_000);
  assert.equal(b.hp, 1);
  await waitFor(() => spb.duel.some((d) => d.kind === "ended"), 3000, "ended");
  assert.deepEqual(spb.duel.at(-1), { kind: "ended", opponent: "Sparrow", outcome: "lost", why: "defeated" });
  await waitFor(() => !r.state.legends.get(a.id)?.duel, 2000, "the bubble is gone");

  await sleep(200);
  const after = { spa: stakes(progressOf("spa")), spb: stakes(progressOf("spb")) };
  assert.deepEqual(after, before, "no karma, no bounty, nothing won or lost");
  await Promise.all([spa.room.leave(), spb.room.leave()]);
});
