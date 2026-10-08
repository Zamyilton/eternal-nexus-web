// Name shortcuts and duels with real WebSocket players (in-memory store):
// several Legends with similar names spread over two copies of the capital
// and offline; the start of a name for invites, whispers, friend requests and
// duels; pickers; who never shows (blocked either way); the friend search's
// order and its 3-letter rule; the search rate limit; and a duel in the wilds
// from challenge to the sparing blow.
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
  type DuelOffer,
  type DuelState,
  type GateResponse,
  type NameSearchResponse,
  type SocialResponse,
  type SocialState,
  type WildsWelcome,
} from "@eternal-nexus/shared";
import { memoryServices } from "./memoryStore";
import type { WildsRoom } from "./rooms/WildsRoom";
import { makeServer } from "./server";
import { setServices } from "./services";
import { sky } from "./world/sky";
import { WorldEvents, resetWorldEvents, worldEvents } from "./world/events";

const PORT = 25711;
const mem = memoryServices();
setServices(mem);
sky().forceNight = false;
resetWorldEvents(new WorldEvents());
const server = makeServer();

const PEOPLE: Array<[string, string, ClassId, number]> = [
  ["seek", "Seeker", "swordsman", 12],
  ["deb1", "debbielichythebest", "mage", 9],
  ["deb2", "Debrawen", "merchant", 14],
  ["deb3", "Debonair", "swordsman", 21],
  ["deb4", "Debtor", "mage", 7],
  ["deb5", "Deborah", "merchant", 5],
  ["deb6", "Debussy", "mage", 11],
  ["deb7", "Debacle", "swordsman", 30],
  ["dag", "Dagny", "merchant", 3],
  ["duA", "Duellist", "swordsman", 15],
  ["duB", "Duelwise", "mage", 15],
  ["duC", "Dunmore", "merchant", 15],
];
for (const [uid, name, classId, level] of PEOPLE) {
  mem.legends.set(uid, { name, classId, appearance: DEFAULT_APPEARANCE });
  const p = defaultProgress();
  Object.assign(p.stats, { hp: 30, defense: 12, strength: 30, intelligence: 30, luck: 10 });
  mem.progress.set(uid, { ...p, level, nexium: 100, grants: { initialSpawn: true, levelGrant: true, controlsCard: true } });
}
// Debtor blocked the seeker; the seeker blocked Deborah; Debacle (offline) blocked the seeker.
mem.blocks.set("deb4", [{ uid: "seek", name: "Seeker" }]);
mem.blocks.set("seek", [{ uid: "deb5", name: "Deborah" }]);
mem.blocks.set("deb7", [{ uid: "seek", name: "Seeker" }]);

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

function clientFor(uid: string) {
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  return c;
}

interface Player {
  uid: string;
  room: Room;
  state: SocialState | null;
  notices: string[];
}

async function capital(uid: string, roomId?: string): Promise<Player> {
  const room = roomId ? await clientFor(uid).joinById(roomId) : await clientFor(uid).joinOrCreate("aetheria");
  const p: Player = { uid, room, state: null, notices: [] };
  room.onMessage(SOCIAL_MESSAGES.state, (s: SocialState) => (p.state = s));
  room.onMessage(SOCIAL_MESSAGES.notice, (n: { text: string }) => p.notices.push(n.text));
  room.onMessage("*", () => {});
  await room.request(HUB_MESSAGES.hello);
  await waitFor(() => p.state !== null, 3000, `${uid}'s social state`);
  return p;
}

const ask = <T = SocialResponse>(p: { room: Room }, type: string, body: unknown = {}) => p.room.request(type, body) as Promise<T>;
const names = (r: object) => ((r as { choices?: Array<{ name: string }> }).choices ?? []).map((c) => c.name);

let copyA: Player[] = [];
let copyB: Player[] = [];

test("Similar names in two copies of the capital: the start of a name invites, whispers and befriends; several make a picker", async () => {
  const seeker = await capital("seek");
  const a = seeker.room.roomId;
  // A second copy of the capital.
  const other = await matchMaker.createRoom("aetheria", {});
  copyA = [seeker, await capital("deb1", a), await capital("deb4", a), await capital("deb5", a), await capital("dag", a)];
  copyB = [await capital("deb2", other.roomId)];
  assert.notEqual(copyB[0]!.room.roomId, a);

  // "deb" in this copy: Debbie only (Debtor blocked the seeker, the seeker blocked Deborah; Debrawen is in another copy).
  const inv = await ask(seeker, SOCIAL_MESSAGES.invite, { name: "deb" });
  assert.deepEqual(inv, { ok: true, note: "Invited debbielichythebest to your party." });
  // Case doesn't matter.
  assert.equal((await ask(seeker, SOCIAL_MESSAGES.invite, { name: "DEBBIE" })).ok, true);

  // A second "deb" arrives here: now a picker, nearest names first, blocked ones never in it.
  copyA.push(await capital("deb6", a));
  const two = await ask(seeker, SOCIAL_MESSAGES.invite, { name: "Deb" });
  assert.equal(two.ok, false);
  assert.deepEqual(names(two), ["Debussy", "debbielichythebest"]);
  assert.ok(!two.ok && two.error.includes("Pick one"));
  const pick = !two.ok && two.choices ? two.choices[0]! : null;
  assert.deepEqual(pick, { name: "Debussy", classId: "mage", level: 11, where: "here" });
  // Picking re-asks with the full name.
  assert.deepEqual(await ask(seeker, SOCIAL_MESSAGES.invite, { name: "Debussy" }), { ok: true, note: "Invited Debussy to your party." });

  // Whispers: the start of a name only reaches this copy; the full name reaches anyone online.
  const far = await ask(seeker, SOCIAL_MESSAGES.whisper, { to: "debr", text: "hello" });
  assert.equal(far.ok, false, "Debrawen is in the other copy");
  await sleep(1100);
  assert.deepEqual(await ask(seeker, SOCIAL_MESSAGES.whisper, { to: "debrawen", text: "hello over there" }), { ok: true });
  await sleep(1100);
  assert.deepEqual(await ask(seeker, SOCIAL_MESSAGES.whisper, { to: "dag", text: "hi Dagny" }), { ok: true });
  await sleep(1100);
  const several = await ask(seeker, SOCIAL_MESSAGES.whisper, { to: "de", text: "hm" });
  assert.deepEqual(names(several), ["Debussy", "debbielichythebest"]);
  // A blocked Legend's exact name still says no (no hint which way).
  assert.equal((await ask(seeker, SOCIAL_MESSAGES.invite, { name: "Debtor" })).ok, false);
});

test("Friend search: this copy first, then other copies, then offline; 3 letters to look further; blocked either way never shows", async () => {
  const seeker = copyA[0]!;
  const short = await ask<NameSearchResponse>(seeker, SOCIAL_MESSAGES.search, { query: "de", purpose: "friend" });
  assert.ok(short.ok);
  assert.deepEqual(names(short), ["Debussy", "debbielichythebest"], "two letters: only here");
  assert.ok(short.ok && short.hint?.includes("3 letters"));

  const wide = await ask<NameSearchResponse>(seeker, SOCIAL_MESSAGES.search, { query: "DEB", purpose: "friend" });
  assert.ok(wide.ok);
  const got = wide.ok ? wide.choices.map((c) => `${c.name}:${c.where}`) : [];
  // Here (2), online in the other copy (Debrawen), offline (Debonair); never Debtor, Deborah or Debacle.
  assert.deepEqual(got, ["Debussy:here", "debbielichythebest:here", "Debrawen:online", "Debonair:offline"]);
  assert.equal(wide.ok && wide.choices.find((c) => c.name === "Debonair")?.level, 21);

  // Invites and whispers only look here.
  const inv = await ask<NameSearchResponse>(seeker, SOCIAL_MESSAGES.search, { query: "deb", purpose: "invite" });
  assert.deepEqual(names(inv), ["Debussy", "debbielichythebest"]);

  // A friend request by the start of a name: one match goes ahead (offline too), several make a picker.
  assert.deepEqual(await ask(seeker, SOCIAL_MESSAGES.friendRequest, { name: "debon" }), { ok: true, note: "Friend request sent to Debonair." });
  const pick = await ask(seeker, SOCIAL_MESSAGES.friendRequest, { name: "deb" });
  assert.equal(pick.ok, false);
  // (Debonair, asked already, still shows: only friends are left out.)
  assert.deepEqual(names(pick), ["Debussy", "debbielichythebest", "Debrawen", "Debonair"]);
  assert.equal((await ask(seeker, SOCIAL_MESSAGES.friendRequest, { name: "debac" })).ok, false, "Debacle blocked the seeker");
  const two = await ask(seeker, SOCIAL_MESSAGES.friendRequest, { name: "da" });
  assert.deepEqual(two, { ok: true, note: "Friend request sent to Dagny." }, "one match here, two letters");
});

test("Searching is rate-limited", async () => {
  const seeker = copyA[0]!;
  let refused = 0;
  for (let i = 0; i < 18; i++) {
    const r = await ask<NameSearchResponse>(seeker, SOCIAL_MESSAGES.search, { query: "d", purpose: "invite" });
    if (!r.ok) refused++;
  }
  assert.ok(refused >= 3, `refused ${refused}`);
  await Promise.all([...copyA, ...copyB].map((p) => p.room.leave()));
});

/* ---------- Duels ---------- */

interface Wild {
  uid: string;
  room: Room;
  welcome: WildsWelcome;
  offers: DuelOffer[];
  duel: DuelState[];
  blocked: string[];
  standing: unknown[];
}

async function intoForest(uid: string): Promise<Wild> {
  const { stand } = aetheriaTown().forestGate;
  mem.whereabouts.set(uid, { zone: "aetheria", leftBy: null, spots: { aetheria: { x: stand.x, z: stand.z, rotY: 0, at: Date.now() } }, updatedAt: Date.now() });
  const cap = await clientFor(uid).joinOrCreate("aetheria");
  cap.onMessage("*", () => {});
  await cap.request(HUB_MESSAGES.hello);
  const res = (await cap.request(WILDS_MESSAGES.gate, { gateId: "forest" })) as GateResponse;
  assert.ok(res.ok, JSON.stringify(res));
  await cap.leave();
  const room = await clientFor(uid).joinOrCreate("wilds", { zone: "forest", ticket: res.ticket });
  const w = { uid, room, offers: [], duel: [], blocked: [], standing: [] } as unknown as Wild;
  room.onMessage(WILDS_MESSAGES.duelOffer, (o: DuelOffer) => w.offers.push(o));
  room.onMessage(WILDS_MESSAGES.duelState, (d: DuelState) => w.duel.push(d));
  room.onMessage(WILDS_MESSAGES.blocked, (m: { text: string }) => w.blocked.push(m.text));
  room.onMessage(WILDS_MESSAGES.standing, (m: unknown) => w.standing.push(m));
  room.onMessage("*", () => {});
  w.welcome = (await room.request(DUNGEON_MESSAGES.hello)) as WildsWelcome;
  return w;
}

const local = (w: Wild) => matchMaker.getLocalRoomById(w.room.roomId) as unknown as WildsRoom;
const bodyOf = (w: Wild) => local(w).sim.players.get(w.welcome.playerId)!;
/** A blow from one Legend to another, as the sim deals them. */
const strike = (from: Wild, to: Wild, raw: number) =>
  (local(from).sim as unknown as { hurtFoe: (q: unknown, raw: number, crit: boolean, by: unknown) => void }).hurtFoe(bodyOf(to), raw, false, bodyOf(from));

test("A duel: challenged by the start of a name, accepted, a bubble keeps others out, the last blow spares, no karma", async () => {
  const a = await intoForest("duA");
  const b = await intoForest("duB");
  const c = await intoForest("duC");
  assert.equal(a.room.roomId, b.room.roomId);
  // Stand them together, out of the protection window.
  for (const w of [a, b, c]) {
    const p = bodyOf(w);
    p.x = bodyOf(a).x + (w === b ? 3 : w === c ? 5 : 0);
    p.z = bodyOf(a).z;
    p.shieldUntil = 0;
  }
  // "duel" matches two here (Duelwise, and the challenger's own name never counts): Duelwise alone.
  const ch = await ask(a, WILDS_MESSAGES.duelChallenge, { name: "duel" });
  assert.deepEqual(ch, { ok: true, note: "You challenged Duelwise to a duel." });
  await waitFor(() => b.offers.length > 0, 3000, "the offer");
  assert.equal(b.offers[0]!.from, "Duellist");
  // "du" from Dunmore's side: two to pick from.
  const many = await ask(c, WILDS_MESSAGES.duelChallenge, { name: "du" });
  assert.deepEqual(names(many), ["Duellist", "Duelwise"]);

  assert.deepEqual(await ask(b, WILDS_MESSAGES.duelReply, { id: b.offers[0]!.id, accept: true }), { ok: true });
  await waitFor(() => a.duel.length > 0 && b.duel.length > 0, 3000, "duel started");
  assert.equal(a.duel[0]!.kind, "started");

  // Before the countdown ends, nothing lands.
  const hp0 = bodyOf(b).hp;
  strike(a, b, 50);
  assert.equal(bodyOf(b).hp, hp0, "countdown");
  await sleep(DUEL.countdown * 1000 + 150);

  // An outsider can't get in.
  strike(c, b, 50);
  assert.equal(bodyOf(b).hp, hp0, "the bubble");
  await waitFor(() => c.blocked.length > 0, 3000, "nullified");
  assert.match(c.blocked[0]!, /duel/i);

  // Blows land between the two; the last one spares Duelwise on 1 HP and ends it.
  strike(a, b, 40);
  assert.ok(bodyOf(b).hp < hp0, "blows land");
  bodyOf(b).invulnerableUntil = 0;
  strike(a, b, 100_000);
  assert.equal(bodyOf(b).hp, 1);
  assert.equal(bodyOf(b).alive, true);
  await waitFor(() => a.duel.some((d) => d.kind === "ended") && b.duel.some((d) => d.kind === "ended"), 3000, "duel ended");
  assert.deepEqual(a.duel.at(-1), { kind: "ended", opponent: "Duelwise", outcome: "won", why: "defeated" });
  assert.deepEqual(b.duel.at(-1), { kind: "ended", opponent: "Duellist", outcome: "lost", why: "defeated" });
  // No karma or bounty for a duel.
  await sleep(300);
  assert.equal(mem.progress.get("duA")?.bounty, undefined);
  assert.equal(a.standing.length, 0);

  // After the duel, ordinary rules again (and a yield ends a new one at once).
  assert.equal((await ask(b, WILDS_MESSAGES.duelChallenge, { name: "Duellist" })).ok, true);
  await waitFor(() => a.offers.length > 0);
  assert.equal((await ask(a, WILDS_MESSAGES.duelReply, { id: a.offers[0]!.id, accept: true })).ok, true);
  assert.deepEqual(await ask(a, WILDS_MESSAGES.duelYield), { ok: true });
  await waitFor(() => b.duel.at(-1)?.kind === "ended");
  assert.deepEqual(b.duel.at(-1), { kind: "ended", opponent: "Duellist", outcome: "won", why: "yielded" });
  await Promise.all([a.room.leave(), b.room.leave(), c.room.leave()]);
});
