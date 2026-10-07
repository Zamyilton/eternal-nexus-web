// Network economy in Aetheria: who is sent what (interest management), quiet
// reconnects on mobile data, a reload after a drop, and the slow-tick log.
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import { AETHERIA_FAR, AETHERIA_NEAR, DEFAULT_APPEARANCE, HUB_MESSAGES, type WelcomeMessage } from "@eternal-nexus/shared";
import { memoryServices } from "./memoryStore";
import { perfSnapshot, recordTiming, resetPerf } from "./perf";
import type { AetheriaRoom } from "./rooms/AetheriaRoom";
import { makeServer } from "./server";
import { setServices } from "./services";

const PORT = 25698;
const mem = memoryServices();
setServices(mem);
const server = makeServer();
for (const [uid, name] of [["nia", "Nia"], ["obi", "Obi"], ["ada", "Ada"]] as const) {
  mem.legends.set(uid, { name, classId: "swordsman", appearance: DEFAULT_APPEARANCE });
}

before(async () => {
  await server.listen(PORT);
});
after(async () => {
  await server.gracefullyShutdown(false);
});

async function join(uid: string) {
  const client = new Client(`http://localhost:${PORT}`);
  client.auth.token = `test:${uid}`;
  const room = await client.joinOrCreate("aetheria");
  (await room.request(HUB_MESSAGES.hello)) as WelcomeMessage;
  return room;
}

async function waitFor(check: () => boolean, ms = 4000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}

type Synced = { legends: Map<string, unknown>; motion: Map<string, unknown>; online: number };
const seen = (room: Room) => room.state as unknown as Synced;
const hubOf = (room: Room) => matchMaker.getLocalRoomById(room.roomId) as unknown as AetheriaRoom;

test("Interest management: movement only from those near, a coarse place from the rest of town, nothing from far away", async () => {
  const a = await join("nia");
  const b = await join("obi");
  const hub = hubOf(a);
  const place = (room: Room, x: number, z: number) => Object.assign(hub.bodyOf(room.sessionId)!, { x, z });

  // Side by side: each gets the other's presence and movement.
  place(a, 0, 0);
  place(b, 3, 0);
  await waitFor(() => seen(a).motion.has(b.sessionId) && seen(a).legends.has(b.sessionId));
  assert.equal(seen(a).motion.has(a.sessionId), false, "your own movement is never sent back to you");
  assert.equal(seen(a).legends.has(a.sessionId), true, "you see your own presence");

  // Across town: still shown (coarse place) but no per-patch movement.
  place(b, AETHERIA_NEAR + 15, 0);
  await waitFor(() => !seen(a).motion.has(b.sessionId));
  assert.equal(seen(a).legends.has(b.sessionId), true);
  await waitFor(() => Math.abs(((seen(a).legends.get(b.sessionId) as { x: number }).x) - (AETHERIA_NEAR + 15)) < 0.01);

  // Out of sight: not sent at all, though still counted as online.
  place(a, -50, -50);
  place(b, 50, 50);
  assert.ok(Math.hypot(100, 100) > AETHERIA_FAR + 6);
  await waitFor(() => !seen(a).legends.has(b.sessionId));
  assert.equal(seen(a).online, 2);

  // Coming back near: seen again at once.
  place(b, -48, -50);
  await waitFor(() => seen(a).motion.has(b.sessionId) && seen(a).legends.has(b.sessionId));
  await a.leave();
  await b.leave();
});

test("A dropped connection comes back to the same Legend, quietly", async () => {
  const a = await join("ada");
  a.reconnection.minUptime = 0;
  const hub = hubOf(a);
  const sessionId = a.sessionId;
  hub.bodyOf(sessionId)!.x = 4;
  let dropped = false;
  let back = false;
  a.onDrop(() => (dropped = true));
  a.onReconnect(() => (back = true));
  // What the client's watchdog does when pings go unanswered.
  a.connection.close(4010, "no answer to pings");
  await waitFor(() => dropped && back);
  assert.equal(a.sessionId, sessionId, "same session");
  assert.equal(hub.bodyOf(sessionId)?.x, 4, "same body, same place");
  // And the room keeps working afterwards.
  const r = (await a.request(HUB_MESSAGES.hello)) as WelcomeMessage | null;
  assert.ok(r);
  await a.leave();
});

test("Reloading after a drop replaces the old seat at once (no lingering twin)", async () => {
  const a = await join("nia");
  const hub = hubOf(a);
  const oldId = a.sessionId;
  Object.assign(hub.bodyOf(oldId)!, { x: 6, z: -2 });
  // The phone loses its connection and the page can't reconnect (the tab was reloaded).
  a.reconnection.enabled = false;
  a.connection.close(4010, "gone");
  await waitFor(() => (hub as unknown as { reconnecting: Map<string, unknown> }).reconnecting.has(oldId));
  const b = await join("nia");
  await waitFor(() => hub.bodyOf(oldId) === undefined);
  const body = hub.bodyOf(b.sessionId)!;
  assert.deepEqual([body.x, body.z], [6, -2], "takes over where the old connection stood");
  await waitFor(() => seen(b).online === 1);
  await b.leave();
});

test("Slow ticks are logged with their room, at most once per 10 s per room", () => {
  resetPerf();
  const warn = console.warn;
  const lines: string[] = [];
  console.warn = (...args: unknown[]) => void lines.push(args.join(" "));
  try {
    recordTiming("terra.tick", "room1", 5, 33);
    recordTiming("terra.tick", "room1", 48, 33, () => "floor 34 · 18 monsters · 3 Legends");
    recordTiming("terra.tick", "room1", 60, 33);
    recordTiming("terra.tick", "room2", 50, 33);
  } finally {
    console.warn = warn;
  }
  assert.equal(lines.length, 2);
  assert.match(lines[0]!, /^\[slow tick\] terra room=room1 took 48\.0ms \(budget 33ms\) · floor 34/);
  assert.match(lines[1]!, /room=room2/);
  const s = perfSnapshot()["terra.tick"]!;
  assert.equal(s.count, 4);
  assert.equal(s.slow, 3);
  assert.equal(s.maxMs, 60);
});
