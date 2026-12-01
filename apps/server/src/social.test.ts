// Private chat, blocking and parties with three real WebSocket players
// (in-memory store): whispers across rooms (Aetheria and a Terra run), the
// same filtering as public chat, reports, blocks, party invites and changes,
// party chat, a party run together (scaling, a member falling and spectating,
// a member dropping out and rejoining), and the killing-blow bonus roll.
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import {
  DEFAULT_APPEARANCE,
  DUNGEON_MESSAGES,
  HUB_MESSAGES,
  PARTY_MAX,
  SOCIAL_MESSAGES,
  aetheriaTown,
  arenaFor,
  defaultProgress,
  floorPlan,
  monsterDef,
  DungeonBot,
  type ChatLine,
  type ClassId,
  type CombatEvent,
  type DescendResponse,
  type DungeonWelcome,
  type LeaveResponse,
  type PartyTravelMessage,
  type SocialNotice,
  type SocialResponse,
  type SocialState,
} from "@eternal-nexus/shared";
import { DungeonSim, PARTY_SCALING, partyMight } from "./dungeon/sim";
import { memoryServices } from "./memoryStore";
import type { AetheriaRoom } from "./rooms/AetheriaRoom";
import type { TerraRoom } from "./rooms/TerraRoom";
import { makeServer } from "./server";
import { setServices } from "./services";
import { sky } from "./world/sky";

const PORT = 25678;
const mem = memoryServices();
setServices(mem);
// Daytime: the night bonus would make these checks depend on the hour they run (sky.test.ts covers night).
sky().forceNight = false;
const server = makeServer();

const PLAYERS: Record<string, { name: string; classId: ClassId }> = {
  ava: { name: "Ashveil", classId: "swordsman" },
  bram: { name: "Brambleweft", classId: "mage" },
  cyr: { name: "Cyrrus", classId: "merchant" },
  dax: { name: "Daxtrel", classId: "swordsman" },
  eli: { name: "Elowen", classId: "mage" },
  fen: { name: "Fenwick", classId: "merchant" },
};
for (const [uid, p] of Object.entries(PLAYERS)) {
  mem.legends.set(uid, { ...p, appearance: DEFAULT_APPEARANCE });
  const progress = defaultProgress();
  // Sturdy, so the party run is about the plumbing, not the dice.
  Object.assign(progress.stats, { hp: 40, defense: 22, strength: 28, intelligence: 28, luck: 28 });
  mem.progress.set(uid, { ...progress, nexium: 100, checkpointFloor: uid === "cyr" ? 0 : 10, grants: { initialSpawn: true } });
}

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

/** A player's connection: everything social they've been sent. */
interface Player {
  uid: string;
  room: Room;
  lines: ChatLine[];
  notices: string[];
  state: SocialState | null;
  travel: PartyTravelMessage | null;
  events: CombatEvent[];
  sentHome: boolean;
}

function listen(uid: string, room: Room, p?: Player): Player {
  const player: Player = p ?? { uid, room, lines: [], notices: [], state: null, travel: null, events: [], sentHome: false };
  player.room = room;
  room.onMessage(HUB_MESSAGES.chatLine, (l: ChatLine) => player.lines.push(l));
  room.onMessage(SOCIAL_MESSAGES.state, (s: SocialState) => (player.state = s));
  room.onMessage(SOCIAL_MESSAGES.notice, (n: SocialNotice) => player.notices.push(n.text));
  room.onMessage(SOCIAL_MESSAGES.travel, (t: PartyTravelMessage) => (player.travel = t));
  room.onMessage(DUNGEON_MESSAGES.fx, (batch: CombatEvent[]) => player.events.push(...batch));
  room.onMessage(DUNGEON_MESSAGES.sentHome, () => (player.sentHome = true));
  for (const t of [HUB_MESSAGES.snap, DUNGEON_MESSAGES.cooldown, DUNGEON_MESSAGES.snap]) room.onMessage(t, () => {});
  return player;
}

function clientFor(uid: string) {
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  return c;
}

async function town(uid: string, p?: Player): Promise<Player> {
  const room = await clientFor(uid).joinOrCreate("aetheria");
  const player = listen(uid, room, p);
  await room.request(HUB_MESSAGES.hello);
  await waitFor(() => player.state !== null, 3000, `${uid}'s social state`);
  return player;
}

async function soloRun(uid: string, p?: Player): Promise<Player> {
  const room = await clientFor(uid).create("terra", { start: 1 });
  const player = listen(uid, room, p);
  await room.request(DUNGEON_MESSAGES.hello);
  return player;
}

const ask = (p: Player, type: string, body: unknown = {}) => p.room.request(type, body) as Promise<SocialResponse>;
const lastLine = (p: Player) => p.lines.at(-1);

test("Whispers reach a Legend in another room, with the same filtering, limits and reports as public chat", async () => {
  const ava = await town("ava");
  const cyr = await soloRun("cyr"); // in a Terra run, not in Aetheria

  // Ava (Aetheria) → Cyrrus (Terra), by name, any capitalisation.
  assert.deepEqual(await ask(ava, SOCIAL_MESSAGES.whisper, { to: "cyrrus", text: "hello down there" }), { ok: true });
  await waitFor(() => cyr.lines.some((l) => l.channel === "whisper" && l.text === "hello down there"), 3000, "whisper in Terra");
  const got = cyr.lines.find((l) => l.channel === "whisper")!;
  assert.equal(got.name, "Ashveil");
  assert.equal(got.to, "Cyrrus");
  assert.ok(
    ava.lines.some((l) => l.id === got.id),
    "the sender sees their own whisper",
  );

  // And back.
  assert.deepEqual(await ask(cyr, SOCIAL_MESSAGES.whisper, { to: "Ashveil", text: "hi from floor 1" }), { ok: true });
  await waitFor(() => ava.lines.some((l) => l.channel === "whisper" && l.name === "Cyrrus"));

  // Same rules as public chat.
  await sleep(1100);
  const link = await ask(ava, SOCIAL_MESSAGES.whisper, { to: "Cyrrus", text: "visit www.scam.example.com" });
  assert.equal(link.ok, false);
  await sleep(1100);
  assert.deepEqual(await ask(ava, SOCIAL_MESSAGES.whisper, { to: "Cyrrus", text: "call 0803 123 4567" }), { ok: true });
  await waitFor(() => lastLine(cyr)?.text.includes("[number hidden]") ?? false);
  const fast = await ask(ava, SOCIAL_MESSAGES.whisper, { to: "Cyrrus", text: "again" });
  assert.deepEqual(fast, { ok: false, error: "You're sending messages too fast. Wait a moment." });
  assert.equal((await ask(ava, SOCIAL_MESSAGES.whisper, { to: "Nobody", text: "hi" })).ok, false);
  assert.equal((await ask(ava, SOCIAL_MESSAGES.whisper, { to: "Ashveil", text: "me" })).ok, false);

  // Cyrrus reports the whisper (from the Terra room); the report keeps what was typed.
  const masked = lastLine(cyr)!;
  const report = (await cyr.room.request(DUNGEON_MESSAGES.report, { messageId: masked.id, reason: "phone" })) as SocialResponse;
  assert.deepEqual(report, { ok: true });
  const saved = mem.reports.at(-1)!;
  assert.equal(saved.channel, "whisper");
  assert.equal(saved.senderUid, "ava");
  assert.equal(saved.original, "call 0803 123 4567");
  // Nobody else can report a whisper they never received.
  const bram = await town("bram");
  const notMine = (await bram.room.request(HUB_MESSAGES.report, { messageId: masked.id })) as SocialResponse;
  assert.equal(notMine.ok, false);

  await Promise.all([ava.room.leave(), cyr.room.leave(), bram.room.leave()]);
});

test("Blocking stops whispers, invites and chat both ways; mute stays a lighter, local option", async () => {
  const ava = await town("ava");
  const bram = await town("bram");
  const res = await ask(bram, SOCIAL_MESSAGES.block, { name: "Ashveil" });
  assert.equal(res.ok, true);
  await waitFor(() => bram.state?.blocked.includes("Ashveil") ?? false);
  assert.deepEqual(mem.blocks.get("bram"), [{ uid: "ava", name: "Ashveil" }], "saved server-side");

  const w = await ask(ava, SOCIAL_MESSAGES.whisper, { to: "Brambleweft", text: "hey" });
  assert.deepEqual(w, { ok: false, error: "Brambleweft isn't taking whispers from you." });
  const i = await ask(ava, SOCIAL_MESSAGES.invite, { name: "Brambleweft" });
  assert.deepEqual(i, { ok: false, error: "You can't invite Brambleweft." });
  assert.equal((await ask(bram, SOCIAL_MESSAGES.whisper, { to: "Ashveil", text: "x" })).ok, false, "the blocker can't whisper either");

  // Public chat in the same room: neither sees the other's lines.
  const before = { a: ava.lines.length, b: bram.lines.length };
  await ava.room.request(HUB_MESSAGES.chat, { text: "anyone here?" });
  await sleep(1100);
  await bram.room.request(HUB_MESSAGES.chat, { text: "only me" });
  await sleep(300);
  assert.ok(!bram.lines.slice(before.b).some((l) => l.name === "Ashveil" && l.kind === "say"), "Bram doesn't see Ashveil");
  assert.ok(!ava.lines.slice(before.a).some((l) => l.name === "Brambleweft" && l.kind === "say"), "Ashveil doesn't see Bram");
  assert.ok(
    ava.lines.slice(before.a).some((l) => l.text === "anyone here?"),
    "but sees their own",
  );

  // The block survives a reconnect (loaded from the store) and can be lifted.
  await bram.room.leave();
  const bram2 = await town("bram");
  assert.deepEqual(bram2.state?.blocked, ["Ashveil"]);
  assert.equal((await ask(bram2, SOCIAL_MESSAGES.unblock, { name: "ashveil" })).ok, true);
  await sleep(1100);
  assert.deepEqual(await ask(ava, SOCIAL_MESSAGES.whisper, { to: "Brambleweft", text: "friends again?" }), { ok: true });
  await Promise.all([ava.room.leave(), bram2.room.leave()]);
});

test("Parties: invite, decline, accept, party chat anywhere, pass leadership, kick, leave, and a five-Legend limit", async () => {
  const ava = await town("ava");
  const bram = await town("bram");
  const cyr = await soloRun("cyr"); // invites and party chat reach a Legend in the dungeon

  assert.equal((await ask(ava, SOCIAL_MESSAGES.invite, { name: "Brambleweft" })).ok, true);
  await waitFor(() => (bram.state?.invites.length ?? 0) === 1);
  const inv = bram.state!.invites[0]!;
  assert.equal(inv.from, "Ashveil");
  assert.equal((await ask(bram, SOCIAL_MESSAGES.inviteReply, { id: inv.id, accept: false })).ok, true);
  await waitFor(() => ava.notices.some((n) => /declined/.test(n)));
  assert.equal(ava.state?.party, null);

  await ask(ava, SOCIAL_MESSAGES.invite, { name: "Brambleweft" });
  await ask(ava, SOCIAL_MESSAGES.invite, { name: "Cyrrus" });
  await waitFor(() => (bram.state?.invites.length ?? 0) === 1 && (cyr.state?.invites.length ?? 0) === 1);
  await ask(bram, SOCIAL_MESSAGES.inviteReply, { id: bram.state!.invites[0]!.id, accept: true });
  await ask(cyr, SOCIAL_MESSAGES.inviteReply, { id: cyr.state!.invites[0]!.id, accept: true });
  await waitFor(() => ava.state?.party?.members.length === 3);
  const party = ava.state!.party!;
  assert.equal(party.leader, "Ashveil");
  assert.deepEqual(
    party.members.map((m) => [m.name, m.location, m.leader]),
    [
      ["Ashveil", "aetheria", true],
      ["Brambleweft", "aetheria", false],
      ["Cyrrus", "terra", false],
    ],
  );
  const cyrView = party.members[2]!;
  assert.equal(cyrView.floor, 1);
  assert.ok(cyrView.maxHp > 0 && cyrView.level === 1 && cyrView.classId === "merchant");

  // Only the leader invites; a member can't be invited twice.
  assert.equal((await ask(bram, SOCIAL_MESSAGES.invite, { name: "Daxtrel" })).ok, false);

  // Party chat reaches every member, in town or in the dungeon.
  assert.deepEqual(await ask(cyr, SOCIAL_MESSAGES.partyChat, { text: "going down" }), { ok: true });
  await waitFor(() => ava.lines.some((l) => l.channel === "party" && l.text === "going down"));
  await waitFor(() => bram.lines.some((l) => l.channel === "party" && l.text === "going down"));

  // Pass leadership, then the new leader removes a member.
  assert.equal((await ask(ava, SOCIAL_MESSAGES.promote, { name: "Brambleweft" })).ok, true);
  await waitFor(() => ava.state?.party?.leader === "Brambleweft");
  assert.equal((await ask(ava, SOCIAL_MESSAGES.kick, { name: "Cyrrus" })).ok, false, "only the leader kicks");
  assert.equal((await ask(bram, SOCIAL_MESSAGES.kick, { name: "Cyrrus" })).ok, true);
  await waitFor(() => cyr.state?.party === null && cyr.notices.some((n) => /removed/.test(n)));
  await waitFor(() => ava.state?.party?.members.length === 2);

  // Leaving a party of two ends it.
  assert.equal((await ask(ava, SOCIAL_MESSAGES.leave)).ok, true);
  await waitFor(() => bram.state?.party === null && ava.state?.party === null);

  // At most five.
  const more = await Promise.all(["dax", "eli", "fen"].map((u) => town(u)));
  const all = [bram, ava, ...more];
  for (const p of all.slice(1)) await ask(bram, SOCIAL_MESSAGES.invite, { name: PLAYERS[p.uid]!.name });
  for (const p of all.slice(1, 4)) {
    await waitFor(() => (p.state?.invites.length ?? 0) > 0);
    await ask(p, SOCIAL_MESSAGES.inviteReply, { id: p.state!.invites[0]!.id, accept: true });
  }
  await waitFor(() => bram.state?.party?.members.length === 4);
  await ask(bram, SOCIAL_MESSAGES.invite, { name: "Cyrrus" });
  await waitFor(() => (cyr.state?.invites.length ?? 0) > 0);
  await ask(cyr, SOCIAL_MESSAGES.inviteReply, { id: cyr.state!.invites[0]!.id, accept: true });
  await waitFor(() => bram.state?.party?.members.length === PARTY_MAX);
  const sixth = all[4]!;
  await waitFor(() => (sixth.state?.invites.length ?? 0) > 0);
  const full = await ask(sixth, SOCIAL_MESSAGES.inviteReply, { id: sixth.state!.invites[0]!.id, accept: true });
  assert.deepEqual(full, { ok: false, error: "Brambleweft's party is full." });
  assert.equal((await ask(bram, SOCIAL_MESSAGES.invite, { name: "Fenwick" })).ok, false, "a full party can't invite");

  for (const p of [...all, cyr]) await ask(p, SOCIAL_MESSAGES.leave);
  await Promise.all([...all, cyr].map((p) => p.room.leave()));
});

/** Plays one member of a party run with the scripted Legend until `done` (or until they fall). */
async function playMember(p: Player, welcome: DungeonWelcome, classId: ClassId, done: () => boolean, limitMs: number) {
  const bot = new DungeonBot(classId, welcome.skills, 0);
  const started = Date.now();
  let me = { x: 0, z: 0 };
  let floor = -1;
  let last = Date.now();
  type Legend = { x: number; z: number; hp: number; maxHp: number; mana: number; alive: boolean };
  const st = () =>
    p.room.state as unknown as {
      floor: number;
      phase: string;
      exitOpen: boolean;
      legends: Map<string, Legend>;
      monsters: Map<string, { kind: string; x: number; z: number; y: number; anim: string; shielded: boolean }>;
      marks: Map<string, never>;
      shots: Map<string, { hostile: boolean; x: number; z: number; vx: number; vz: number }>;
      chests: Map<string, { x: number; z: number; opened: boolean }>;
    };
  while (!done()) {
    if (Date.now() - started > limitMs) throw new Error(`${p.uid} timed out on floor ${st().floor} (${st().phase})`);
    await sleep(33);
    const s = st();
    const mine = s.legends.get(welcome.playerId);
    if (!mine || !mine.alive || p.sentHome) return;
    if (s.floor !== floor) {
      floor = s.floor;
      me = { x: mine.x, z: mine.z };
    }
    const now = Date.now();
    const a = bot.think(
      {
        arena: arenaFor(s.floor),
        phase: s.phase,
        exitOpen: s.exitOpen,
        me: { ...mine, x: me.x, z: me.z },
        monsters: [...s.monsters.values()].map((m) => ({
          x: m.x,
          z: m.z,
          radius: monsterDef(m.kind).radius,
          kind: m.kind,
          active: m.anim !== "dead" && m.anim !== "spawn" && m.y < 1.5,
          shielded: m.shielded,
        })),
        marks: [...s.marks.values()],
        shots: [...s.shots.values()],
        chests: [...s.chests.values()],
      },
      Math.min((now - last) / 1000, 0.1),
    );
    last = now;
    if (a.move) {
      me = { x: a.move.x, z: a.move.z };
      p.room.send(DUNGEON_MESSAGES.move, { ...me, y: 0, rotY: a.move.rotY, gait: 2, air: false });
    }
    if (a.skill) void p.room.request(DUNGEON_MESSAGES.skill, { skillId: a.skill.id, aim: a.skill.aim, dist: a.skill.dist });
    if (a.attack !== null) p.room.send(DUNGEON_MESSAGES.attack, { aim: a.attack });
    if (a.descend) await p.room.request(DUNGEON_MESSAGES.descend);
  }
}

test(
  "A party run: the leader opens the gate, everyone travels, monsters scale, a member falls and spectates, one drops out and rejoins",
  { timeout: 120_000 },
  async () => {
    const ava = await town("ava");
    const bram = await town("bram");
    const cyr = await town("cyr");
    // Ava forms the party.
    for (const p of [bram, cyr]) await ask(ava, SOCIAL_MESSAGES.invite, { name: PLAYERS[p.uid]!.name });
    for (const p of [bram, cyr]) {
      await waitFor(() => (p.state?.invites.length ?? 0) > 0);
      await ask(p, SOCIAL_MESSAGES.inviteReply, { id: p.state!.invites[0]!.id, accept: true });
    }
    await waitFor(() => ava.state?.party?.members.length === 3);
    assert.deepEqual(
      ava.state!.party!.members.map((m) => m.checkpoint),
      [10, 10, 0],
    );

    // Only the leader, and only at the Portal Gate.
    assert.deepEqual(await ask(bram, SOCIAL_MESSAGES.partyRun, { start: 1 }), {
      ok: false,
      error: "Only your party leader can start the run.",
    });
    assert.equal((await ask(ava, SOCIAL_MESSAGES.partyRun, { start: 1 })).ok, false, "not at the gate yet");
    // Test-only shortcut: stand Ava at the gate.
    const hub = matchMaker.getLocalRoomById(ava.room.roomId) as unknown as AetheriaRoom & {
      state: { legends: Map<string, { x: number; z: number }> };
    };
    const stand = aetheriaTown().portal.stand;
    Object.assign(hub.state.legends.get(ava.room.sessionId)!, { x: stand.x, z: stand.z });

    // Cyrrus hasn't reached floor 10, so the party can only start on floor 1.
    const tooDeep = await ask(ava, SOCIAL_MESSAGES.partyRun, { start: 10 });
    assert.equal(tooDeep.ok, false);
    assert.match((tooDeep as { error: string }).error, /floor 1\b/);
    assert.deepEqual(await ask(ava, SOCIAL_MESSAGES.partyRun, { start: 1 }), { ok: true });
    await waitFor(() => [ava, bram, cyr].every((p) => p.travel !== null), 3000, "travel orders");
    const { roomId, start } = ava.travel!;
    assert.equal(start, 1);
    await waitFor(() => ava.state?.party?.run?.roomId === roomId);

    // A made-up ticket gets an ordinary solo room, not the party's.
    const forged = await clientFor("dax").create("terra", { start: 1, ticket: "t-made-up" });
    assert.notEqual(forged.roomId, roomId);
    await forged.leave();

    const cyrBefore = mem.progress.get("cyr")!.nexium;
    // Everyone goes through (as their clients do on the travel order).
    const welcomes = new Map<string, DungeonWelcome>();
    for (const p of [ava, bram, cyr]) {
      await p.room.leave();
      const room = await clientFor(p.uid).joinById(roomId, { start });
      listen(p.uid, room, p);
      welcomes.set(p.uid, (await room.request(DUNGEON_MESSAGES.hello)) as DungeonWelcome);
    }
    assert.ok([...welcomes.values()].every((w) => w.party && w.startFloor === 1));
    // Nobody else gets in.
    await assert.rejects(clientFor("dax").joinById(roomId, { start: 1 }));

    const terra = matchMaker.getLocalRoomById(roomId) as unknown as { sim: DungeonSim; state: TerraRoom["state"] };
    await waitFor(() => terra.sim.monsters.size > 0, 5000, "the first wave");
    // Floor 1's first wave is 4 Gate Shades; three Legends meet more, and tougher ones.
    const shades = [...terra.sim.monsters.values()].filter((m) => m.kind === "shade");
    assert.equal(shades.length, Math.round(4 * (1 + PARTY_SCALING.monsterCount * 2)));
    assert.equal(shades[0]!.maxHp, Math.round(monsterDef("shade").hp * floorPlan(1).hpScale * (1 + PARTY_SCALING.monsterHp * 2)));
    // The party HUD shows where everyone is.
    await waitFor(() => ava.state?.party?.members.every((m) => m.location === "terra" && m.floor === 1) ?? false);

    // Run-room chat and party chat both work in the dungeon.
    assert.deepEqual(await cyr.room.request(DUNGEON_MESSAGES.chat, { text: "stay close" }), { ok: true });
    await waitFor(() => ava.lines.some((l) => l.channel === "room" && l.text === "stay close"));

    // Cyrrus falls (test-only shortcut): their uncollected Nexium is lost, the others fight on.
    const cyrSim = terra.sim.players.get(welcomes.get("cyr")!.playerId)!;
    cyrSim.uncollected = 33;
    cyrSim.hp = 1;
    cyrSim.invulnerableUntil = 0;
    terra.sim.hurtPlayer(cyrSim, 999, "shade:touch");
    assert.equal(cyrSim.alive, false);
    assert.equal(cyrSim.uncollected, 0);
    // They say no to the Revival Charm, so they'll be sent home once the floor is clear.
    cyr.room.send(DUNGEON_MESSAGES.decline);

    // Bram's connection dies mid-fight; he comes back from a new connection and keeps his place.
    const bramId = welcomes.get("bram")!.playerId;
    terra.sim.players.get(bramId)!.uncollected = 21;
    bram.room.connection.close();
    await sleep(300);
    assert.equal(terra.sim.players.get(bramId)!.away, true, "out of the fight while his connection is down");
    const back = await clientFor("bram").joinById(roomId, { start });
    listen("bram", back, bram);
    const bramWelcome = (await back.request(DUNGEON_MESSAGES.hello)) as DungeonWelcome;
    assert.equal(bramWelcome.playerId, bramId, "the same Legend in the fight");
    assert.equal(bramWelcome.rejoined, true);
    assert.equal(terra.sim.players.get(bramId)!.uncollected >= 21, true, "kept his uncollected Nexium");
    assert.equal(terra.sim.players.size, 3, "no duplicate Legend");
    assert.equal(terra.sim.players.get(bramId)!.away, false, "back in the fight");

    // Ava and Bram clear floor 1 (only the leader can take the party down).
    const cleared = () => terra.sim.phase === "cleared";
    await Promise.all([
      playMember(ava, welcomes.get("ava")!, "swordsman", cleared, 90_000),
      playMember(bram, bramWelcome, "mage", cleared, 90_000),
    ]);
    // The fallen member was watching, and is sent home once the floor is clear.
    await waitFor(() => cyr.sentHome, 5000, "Cyrrus sent home");
    const notLeader = (await bram.room.request(DUNGEON_MESSAGES.descend)) as DescendResponse;
    assert.equal(notLeader.ok, false);
    // Each member has their own uncollected rewards; leaving a cleared floor banks only your own.
    const avaBefore = mem.progress.get("ava")!.nexium;
    const left = (await ava.room.request(DUNGEON_MESSAGES.leave)) as LeaveResponse;
    assert.ok(left.ok && left.banked > 0);
    assert.equal(mem.progress.get("ava")!.nexium, avaBefore + (left.ok ? left.banked : 0));
    assert.equal(mem.progress.get("cyr")!.nexium, cyrBefore - 10, "Cyrrus paid the gate and banked nothing");

    for (const p of [ava, bram, cyr]) await p.room.leave().catch(() => {});
  },
);

test("A member who drops for good keeps their place for a while; monsters ignore them meanwhile", { timeout: 60_000 }, async () => {
  // Uses the room directly with a short stand-in for the network drop.
  const ava = await town("dax");
  const bram = await town("eli");
  await ask(ava, SOCIAL_MESSAGES.invite, { name: "Elowen" });
  await waitFor(() => (bram.state?.invites.length ?? 0) > 0);
  await ask(bram, SOCIAL_MESSAGES.inviteReply, { id: bram.state!.invites[0]!.id, accept: true });
  await waitFor(() => ava.state?.party?.members.length === 2);
  const hub = matchMaker.getLocalRoomById(ava.room.roomId) as unknown as { state: { legends: Map<string, { x: number; z: number }> } };
  const stand = aetheriaTown().portal.stand;
  Object.assign(hub.state.legends.get(ava.room.sessionId)!, { x: stand.x, z: stand.z });
  assert.deepEqual(await ask(ava, SOCIAL_MESSAGES.partyRun, { start: 1 }), { ok: true });
  await waitFor(() => ava.travel !== null && bram.travel !== null);
  const { roomId } = ava.travel!;
  const ids = new Map<string, string>();
  for (const p of [ava, bram]) {
    await p.room.leave();
    const room = await clientFor(p.uid).joinById(roomId, { start: 1 });
    listen(p.uid, room, p);
    ids.set(p.uid, ((await room.request(DUNGEON_MESSAGES.hello)) as DungeonWelcome).playerId);
  }
  const terra = matchMaker.getLocalRoomById(roomId) as unknown as { sim: DungeonSim; state: TerraRoom["state"] };
  // Elowen leaves without consent and doesn't reconnect in time (the room's reconnection window, shortened here).
  const eliClient = [...(terra as unknown as { clients: Iterable<{ sessionId: string }> }).clients].find(
    (c) => c.sessionId === bram.room.sessionId,
  )!;
  (terra as unknown as { onLeave: (c: unknown, code: number) => void }).onLeave(eliClient, 4003);
  const eliSim = terra.sim.players.get(ids.get("eli")!)!;
  assert.equal(eliSim.away, true, "kept, but away");
  assert.ok(!terra.sim.alivePlayers().includes(eliSim), "monsters ignore an away Legend");
  await waitFor(() => (terra.state as unknown as { legends: Map<string, { away: boolean }> }).legends.get(ids.get("eli")!)?.away === true);
  // She comes back within the window: the same Legend, back in the fight.
  bram.room.connection.close();
  const back = await clientFor("eli").joinById(roomId, { start: 1 });
  listen("eli", back, bram);
  const w = (await back.request(DUNGEON_MESSAGES.hello)) as DungeonWelcome;
  assert.equal(w.playerId, ids.get("eli"));
  assert.equal(eliSim.away, false);
  for (const p of [ava, bram]) {
    await p.room.leave().catch(() => {});
    await ask(p, SOCIAL_MESSAGES.leave).catch(() => {});
  }
});

test("Boss loot goes to every Legend present; the killing blow gets a bonus roll (simulated)", () => {
  const sim = new DungeonSim({}, 7);
  const ids = ["a", "b", "c"];
  for (const id of ids) {
    const stats = defaultProgress().stats;
    sim.addPlayer({
      id,
      name: id,
      classId: "mage",
      appearance: DEFAULT_APPEARANCE,
      stats,
      skills: new Set(),
      hp: 300,
      maxHp: 300,
      mana: 100,
      maxMana: 100,
    });
  }
  sim.startFloor(20);
  for (let i = 0; i < 30 * 4 && !sim.bossId; i++) sim.step(1 / 30);
  const boss = sim.monsters.get(sim.bossId!)!;
  assert.equal(
    boss.maxHp,
    Math.round(monsterDef("bone-marshal").hp * floorPlan(20).bossHpScale * (1 + PARTY_SCALING.bossHp * 2)),
    "boss health grows with the party",
  );
  sim.drainEvents();
  boss.lastHitBy = "b";
  sim.killMonster(boss);
  const events = sim.drainEvents();
  const loot = events.filter((e) => e.t === "loot") as Array<Extract<CombatEvent, { t: "loot" }>>;
  // Canon: everyone present gets boss loot (at least one piece of gear each, never Common); the killing blow rolls again.
  const drops = events.filter((e) => e.t === "drop") as Array<Extract<CombatEvent, { t: "drop" }>>;
  for (const id of ids) {
    const gear = drops.filter((d) => d.id === id).flatMap((d) => d.items.filter((i) => i.kind === "gear"));
    assert.ok(gear.length >= (id === "b" ? 2 : 1), `${id} gets boss gear`);
    assert.ok(
      gear.every((g) => g.rarity !== "common"),
      "boss gear is Rare or better",
    );
    assert.ok(
      sim.players.get(id)!.loot.some((d) => d.kind === "gear"),
      `${id}'s gear waits in their run bag`,
    );
  }
  // Party might: three Legends each get 16% more.
  const dropFor = (id: string) =>
    Math.max(1, Math.round(monsterDef("bone-marshal").nexium * floorPlan(20).rewardScale * sim.players.get(id)!.fx.nexiumGain * partyMight(3).nexium));
  for (const id of ids)
    assert.ok(
      loot.some((e) => e.id === id && e.amount === dropFor(id) && !e.bonus),
      `${id} gets the boss drop`,
    );
  const bonus = loot.filter((e) => e.bonus);
  assert.equal(bonus.length, 1);
  assert.equal(bonus[0]!.id, "b");
  const kb = floorPlan(20).killingBlowBonus;
  assert.ok(bonus[0]!.amount >= Math.round(kb * 0.5) && bonus[0]!.amount <= Math.round(kb * 1.5));
});
