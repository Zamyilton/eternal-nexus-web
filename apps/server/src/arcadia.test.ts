// Planet Arcadia (canon "Galactic Map"): its layout, monsters and the paid Portal Gate route.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client } from "@colyseus/sdk";
import {
  DEFAULT_APPEARANCE,
  DUNGEON_MESSAGES,
  defaultProgress,
  HUB_MESSAGES,
  PORTAL_FEE_ARCADIA,
  WILDS_MESSAGES,
  WILD_KINDS,
  WORLD_TREE,
  wildsLayout,
  wildsWalkable,
  ZONE_POLICIES,
  type GateResponse,
} from "@eternal-nexus/shared";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";

test("Arcadia: a walkable glade, a gate home, camps of known monsters, the World Tree's wardens deepest", () => {
  const a = wildsLayout("arcadia");
  assert.equal(a.zone, "arcadia");
  assert.equal(a.gates.length, 1);
  assert.equal(a.gates[0]!.to, "aetheria");
  assert.ok(wildsWalkable(a, a.gates[0]!.stand.x, a.gates[0]!.stand.z), "arrival spot is clear");
  for (const c of a.camps) for (const [kind] of c.kinds) assert.ok(WILD_KINDS.has(kind), `${kind} exists`);
  const tree = a.camps.find((c) => c.id === "a-world-tree")!;
  assert.ok(tree && Math.hypot(tree.x - WORLD_TREE.x, tree.z - WORLD_TREE.z) < 1);
  assert.equal(Math.max(...a.camps.map((c) => c.level)), tree.level, "the World Tree is the most dangerous place");
  assert.deepEqual(ZONE_POLICIES.aetheria.arrival({ zone: "arcadia", leftBy: "gate", spots: {}, updatedAt: 0 }), { kind: "portal" });
});

const PORT = 25877;
const mem = memoryServices();
setServices(mem);
const server = makeServer();
mem.legends.set("ari", { name: "Arimae", classId: "mage", appearance: DEFAULT_APPEARANCE });
mem.progress.set("ari", { ...defaultProgress(), level: 22, nexium: PORTAL_FEE_ARCADIA + 5, grants: { initialSpawn: true } });
mem.legends.set("poor", { name: "Pennil", classId: "swordsman", appearance: DEFAULT_APPEARANCE });
mem.progress.set("poor", { ...defaultProgress(), nexium: 3, grants: { initialSpawn: true } });
before(() => server.listen(PORT));
after(() => server.gracefullyShutdown(false));

async function join(uid: string) {
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  const room = await c.joinOrCreate("aetheria");
  room.onMessage("*", () => {});
  await room.request(HUB_MESSAGES.hello);
  return room;
}

test("the Portal Gate to Arcadia: only at the gate, only if paid, and the fee is charged once", async () => {
  const ari = await join("ari");
  const far = (await ari.request(WILDS_MESSAGES.gate, { gateId: "arcadia" })) as GateResponse;
  assert.equal(far.ok, false, "must stand at the Portal Gate");
  // The Portal Gate is a Denizen-free place; walk the Legend there through the server's own check.
  const town = (await import("@eternal-nexus/shared")).aetheriaTown();
  const live = (await import("@colyseus/core")).matchMaker.getLocalRoomById(ari.roomId) as unknown as { state: { legends: Map<string, { x: number; z: number }> } };
  const me = live.state.legends.get(ari.sessionId)!;
  me.x = town.portal.stand.x;
  me.z = town.portal.stand.z;
  const ok = (await ari.request(WILDS_MESSAGES.gate, { gateId: "arcadia" })) as GateResponse;
  assert.ok(ok.ok && ok.to === "arcadia" && ok.ticket, !ok.ok ? ok.error : "");
  assert.equal(mem.progress.get("ari")!.nexium, 5);
  // Through to the glades with the ticket: arriving at Arcadia's gate home.
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = "test:ari";
  const wilds = await c.joinOrCreate("wilds", { zone: "arcadia", ticket: ok.ok ? ok.ticket : "" });
  wilds.onMessage("*", () => {});
  const welcome = (await wilds.request(DUNGEON_MESSAGES.hello)) as { zone: string };
  assert.equal(welcome.zone, "arcadia");
  // Canon "Exploration & Discovery": a one-time bonus on first arrival.
  for (let i = 0; i < 40 && !mem.progress.get("ari")!.discovered?.includes("arcadia"); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(mem.progress.get("ari")!.discovered?.includes("arcadia"));
  assert.ok(mem.progress.get("ari")!.xp > 0, "discovery XP paid");
  await wilds.leave();

  const poor = await join("poor");
  const pme = live.state.legends.get(poor.sessionId);
  if (pme) {
    pme.x = town.portal.stand.x;
    pme.z = town.portal.stand.z;
  }
  const refused = (await poor.request(WILDS_MESSAGES.gate, { gateId: "arcadia" })) as GateResponse;
  assert.equal(refused.ok, false, "the fee must be paid");
  await ari.leave();
  await poor.leave();
});
