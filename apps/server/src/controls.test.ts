// The first-visit controls card: shown to a brand-new Legend on their first
// visit to Aetheria until they close it, then never again (the server
// remembers, so a new device doesn't bring it back). Legends from before the
// card existed never see it.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client } from "@colyseus/sdk";
import { DEFAULT_APPEARANCE, HUB_MESSAGES, defaultProgress, normalizeProgress, type WelcomeMessage } from "@eternal-nexus/shared";
import { grantStartingNexium, markControlsSeen } from "./economy/rules";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";

test("Rules: a new Legend's first spawn owes the card; closing it is remembered; old Legends never owe it", () => {
  const first = grantStartingNexium(defaultProgress());
  assert.ok(first.ok);
  assert.equal(first.progress.grants.controlsCard, false, "owed on the first visit");
  const seen = markControlsSeen(first.progress);
  assert.ok(seen.ok && seen.changed);
  assert.equal(seen.progress.grants.controlsCard, true);
  const again = markControlsSeen(seen.progress);
  assert.ok(again.ok && !again.changed, "closing twice changes nothing");
  // A Legend who arrived before the card existed: no flag, nothing to show, nothing to change.
  const veteran = { ...defaultProgress(), grants: { initialSpawn: true } };
  const v = markControlsSeen(veteran);
  assert.ok(v.ok && !v.changed);
  assert.equal(v.progress.grants.controlsCard, undefined);
  // Saved and loaded, the flag survives.
  assert.equal(normalizeProgress(JSON.parse(JSON.stringify(seen.progress))).grants.controlsCard, true);
  assert.equal(normalizeProgress(JSON.parse(JSON.stringify(first.progress))).grants.controlsCard, false);
});

const PORT = 25690;
const mem = memoryServices();
setServices(mem);
const server = makeServer();
mem.legends.set("newbie", { name: "Freshling", classId: "mage", appearance: DEFAULT_APPEARANCE });
mem.legends.set("vet", { name: "Oldhand", classId: "swordsman", appearance: DEFAULT_APPEARANCE });
mem.progress.set("vet", { ...defaultProgress(), grants: { initialSpawn: true } });

before(() => server.listen(PORT));
after(() => server.gracefullyShutdown(false));

async function visit(uid: string) {
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  const room = await c.joinOrCreate("aetheria");
  room.onMessage("*", () => {});
  const welcome = (await room.request(HUB_MESSAGES.hello)) as WelcomeMessage;
  return { room, welcome };
}

test("In Aetheria: the card is owed on a new Legend's first visit, gone for good once closed", async () => {
  const first = await visit("newbie");
  assert.equal(first.welcome.progress.grants.controlsCard, false, "first visit: show the card");
  const res = (await first.room.request(HUB_MESSAGES.controlsSeen, {})) as { ok: boolean };
  assert.equal(res.ok, true);
  assert.equal(mem.progress.get("newbie")!.grants.controlsCard, true);
  await first.room.leave();

  const second = await visit("newbie");
  assert.equal(second.welcome.progress.grants.controlsCard, true, "never again");
  await second.room.leave();

  const vet = await visit("vet");
  assert.equal(vet.welcome.progress.grants.controlsCard, undefined, "existing Legends never see it");
  await vet.room.leave();
});

test("Control saves cannot roll back an account to stale bindings", async () => {
  const uid = "controls-order";
  const newer = { v: 1 as const, updatedAt: 200, bindings: { jump: ["KeyR", null] as [string, null] }, sprintMode: "hold" as const, crouchMode: "toggle" as const };
  const older = { ...newer, updatedAt: 100, bindings: { jump: ["Space", null] as [string, null] } };
  await mem.store.saveControls(uid, newer);
  await mem.store.saveControls(uid, older);
  const loaded = await mem.store.loadControls(uid);
  assert.equal(loaded?.updatedAt, 200);
  assert.equal(loaded?.bindings.jump?.[0], "KeyR");
});
