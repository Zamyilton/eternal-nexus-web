import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client } from "@colyseus/sdk";
import { ADMIN_MESSAGES, DEFAULT_APPEARANCE, HUB_MESSAGES, NOT_A_REQUEST, defaultProgress, type AdminResponse } from "@eternal-nexus/shared";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";

const PORT = 25842;
const store = memoryServices();
setServices(store);
const server = makeServer();
store.legends.set("book-owner", { name: "BookOwner", classId: "mage", appearance: DEFAULT_APPEARANCE });
store.legends.set("book-target", { name: "BookMage", classId: "mage", appearance: DEFAULT_APPEARANCE });
store.progress.set("book-owner", { ...defaultProgress(), grants: { initialSpawn: true } });
store.progress.set("book-target", { ...defaultProgress(), level: 70, martialRank: 7, grants: { initialSpawn: true } });
store.admins.add("book-owner");

before(() => server.listen(PORT));
after(() => server.gracefullyShutdown(false));
async function enter(uid: string) {
  const client = new Client(`http://localhost:${PORT}`);
  client.auth.token = `test:${uid}`;
  const room = await client.joinOrCreate("aetheria");
  room.onMessage("*", () => {});
  await room.request(HUB_MESSAGES.hello);
  return room;
}
test("admin binding requires a real owner claim and grants exactly one item per request", async () => {
  const owner = await enter("book-owner");
  const mage = await enter("book-target");
  try {
    const payload = { name: "BookMage", action: "grant", requestId: "req-book-grant-001" };
    const denied = (await mage.request(ADMIN_MESSAGES.grimoire, payload)) as AdminResponse;
    assert.deepEqual(denied, { ok: false, error: NOT_A_REQUEST });
    assert.equal(store.progress.get("book-target")!.gear.length, 0);
    assert.equal((await owner.request(ADMIN_MESSAGES.grimoire, payload) as AdminResponse).ok, true);
    const item = store.progress.get("book-target")!.gear.find((g) => g.base === "grimoire-eternal")!;
    assert.ok(item.bound);
    assert.equal((await owner.request(ADMIN_MESSAGES.grimoire, payload) as AdminResponse).ok, true);
    assert.equal(store.progress.get("book-target")!.gear.filter((g) => g.base === "grimoire-eternal").length, 1);
    const unbound = (await owner.request(ADMIN_MESSAGES.grimoire,
      { name: "BookMage", action: "unbind", gearId: item.id, requestId: "req-book-unbind-002" })) as AdminResponse;
    assert.equal(unbound.ok, true);
    assert.equal(store.progress.get("book-target")?.gear.find((g) => g.id === item.id)?.bound, undefined);
    assert.ok(store.adminLog.some((e) => e.action === "grimoire" && e.ok));
  } finally {
    await mage.leave();
    await owner.leave();
  }
});
