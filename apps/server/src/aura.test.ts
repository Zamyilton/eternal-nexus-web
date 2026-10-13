import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client } from "@colyseus/sdk";
import {
  AURA_MESSAGES, DEFAULT_APPEARANCE, auraSignal, defaultProgress,
  type AuraSenseResponse, type HubResponse,
} from "@eternal-nexus/shared";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";

const PORT = 25821;
const store = memoryServices();
setServices(store);
const server = makeServer();

store.legends.set("aura-owner", { name: "AuraOwner", classId: "mage", appearance: DEFAULT_APPEARANCE });
store.legends.set("aura-seer", { name: "AuraSeer", classId: "swordsman", appearance: DEFAULT_APPEARANCE });
store.progress.set("aura-owner", { ...defaultProgress(), nexium: 3000, grants: { initialSpawn: true } });
store.progress.set("aura-seer", { ...defaultProgress(), grants: { initialSpawn: true } });

before(() => server.listen(PORT));
after(() => server.gracefullyShutdown(false));

async function enter(uid: string) {
  const client = new Client(`http://localhost:${PORT}`);
  client.auth.token = `test:${uid}`;
  const room = await client.joinOrCreate("aetheria");
  room.onMessage("*", () => {});
  await room.request("hello");
  return room;
}

test("Aetheria aura sensing never leaks locations or detects a paid concealed signature", async () => {
  const owner = await enter("aura-owner");
  const seer = await enter("aura-seer");
  try {
    const first = (await seer.request(AURA_MESSAGES.sense, {})) as AuraSenseResponse;
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.ok(first.nearby.some((e) => e.name === "AuraOwner"), "Visible pressure is sensed");
    for (const e of first.nearby) {
      assert.ok(!("x" in e) && !("z" in e) && !("stats" in e), "No raw coordinates or stats");
    }
    const changed = (await owner.request(AURA_MESSAGES.change, { mode: "conceal", requestId: "aura-veil-123456" })) as HubResponse;
    assert.equal(changed.ok, true);
    assert.equal(store.progress.get("aura-owner")?.nexium, 2100, "900 Nexium paid once");
    assert.equal(auraSignal(store.progress.get("aura-owner")!), 0);
    await new Promise((resolve) => setTimeout(resolve, 3100));
    const second = (await seer.request(AURA_MESSAGES.sense, {})) as AuraSenseResponse;
    assert.equal(second.ok, true);
    if (second.ok) assert.ok(!second.nearby.some((e) => e.name === "AuraOwner"), "Concealment masks sensing");
  } finally {
    await seer.leave();
    await owner.leave();
  }
});
