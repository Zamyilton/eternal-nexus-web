// Headless real-network playtest. This connects SDK clients to a genuine
// Colyseus game server with the same rooms/serialization as the browser.
// It does not replace signing into production or checking real 3D animations.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, type Room } from "@colyseus/sdk";
import {
  DEFAULT_APPEARANCE, defaultProgress, CAPITAL_INVASION, INVASION_MESSAGES,
  type ApprenticeState,
} from "@eternal-nexus/shared";
import { makeServer } from "./server";
import { memoryServices } from "./memoryStore";
import { setServices } from "./services";
import { capitalInvasions, resetCapitalInvasions } from "./world/capitalInvasions";
import { issueTicket } from "./world/travel";
import { sky } from "./world/sky";

const PORT = 25818;
const mem = memoryServices();
setServices(mem);
sky().forceNight = false;
const server = makeServer();
const endpoint = `http://127.0.0.1:${PORT}`;
const uid = "network-escort-owner";
const hire: ApprenticeState = {
  id: "ap-8b713f9911117777", trainer: "kaelan", rank: 3,
  hiredAt: Date.now(), expiresAt: Date.now() + 5 * 86400_000,
};

type RoomState = { legends?: { get(id: string): any }; guards?: { get(id: string): any }; defenders?: { get(id: string): any; forEach(cb: (e: any, id: string) => void): void }; invaders?: { forEach(cb: (e: any, id: string) => void): void; size: number } };
function state(room: Room): RoomState { return room.state as RoomState; }
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
async function waitFor(fn: () => boolean, label: string, timeout = 5500) {
  const start = Date.now();
  while (!fn() && Date.now() - start < timeout) await sleep(60);
  assert.ok(fn(), label);
}
const client = () => { const c = new Client(endpoint); c.auth.token = "test:" + uid; return c; };
let capital: Room | null = null, forest: Room | null = null, plains: Room | null = null, terra: Room | null = null;

before(async () => {
  mem.legends.set(uid, { name: "Escort Owner", classId: "swordsman", appearance: DEFAULT_APPEARANCE });
  mem.progress.set(uid, { ...defaultProgress(), apprentice: hire, nexium: 200_000 });
  await server.listen(PORT);
});
after(async () => {
  for (const room of [terra, plains, forest, capital]) if (room) await room.leave().catch(() => {});
  resetCapitalInvasions();
  await server.gracefullyShutdown(false);
});

test("actual network journey: capital raid -> forest -> plains -> Terra retains the same living sword escort", { timeout: 45_000 }, async () => {
  capital = await client().joinOrCreate("aetheria");
  const hub = capital;
  await waitFor(() => !!state(hub).guards?.get(hire.id), "apprentice spawned in Aetheria");
  const capitalEscort = state(hub).guards!.get(hire.id);
  assert.equal(capitalEscort.rank, 3);
  assert.ok(Number.isFinite(capitalEscort.rotY), "escort facing angle is replicated");

  const started = capitalInvasions().trigger();
  assert.ok(started, "capital invasion director started");
  await waitFor(() => (state(hub).invaders?.size ?? 0) > 0, "capital has live invaders");
  await waitFor(() => !!state(hub).defenders?.get("kaelan"), "trainer is a replicated physical defender");
  await waitFor(() => {
    let walking = false;
    state(hub).defenders?.forEach(d => { walking ||= d.gait === 1; });
    return walking;
  }, "one or more Denizens actually walks into combat without player rally", 4000);
  const kaelan = state(hub).defenders!.get("kaelan");
  assert.ok(Number.isFinite(kaelan.x) && Number.isFinite(kaelan.rotY), "defender transforms exist in real network state");
  const invaders = () => {
    const list: Array<{ id: string; hp: number; maxHp: number }> = [];
    state(hub).invaders?.forEach((m, id) => list.push({ id, hp: m.hp, maxHp: m.maxHp }));
    return list;
  };
  const initial = invaders();
  assert.ok(initial.length >= 6, "raid invaders replicated to network client");
  const bad = await hub.request(INVASION_MESSAGES.strike, { id: hub.sessionId }) as { ok: boolean };
  assert.equal(bad.ok, false, "player targets are not valid invader targets");
  const signal = await hub.request(INVASION_MESSAGES.support, {}) as { ok: boolean };
  assert.equal(signal.ok, true, "invader-only raid action works without PvP");
  await waitFor(() => {
    const current = invaders();
    return current.length < initial.length || current.some(m => m.hp < m.maxHp - CAPITAL_INVASION.supportDamage);
  }, "Denizens independently damage invaders without further player rallying", 7000);

  await hub.leave();
  capital = null;
  // Real one-use signed travel tickets: the rooms validate the owner and destination.
  forest = await client().joinOrCreate("wilds", { zone: "forest", ticket: issueTicket(uid, "aetheria", "forest") });
  await waitFor(() => !!state(forest!).legends?.get(hire.id), "same hire follows through Forest Gate");
  let follower = state(forest).legends!.get(hire.id);
  assert.equal(follower.isApprentice, true);
  assert.equal(follower.weaponDrawn, true, "wilds swords are in their hands");
  assert.equal(follower.rank, hire.rank);
  await forest.leave(); forest = null;

  plains = await client().joinOrCreate("wilds", { zone: "plains", ticket: issueTicket(uid, "forest", "plains") });
  await waitFor(() => !!state(plains!).legends?.get(hire.id), "same hire follows into Open Plains");
  follower = state(plains).legends!.get(hire.id);
  assert.equal(follower.isApprentice, true);
  assert.equal(follower.weaponDrawn, true);
  await plains.leave(); plains = null;

  terra = await client().create("terra", { start: 1 });
  await waitFor(() => !!state(terra!).legends?.get(hire.id), "same hire follows through Terra Portal");
  follower = state(terra).legends!.get(hire.id);
  assert.equal(follower.weaponDrawn, true, "dungeon apprentice has sword drawn");
  assert.equal(follower.path, "Dual Force Sentinel", "real martial rank name in dungeon");
  assert.equal(mem.progress.get(uid)?.apprentice?.id, hire.id, "hire contract persists through zones");
});
