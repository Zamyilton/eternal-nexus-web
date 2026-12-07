// Emotes, seats, crouching and the dodge roll; the player's controls saved to
// their account; and saved positions in the capital. A real Colyseus server
// and real clients, with the in-memory store standing in for Firestore.
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import {
  CONTROLS_MESSAGES,
  DEFAULT_APPEARANCE,
  DEFAULT_BINDINGS,
  DODGE,
  HIT_FEEL,
  EMOTES,
  HUB_MESSAGES,
  PLAYER_COMBAT,
  ZONE_POLICIES,
  aetheriaTown,
  conflictsFor,
  dodgeKindOf,
  isWalkable,
  keyLabel,
  normalizeControlPrefs,
  reservedReason,
  resolveBindings,
  type ControlPrefs,
  type EmoteResponse,
  type SaveControlsResponse,
  type SitResponse,
  type WelcomeMessage,
} from "@eternal-nexus/shared";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";
import { DungeonSim } from "./dungeon/sim";
import { nearestSafeSpot } from "./world/whereabouts";

const PORT = 25692;
const mem = memoryServices();
setServices(mem);
const server = makeServer();
const town = aetheriaTown();
for (const [uid, name] of [
  ["ana", "Ana"],
  ["ben", "Ben"],
  ["cal", "Cal"],
  ["dee", "Dee"],
  ["eve", "Eve"],
  ["fin", "Fin"],
] as const) {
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
  const welcome = (await room.request(HUB_MESSAGES.hello)) as WelcomeMessage;
  return { room, welcome };
}

async function waitFor(check: () => boolean | Promise<boolean>, ms = 3000) {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > ms) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Presence {
  x: number;
  z: number;
  rotY: number;
  emote: string;
  emoteSeq: number;
  seat: string;
  crouch: boolean;
  roll: number;
  rollKind: string;
}
const presenceOf = (room: Room, sessionId: string) => (room.state as { legends: Map<string, Presence> }).legends.get(sessionId);

test("Emotes are checked by the server and everyone sees them; walking off ends a held one", async () => {
  const a = await join("ana");
  const b = await join("ben");
  await waitFor(() => Boolean(presenceOf(b.room, a.room.sessionId)));

  const bad = (await a.room.request(HUB_MESSAGES.emote, { emote: "moonwalk" })) as EmoteResponse;
  assert.equal(bad.ok, false);

  const wave = (await a.room.request(HUB_MESSAGES.emote, { emote: "wave" })) as EmoteResponse;
  assert.deepEqual(wave, { ok: true });
  await waitFor(() => presenceOf(b.room, a.room.sessionId)?.emote === "wave");
  assert.equal(presenceOf(b.room, a.room.sessionId)?.emoteSeq, 1);

  // Too soon after the last one.
  const quick = (await a.room.request(HUB_MESSAGES.emote, { emote: "cheer" })) as EmoteResponse;
  assert.equal(quick.ok, false);

  // A quick emote ends by itself (so Legends arriving later don't see it replayed).
  await waitFor(() => presenceOf(b.room, a.room.sessionId)?.emote === "", EMOTES.wave.seconds * 1000 + 1500);

  // A held one lasts until the Legend moves.
  await sleep(700);
  const sit = (await a.room.request(HUB_MESSAGES.emote, { emote: "sit" })) as EmoteResponse;
  assert.equal(sit.ok, true);
  await waitFor(() => presenceOf(b.room, a.room.sessionId)?.emote === "sit");
  await sleep(EMOTES.wave.seconds * 1000);
  assert.equal(presenceOf(b.room, a.room.sessionId)?.emote, "sit");
  const p = presenceOf(a.room, a.room.sessionId)!;
  a.room.send(HUB_MESSAGES.move, { x: p.x + 0.2, z: p.z, y: 0, rotY: 0, gait: 1, air: false });
  await waitFor(() => presenceOf(b.room, a.room.sessionId)?.emote === "");

  // Crouching rides along with moves.
  a.room.send(HUB_MESSAGES.move, { x: p.x + 0.3, z: p.z, y: 0, rotY: 0, gait: 1, air: false, crouch: true });
  await waitFor(() => presenceOf(b.room, a.room.sessionId)?.crouch === true);

  await a.room.leave();
  await b.room.leave();
});

test("Benches: sit when near and free, one Legend per seat, getting up puts you in front", async () => {
  const seat = town.seats[0]!;
  const other = town.seats[1]!;
  // Both arrive standing just in front of the bench (their saved spot).
  for (const uid of ["cal", "dee"]) {
    await mem.store.saveWhereabouts(uid, {
      zone: "aetheria",
      leftBy: null,
      spots: { aetheria: { x: seat.standX, z: seat.standZ, rotY: seat.rotY, at: Date.now() } },
      updatedAt: Date.now(),
    });
  }
  const c = await join("cal");
  const d = await join("dee");
  assert.equal(c.welcome.arrival, "saved");

  const bad = (await c.room.request(HUB_MESSAGES.sit, { seatId: "nowhere" })) as SitResponse;
  assert.equal(bad.ok, false);
  const ok = (await c.room.request(HUB_MESSAGES.sit, { seatId: seat.id })) as SitResponse;
  assert.equal(ok.ok, true);
  if (ok.ok) assert.ok(Math.hypot(ok.x - seat.x, ok.z - seat.z) < 1e-6);
  await waitFor(() => presenceOf(d.room, c.room.sessionId)?.seat === seat.id);

  // Taken.
  const taken = (await d.room.request(HUB_MESSAGES.sit, { seatId: seat.id })) as SitResponse;
  assert.equal(taken.ok, false);
  // The other seat on the same bench is free.
  const next = (await d.room.request(HUB_MESSAGES.sit, { seatId: other.id })) as SitResponse;
  assert.equal(next.ok, true);

  // No emotes while seated.
  await sleep(650);
  const wave = (await c.room.request(HUB_MESSAGES.emote, { emote: "wave" })) as EmoteResponse;
  assert.equal(wave.ok, false);

  // Getting up: off the seat and onto the clear spot in front of it.
  c.room.send(HUB_MESSAGES.stand, {});
  await waitFor(() => presenceOf(d.room, c.room.sessionId)?.seat === "");
  const up = presenceOf(c.room, c.room.sessionId)!;
  assert.ok(Math.hypot(up.x - seat.standX, up.z - seat.standZ) < 1e-3);
  assert.ok(isWalkable(town, up.x, up.z, 0.3));

  // Leaving frees the seat for someone else.
  await d.room.leave();
  const e = await join("cal"); // a second tab takes over; the first one leaves
  await sleep(200);
  const again = (await e.room.request(HUB_MESSAGES.sit, { seatId: other.id })) as SitResponse;
  // Too far from that seat now, or free: never "taken" by the Legend who left.
  assert.ok(again.ok || !/already sitting/.test(again.error));
  await e.room.leave();
});

test("The dodge roll: a short cooldown, and the extra distance is allowed only for a roll", async () => {
  const f = await join("fin");
  const viewer = await join("eve");
  await waitFor(() => Boolean(presenceOf(viewer.room, f.room.sessionId)));
  const start = { x: f.welcome.x, z: f.welcome.z };
  // Find a clear line of DODGE.distance metres from where Fin stands.
  let dir = 0;
  for (; dir < Math.PI * 2; dir += 0.2) {
    let clear = true;
    for (let k = 0.25; k <= 1; k += 0.25)
      clear &&= isWalkable(town, start.x + Math.sin(dir) * DODGE.distance * k, start.z + Math.cos(dir) * DODGE.distance * k, 0.3);
    if (clear) break;
  }
  const far = { x: start.x + Math.sin(dir) * DODGE.distance, z: start.z + Math.cos(dir) * DODGE.distance };

  // Without a roll, covering it at once is refused (snapped back).
  const snap = new Promise((resolve) => f.room.onMessage(HUB_MESSAGES.snap, resolve));
  await sleep(1200); // a full movement budget
  f.room.send(HUB_MESSAGES.move, { ...far, y: 0, rotY: dir, gait: 2, air: false });
  await snap;

  // With a roll, it's allowed; everyone sees the roll.
  f.room.send(HUB_MESSAGES.dodge, { dir, kind: "forward" });
  await waitFor(() => presenceOf(viewer.room, f.room.sessionId)?.roll === 1);
  assert.equal(presenceOf(viewer.room, f.room.sessionId)?.rollKind, "forward");
  f.room.send(HUB_MESSAGES.move, { ...far, y: 0, rotY: dir, gait: 2, air: false });
  await waitFor(() => Math.hypot((presenceOf(viewer.room, f.room.sessionId)?.x ?? 0) - far.x, (presenceOf(viewer.room, f.room.sessionId)?.z ?? 0) - far.z) < 0.01);

  // Again at once: ignored (cooldown).
  f.room.send(HUB_MESSAGES.dodge, { dir, kind: "back" });
  await sleep(300);
  assert.equal(presenceOf(viewer.room, f.room.sessionId)?.roll, 1);
  // After the cooldown: allowed.
  await sleep(DODGE.cooldown * 1000);
  f.room.send(HUB_MESSAGES.dodge, { dir, kind: "left" });
  await waitFor(() => presenceOf(viewer.room, f.room.sessionId)?.roll === 2);
  assert.equal(presenceOf(viewer.room, f.room.sessionId)?.rollKind, "left");
  // Nonsense is ignored.
  f.room.send(HUB_MESSAGES.dodge, { dir: "north", kind: "sideways" });
  await sleep(200);
  assert.equal(presenceOf(viewer.room, f.room.sessionId)?.roll, 2);

  await f.room.leave();
  await viewer.room.leave();
});

test("In Terra the roll makes the Legend untouchable for a moment, then the cooldown", () => {
  const sim = new DungeonSim({}, 1);
  sim.startFloor(1);
  sim.addPlayer({
    id: "p",
    name: "P",
    classId: "swordsman",
    appearance: DEFAULT_APPEARANCE,
    stats: { hp: 10, mana: 10, strength: 10, intelligence: 10, defense: 10, agility: 0, perception: 10, stamina: 10, luck: 10, charisma: 10 } as never,
    skills: new Set(),
    hp: 100,
    maxHp: 100,
    mana: 10,
    maxMana: 10,
  });
  const p = sim.players.get("p")!;
  p.fx.dodge = 0; // no lucky Agility dodges in this test
  sim.phase = "fight";
  assert.equal(sim.dodge("p", "forward"), true);
  sim.hurtPlayer(p, 30, "m1");
  assert.equal(p.hp, 100, "untouchable during the roll");
  assert.equal(sim.dodge("p", "back"), false, "cooldown");
  // Untouchable through the roll and its short grace (hitFeel.ts), then hittable.
  sim.time += DODGE.invulnerable + HIT_FEEL.dodgeGrace - 0.02;
  sim.hurtPlayer(p, 30, "m1");
  assert.equal(p.hp, 100, "still untouchable in the grace after the roll");
  sim.time += 0.04;
  sim.hurtPlayer(p, 30, "m1");
  assert.ok(p.hp < 100, "hit once the roll and its grace are over");
  sim.time += DODGE.cooldown + PLAYER_COMBAT.invulnerableAfterHit;
  assert.equal(sim.dodge("p", "left"), true);
});

test("Controls save to the account, cleaned by the server, and come back on arrival", async () => {
  const a = await join("ana");
  assert.equal(a.welcome.controls ?? null, null);
  const prefs: ControlPrefs = {
    v: 1,
    bindings: {
      sprint: ["CapsLock", null],
      jump: ["MouseBack", null],
      // Not allowed: the browser keeps Escape; Ctrl starts shortcuts.
      talk: ["Escape", "ControlLeft"],
      // A clash with the move key: dropped.
      dodge: ["KeyW", null],
    },
    sprintMode: "toggle",
    crouchMode: "hold",
    updatedAt: 1234,
  };
  const res = (await a.room.request(CONTROLS_MESSAGES.save, { prefs })) as SaveControlsResponse;
  assert.equal(res.ok, true);
  if (!res.ok) return;
  const b = resolveBindings(res.prefs);
  assert.deepEqual(b.sprint, ["CapsLock", null]);
  assert.deepEqual(b.jump, ["MouseBack", null]);
  assert.deepEqual(b.talk, [null, null]);
  assert.equal(b.dodge[0], null);
  assert.equal(res.prefs.sprintMode, "toggle");
  assert.equal(res.prefs.crouchMode, "hold");

  // Too often: refused.
  const again = (await a.room.request(CONTROLS_MESSAGES.save, { prefs })) as SaveControlsResponse;
  assert.equal(again.ok, false);
  // Anything bigger than real bindings is refused (and the socket itself drops anything over a few KB).
  await sleep(1600);
  const huge = (await a.room.request(CONTROLS_MESSAGES.save, { prefs: { ...prefs, junk: "x".repeat(2500) } })) as SaveControlsResponse;
  assert.equal(huge.ok, false);

  await a.room.leave();
  await sleep(100);
  const back = await join("ana");
  assert.deepEqual(resolveBindings(back.welcome.controls!).sprint, ["CapsLock", null]);
  await back.room.leave();
});

test("Bindings rules: reserved keys, conflicts by where actions work, labels", () => {
  assert.ok(reservedReason("Escape"));
  assert.ok(reservedReason("KeyW", { ctrl: true }));
  assert.ok(reservedReason("ControlLeft"));
  assert.ok(reservedReason("F5"));
  assert.equal(reservedReason("CapsLock"), null);
  assert.equal(reservedReason("MouseForward"), null);
  // Attack (fights) and Talk (the capital) can share a key; Jump can't share with either.
  const b = resolveBindings({ bindings: { talk: ["KeyJ", null] } });
  assert.deepEqual(conflictsFor(b, "talk", "KeyF"), []);
  assert.deepEqual(conflictsFor(b, "jump", "KeyJ").sort(), ["attack", "talk"]);
  assert.deepEqual(conflictsFor(DEFAULT_BINDINGS, "slot1", "KeyE"), []);
  assert.equal(keyLabel("KeyQ"), "Q");
  assert.equal(keyLabel("CapsLock"), "Caps Lock");
  assert.equal(keyLabel("MouseBack"), "Mouse 4");
  // The defaults clash nowhere.
  const clean = normalizeControlPrefs({ bindings: {} });
  assert.deepEqual(clean.bindings, {});
  for (const [id, pair] of Object.entries(DEFAULT_BINDINGS))
    for (const code of pair) if (code) assert.deepEqual(conflictsFor(DEFAULT_BINDINGS, id as never, code), [], `${id} ${code}`);
});

test("The roll's animation follows the way it goes relative to the Legend's facing", () => {
  assert.equal(dodgeKindOf(0, 0), "forward");
  assert.equal(dodgeKindOf(0, Math.PI), "back");
  assert.equal(dodgeKindOf(0, Math.PI / 2), "left");
  assert.equal(dodgeKindOf(0, -Math.PI / 2), "right");
  assert.equal(dodgeKindOf(3, 3 + Math.PI * 2), "forward");
});

test("Saved positions: back where they left off; Terra, new Legends and bad spots go to the plaza", async () => {
  // Zone rules on their own.
  const now = Date.now();
  const spot = { x: 1, z: 2, rotY: 0.5, at: now };
  assert.deepEqual(ZONE_POLICIES.aetheria.arrival(null), { kind: "spawn" });
  assert.deepEqual(ZONE_POLICIES.aetheria.arrival({ zone: "aetheria", leftBy: null, spots: { aetheria: spot }, updatedAt: now }), {
    kind: "saved",
    spot,
  });
  assert.deepEqual(ZONE_POLICIES.aetheria.arrival({ zone: "terra", leftBy: null, spots: { aetheria: spot }, updatedAt: now }), {
    kind: "spawn",
  });
  assert.deepEqual(ZONE_POLICIES.aetheria.arrival({ zone: "terra", leftBy: "fell", spots: { aetheria: spot }, updatedAt: now }), {
    kind: "spawn",
  });
  assert.deepEqual(ZONE_POLICIES.aetheria.arrival({ zone: "terra", leftBy: "gate", spots: {}, updatedAt: now }), { kind: "portal" });
  assert.equal(ZONE_POLICIES.terra.remembersPosition, false);

  // A new Legend: the plaza.
  mem.legends.set("gus", { name: "Gus", classId: "mage", appearance: DEFAULT_APPEARANCE });
  const g = await join("gus");
  assert.equal(g.welcome.arrival, "spawn");
  assert.ok(Math.hypot(g.welcome.x - town.spawn.x, g.welcome.z - town.spawn.z) < 3);

  // Walk a little, leave: the spot is saved; come back there, facing the same way.
  // Arrival in the plaza is randomised: step whichever way is clear.
  const to = Array.from({ length: 16 }, (_, i) => (i / 16) * Math.PI * 2)
    .map((a) => ({ x: g.welcome.x + Math.cos(a) * 0.4, z: g.welcome.z + Math.sin(a) * 0.4 }))
    .find((p) => isWalkable(town, p.x, p.z, 0.4))!;
  assert.ok(to, "somewhere to step");
  g.room.send(HUB_MESSAGES.move, { ...to, y: 0, rotY: 2, gait: 1, air: false });
  await sleep(150);
  await g.room.leave();
  await waitFor(async () => (await mem.store.loadWhereabouts("gus")).spots.aetheria?.rotY === 2, 8000);
  const g2 = await join("gus");
  assert.equal(g2.welcome.arrival, "saved");
  assert.ok(Math.hypot(g2.welcome.x - to.x, g2.welcome.z - to.z) < 1e-3);
  assert.equal(g2.welcome.rotY, 2);
  await g2.room.leave();

  // A spot that's no longer walkable (inside the well, or beyond the walls): the nearest safe one.
  for (const bad of [
    { x: 0, z: -0.675 },
    { x: 400, z: 400 },
  ]) {
    await mem.store.saveWhereabouts("gus", { zone: "aetheria", spots: { aetheria: { ...bad, rotY: 1, at: Date.now() } } });
    const g3 = await join("gus");
    assert.ok(isWalkable(town, g3.welcome.x, g3.welcome.z, 0.4), `safe for ${JSON.stringify(bad)}`);
    if (bad.x === 0) {
      assert.equal(g3.welcome.arrival, "saved");
      assert.ok(Math.hypot(g3.welcome.x - bad.x, g3.welcome.z - bad.z) < 2.5, "close to where they were");
    } else assert.equal(g3.welcome.arrival, "spawn");
    await g3.room.leave();
    await sleep(50);
  }

  // Was in Terra when they left (closed the tab, lost the connection): the plaza, not the old spot.
  await mem.store.saveWhereabouts("gus", { zone: "terra", leftBy: null, spots: { aetheria: { x: 5, z: 5, rotY: 0, at: Date.now() } } });
  const g4 = await join("gus");
  assert.equal(g4.welcome.arrival, "spawn");
  await g4.room.leave();
  await sleep(50);
  // Back from Terra through the gate: at the gate.
  await mem.store.saveWhereabouts("gus", { zone: "terra", leftBy: "gate" });
  const g5 = await join("gus");
  assert.equal(g5.welcome.arrival, "portal");
  assert.ok(Math.hypot(g5.welcome.x - town.portal.stand.x, g5.welcome.z - town.portal.stand.z) < 2);
  // Arriving marks them as in the capital again.
  await waitFor(async () => (await mem.store.loadWhereabouts("gus")).zone === "aetheria");
  await g5.room.leave();
});

test("The nearest safe spot never lands inside anything", () => {
  for (const b of town.blockers.slice(0, 40)) {
    const s = nearestSafeSpot(town, b.x, b.z);
    if (s) assert.ok(isWalkable(town, s.x, s.z, 0.45));
  }
  for (const seat of town.seats) {
    assert.ok(isWalkable(town, seat.standX, seat.standZ, 0.3), `stand spot of ${seat.id}`);
    assert.ok(nearestSafeSpot(town, seat.x, seat.z), `a safe spot near ${seat.id}`);
  }
});
