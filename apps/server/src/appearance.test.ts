// Save Look regression: tested through the same authenticated HTTP route as
// the browser. The account owner may change cosmetic fields only.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { DEFAULT_APPEARANCE, defaultProgress } from "@eternal-nexus/shared";
import { memoryServices } from "./memoryStore";
import { setServices } from "./services";
import { makeServer } from "./server";
import { saveLook } from "./account/appearance";

const mem = memoryServices();
setServices(mem);
const port = 25813;
const server = makeServer();
const url = `http://localhost:${port}/legend/appearance`;
before(async () => { await server.listen(port); });
after(async () => { await server.gracefullyShutdown(false); });

test("Save Look persists outfit and armour visibility, never changes stats/currency", async () => {
  const uid = "look-owner";
  mem.legends.set(uid, { name: "LookOwner", classId: "mage", appearance: DEFAULT_APPEARANCE });
  mem.progress.set(uid, { ...defaultProgress(), nexium: 521 });
  const appearance = { ...DEFAULT_APPEARANCE, hs: 5, sk: 2, hc: 4, of: 7, oc: 8, showArmor: false };
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer test:${uid}`, "Content-Type": "application/json", Origin: "http://localhost:3000" },
    body: JSON.stringify({ appearance }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.deepEqual(mem.legends.get(uid)?.appearance, appearance);
  assert.equal(mem.progress.get(uid)?.nexium, 521);
});

test("Save Look rejects unauthenticated, underage, malformed and arbitrary account fields", async () => {
  assert.equal((await saveLook("", { appearance: DEFAULT_APPEARANCE })).status, 401);
  mem.unconfirmed.add("underage");
  mem.legends.set("underage", { name: "Underage", classId: "mage", appearance: DEFAULT_APPEARANCE });
  assert.equal((await saveLook("test:underage", { appearance: DEFAULT_APPEARANCE })).status, 403);
  const attacker = { ...DEFAULT_APPEARANCE, of: 900 };
  assert.equal((await saveLook("test:look-owner", { appearance: attacker })).status, 400);
  assert.equal((await saveLook("test:look-owner", { appearance: { ...DEFAULT_APPEARANCE, nexium: 999 } })).status, 400);
  assert.equal(mem.progress.get("look-owner")?.nexium, 521);
});

test("Save Look cannot overwrite another Legend's look", async () => {
  const before = structuredClone(mem.legends.get("look-owner")!.appearance);
  const result = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer test:underage", "Content-Type": "application/json" },
    body: JSON.stringify({ uid: "look-owner", appearance: { ...DEFAULT_APPEARANCE, oc: 15 } }),
  });
  assert.equal(result.status, 403);
  assert.deepEqual(mem.legends.get("look-owner")?.appearance, before);
});
