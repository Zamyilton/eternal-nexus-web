// Shared Terra floors (CLAUDE.md, canon "any number of Legends may enter"):
// lone Legends and parties placed on one floor instance, kills paying the
// killing blow's party, blocks keeping Legends apart, and the way down opening
// for everyone once each group's leader is ready (or after the wait).
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import {
  DEFAULT_APPEARANCE,
  DUNGEON_MESSAGES,
  HUB_MESSAGES,
  SHARED_FLOOR,
  SOCIAL_MESSAGES,
  aetheriaTown,
  arenaFor,
  defaultProgress,
  maxVitals,
  type ClassId,
  type DescendResponse,
  type DungeonWelcome,
  type PartyTravelMessage,
  type SharedFloorResponse,
  type SocialResponse,
  type SocialState,
} from "@eternal-nexus/shared";
import { DungeonSim, type SimPlayer } from "./dungeon/sim";
import { memoryServices } from "./memoryStore";
import type { AetheriaRoom } from "./rooms/AetheriaRoom";
import { sharedFloorsForTests, type TerraRoom } from "./rooms/TerraRoom";
import { makeServer } from "./server";
import { setServices } from "./services";
import { sky } from "./world/sky";

/* ---------- The fight: who a kill pays ---------- */

function floorWith(ids: string[], groups?: Record<string, string>) {
  const sim = new DungeonSim(groups ? { groupOf: (p: SimPlayer) => groups[p.id] ?? "" } : {}, 11);
  const stats = defaultProgress().stats;
  const v = maxVitals(stats);
  for (const id of ids)
    sim.addPlayer({ id, name: id.toUpperCase(), classId: "swordsman", appearance: DEFAULT_APPEARANCE, stats, skills: new Set(), hp: v.hp, maxHp: v.hp, mana: v.mana, maxMana: v.mana });
  sim.startFloor(3);
  for (const p of sim.players.values()) p.uncollected = 0;
  return sim;
}

test("a shared floor: a monster's drops go to the killing blow's party; one party's floor pays everyone", () => {
  const groups = { a1: "party-a", a2: "party-a", lone: "solo:lone" };
  const shared = floorWith(["a1", "a2", "lone"], groups);
  const m = shared.spawn("shade", 0, 0, 0);
  m.lastHitBy = "lone";
  shared.killMonster(m);
  const paid = (sim: DungeonSim, id: string) => sim.players.get(id)!.uncollected;
  assert.ok(paid(shared, "lone") > 0, "the lone Legend took the kill");
  assert.equal(paid(shared, "a1") + paid(shared, "a2"), 0, "the other party gets nothing from a stolen kill");

  const m2 = shared.spawn("shade", 0, 0, 0);
  m2.lastHitBy = "a2";
  shared.killMonster(m2);
  assert.ok(paid(shared, "a1") > 0 && paid(shared, "a2") > 0, "a kill pays the killer's whole party");

  // Without groups (one party on the floor), everyone standing shares every kill, as before.
  const party = floorWith(["a1", "a2", "lone"]);
  const m3 = party.spawn("shade", 0, 0, 0);
  m3.lastHitBy = "lone";
  party.killMonster(m3);
  assert.ok(["a1", "a2", "lone"].every((id) => paid(party, id) > 0));
});

test("a shared floor: floor XP shares are measured within each party, not across strangers", () => {
  const sim = floorWith(["a1", "lone"], { a1: "party-a", lone: "solo:lone" });
  const [a1, lone] = [sim.players.get("a1")!, sim.players.get("lone")!];
  a1.floorDamage = 1000;
  lone.floorDamage = 10;
  const awards = sim.floorXp(false);
  const xp = (id: string) => awards.find((w) => w.player.id === id)!.xp;
  assert.equal(xp("lone"), xp("a1"), "a lone Legend carries their own group: a stronger stranger doesn't shrink their share");
});

/* ---------- The rooms ---------- */

const PORT = 25763;
const mem = memoryServices();
setServices(mem);
sky().forceNight = false;
const server = makeServer();

const PLAYERS: Record<string, { name: string; classId: ClassId }> = {
  sa: { name: "Saelith", classId: "swordsman" },
  sb: { name: "Brovan", classId: "mage" },
  sc: { name: "Corrin", classId: "merchant" },
  sd: { name: "Dumari", classId: "swordsman" },
  se: { name: "Esmeray", classId: "mage" },
};
for (const [uid, p] of Object.entries(PLAYERS)) {
  mem.legends.set(uid, { ...p, appearance: DEFAULT_APPEARANCE });
  const progress = defaultProgress();
  Object.assign(progress.stats, { hp: 40, defense: 22 });
  mem.progress.set(uid, { ...progress, nexium: 100, checkpointFloor: 10, grants: { initialSpawn: true } });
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

interface Player {
  uid: string;
  room: Room;
  state: SocialState | null;
  travel: PartyTravelMessage | null;
}

function listen(uid: string, room: Room, p?: Player): Player {
  const player: Player = p ?? { uid, room, state: null, travel: null };
  player.room = room;
  room.onMessage(SOCIAL_MESSAGES.state, (s: SocialState) => (player.state = s));
  room.onMessage(SOCIAL_MESSAGES.travel, (t: PartyTravelMessage) => (player.travel = t));
  for (const t of [HUB_MESSAGES.chatLine, SOCIAL_MESSAGES.notice, HUB_MESSAGES.snap, DUNGEON_MESSAGES.cooldown, DUNGEON_MESSAGES.snap, DUNGEON_MESSAGES.fx, DUNGEON_MESSAGES.sentHome])
    room.onMessage(t, () => {});
  room.onMessage("*", () => {});
  return player;
}

function clientFor(uid: string) {
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  return c;
}

async function town(uid: string): Promise<Player> {
  const room = await clientFor(uid).joinOrCreate("aetheria");
  const player = listen(uid, room);
  await room.request(HUB_MESSAGES.hello);
  await waitFor(() => player.state !== null, 3000, `${uid}'s social state`);
  return player;
}

const ask = <T = SocialResponse>(p: Player, type: string, body: unknown = {}) => p.room.request(type, body) as Promise<T>;

/** Through the gate into the floor they were placed on, as the client does. */
async function enter(p: Player, roomId: string, start: number): Promise<DungeonWelcome> {
  await p.room.leave();
  const room = await clientFor(p.uid).joinById(roomId, { start });
  listen(p.uid, room, p);
  return (await room.request(DUNGEON_MESSAGES.hello)) as DungeonWelcome;
}

type Floor = Pick<TerraRoom, "state" | "headcount" | "canAdmit"> & { sim: DungeonSim };

test("Shared floors: strangers and a party meet on one floor, blocks keep Legends apart, the way down opens together", { timeout: 60_000 }, async () => {
  const sa = await town("sa");
  const sb = await town("sb");
  const sc = await town("sc");
  const sd = await town("sd");
  const se = await town("se");

  // Esmeray blocks Saelith: they're never placed on the same floor.
  assert.equal((await ask(se, SOCIAL_MESSAGES.block, { name: "Saelith" })).ok, true);

  // Saelith goes alone onto a shared floor 1: a new one.
  const first = await ask<SharedFloorResponse>(sa, HUB_MESSAGES.terraShared, { start: 1 });
  assert.ok(first.ok);
  assert.equal(first.others, 0);
  // Brovan joins the same floor (Saelith counts, still on the way).
  const second = await ask<SharedFloorResponse>(sb, HUB_MESSAGES.terraShared, { start: 1 });
  assert.ok(second.ok && second.roomId === first.roomId);
  assert.equal(second.others, 1);
  // A floor they haven't reached, or a made-up one, is refused.
  assert.equal((await ask<SharedFloorResponse>(sb, HUB_MESSAGES.terraShared, { start: 30 })).ok, false);
  // Esmeray blocked Saelith: another floor.
  const apart = await ask<SharedFloorResponse>(se, HUB_MESSAGES.terraShared, { start: 1 });
  assert.ok(apart.ok && apart.roomId !== first.roomId);

  // Corrin leads Dumari through as a party, onto the shared floor too.
  await ask(sc, SOCIAL_MESSAGES.invite, { name: "Dumari" });
  await waitFor(() => (sd.state?.invites.length ?? 0) > 0);
  await ask(sd, SOCIAL_MESSAGES.inviteReply, { id: sd.state!.invites[0]!.id, accept: true });
  await waitFor(() => sc.state?.party?.members.length === 2);
  const hub = matchMaker.getLocalRoomById(sc.room.roomId) as unknown as AetheriaRoom & { state: { legends: Map<string, { x: number; z: number }> } };
  const stand = aetheriaTown().portal.stand;
  Object.assign(hub.state.legends.get(sc.room.sessionId)!, { x: stand.x, z: stand.z });
  assert.deepEqual(await ask(sc, SOCIAL_MESSAGES.partyRun, { start: 1, shared: true }), { ok: true });
  await waitFor(() => sc.travel !== null && sd.travel !== null, 3000, "travel orders");
  assert.equal(sc.travel!.roomId, first.roomId, "the party lands on the floor the strangers are on");

  // A Legend nobody placed there can't get in.
  await assert.rejects(clientFor("se").joinById(first.roomId, { start: 1 }));

  const welcomes = new Map<string, DungeonWelcome>();
  for (const p of [sa, sb, sc, sd]) welcomes.set(p.uid, await enter(p, first.roomId, 1));
  await enter(se, apart.roomId!, 1);
  assert.ok([...welcomes.values()].every((w) => w.shared === true));
  assert.equal(welcomes.get("sc")!.party, true);
  assert.equal(welcomes.get("sa")!.party, false, "alone on a shared floor isn't a party");

  const floor = matchMaker.getLocalRoomById(first.roomId) as unknown as Floor;
  assert.ok(sharedFloorsForTests().has(floor as unknown as TerraRoom));
  assert.equal(floor.state.shared, true);
  assert.equal(floor.headcount(), 4);
  await waitFor(() => {
    const g = (uid: string) => floor.state.legends.get(welcomes.get(uid)!.playerId)?.group ?? "";
    return g("sa") !== "" && g("sc") === g("sd") && g("sa") !== g("sb") && g("sa") !== g("sc");
  }, 3000, "group labels");
  // The party has its run record (for the party HUD and rejoining).
  await waitFor(() => sc.state?.party?.run?.roomId === first.roomId);

  // The floor is cleared (test-only shortcut); everyone stands at the open doorway.
  for (const m of floor.sim.monsters.values()) floor.sim.killMonster(m, true);
  floor.sim.phase = "cleared";
  floor.sim.exitOpen = true;
  const exit = arenaFor(1).exit;
  for (const w of welcomes.values()) Object.assign(floor.sim.players.get(w.playerId)!, { x: exit.x, z: exit.z });
  const descend = (p: Player) => p.room.request(DUNGEON_MESSAGES.descend) as Promise<DescendResponse>;

  // Dumari doesn't lead his party; Corrin does.
  const notLeader = await descend(sd);
  assert.equal(notLeader.ok, false);
  assert.match((notLeader as { error: string }).error, /Corrin leads your party down/);
  // Saelith is ready: the way opens for everyone after the wait, unless all are ready sooner.
  assert.deepEqual(await descend(sa), { ok: true });
  await waitFor(() => floor.state.descendIn > 0, 2000, "the countdown");
  assert.ok(floor.state.descendIn <= SHARED_FLOOR.descendWaitSeconds);
  assert.equal(floor.sim.floor, 1, "still waiting for the others");
  // Nobody new is placed on a floor that's on its way down.
  assert.equal(floor.canAdmit(["nobody"], 1), false);
  await descend(sb);
  assert.equal(floor.sim.floor, 1, "Corrin's party isn't ready yet");
  await descend(sc);
  await waitFor(() => floor.sim.floor === 2, 2000, "everyone down");
  assert.equal(floor.state.descendIn, 0);
  for (const w of welcomes.values()) assert.equal(floor.sim.players.get(w.playerId)!.alive, true);

  for (const p of [sa, sb, sc, sd, se]) await p.room.leave().catch(() => {});
});
