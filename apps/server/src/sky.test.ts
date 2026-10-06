// The living sky: the shared game clock, the sun and moon it moves, the
// server's weather per zone (never snapping, synced to everyone), the night
// bonus in the wilds, and the owner's Admin → Sky tool.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import {
  ADMIN_MESSAGES,
  DAY_MS,
  DEFAULT_APPEARANCE,
  DUNGEON_MESSAGES,
  HUB_MESSAGES,
  NIGHT_BONUS,
  NOT_A_REQUEST,
  SKY_MESSAGES,
  SKY_TUNING,
  UNDERGROUND_LOOK,
  WEATHERS,
  WEATHER_LOOK,
  defaultProgress,
  floorPlan,
  gameClock,
  isNightAt,
  msUntilPhase,
  nextZoneWeather,
  rollNextWeather,
  skyBodies,
  visibilityAt,
  weatherLookAt,
  type AdminResponse,
  type CombatEvent,
  type SkyState,
  type Weather,
  type ZoneWeather,
} from "@eternal-nexus/shared";
import { DungeonSim } from "./dungeon/sim";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";
import { SkyService, setSky, sky } from "./world/sky";

const E = SKY_TUNING.epoch;
const at = (minutes: number) => E + minutes * 60_000;

function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test("A game day lasts 100 real minutes: 10 of dawn, 60 of day, 10 of dusk, 20 of night", () => {
  assert.equal(DAY_MS, 100 * 60_000);
  const phaseAt = (m: number) => gameClock(at(m)).phase;
  assert.equal(phaseAt(0), "dawn");
  assert.equal(phaseAt(9.9), "dawn");
  assert.equal(phaseAt(10), "day");
  assert.equal(phaseAt(69.9), "day");
  assert.equal(phaseAt(70), "dusk");
  assert.equal(phaseAt(80), "night");
  assert.equal(phaseAt(99.9), "night");
  assert.equal(phaseAt(100), "dawn");
  assert.equal(gameClock(at(100)).day, gameClock(at(0)).day + 1);
  // The HUD clock reads like a day: dawn at 05:00, noon in the middle of the day, midnight in the night.
  assert.equal(gameClock(at(0)).label, "05:00");
  assert.equal(gameClock(at(10)).label, "07:00");
  assert.equal(gameClock(at(70)).label, "18:00");
  assert.equal(gameClock(at(80)).label, "20:00");
  assert.equal(gameClock(at(90)).hour, 0);
  // It drifts against real days: the same real hour falls at a different game time tomorrow.
  const today = gameClock(Date.UTC(2026, 9, 6, 20, 0));
  const tomorrow = gameClock(Date.UTC(2026, 9, 7, 20, 0));
  assert.notEqual(today.label, tomorrow.label);
  assert.equal(msUntilPhase(at(30), "night"), 50 * 60_000);
  assert.equal(msUntilPhase(at(85), "dawn"), 15 * 60_000);
});

test("The sun rises mid-dawn, peaks at midday, sets mid-dusk; the moon rules the night", () => {
  const sunY = (m: number) => skyBodies(gameClock(at(m))).sun.y;
  assert.ok(sunY(2) < 0, "before sunrise");
  assert.ok(Math.abs(sunY(5)) < 0.02, "sunrise in the middle of dawn");
  assert.ok(sunY(40) > 0.9, "high at midday");
  assert.ok(Math.abs(sunY(75)) < 0.02, "sunset in the middle of dusk");
  assert.ok(sunY(90) < -0.9, "deep below at midnight");
  const sky30 = skyBodies(gameClock(at(25)));
  const sky55 = skyBodies(gameClock(at(55)));
  assert.ok(sky30.sun.x > 0 && sky55.sun.x < 0, "east in the morning, west in the afternoon (shadows swing round)");
  assert.ok(skyBodies(gameClock(at(90))).moon.y > 0.9, "the moon is high at midnight");
  // Golden light at dawn and dusk, none at noon; full daylight at noon, none at midnight.
  assert.ok(skyBodies(gameClock(at(7))).golden > 0.8);
  assert.ok(skyBodies(gameClock(at(73))).golden > 0.8);
  assert.equal(skyBodies(gameClock(at(40))).golden, 0);
  assert.equal(skyBodies(gameClock(at(40))).daylight, 1);
  assert.equal(skyBodies(gameClock(at(90))).daylight, 0);
});

test("Weather changes gradually, follows sensible patterns and leans on the Harmattan season", () => {
  const rand = seeded(5);
  let w: ZoneWeather = { zone: "aetheria", from: "clear", to: "clear", since: at(0), blend: 0, until: at(1) };
  const seen = new Set<Weather>();
  let t = at(1);
  for (let i = 0; i < 400; i++) {
    const next = nextZoneWeather(w, t, rand);
    seen.add(next.to);
    if (next.to !== next.from) assert.ok(next.blend >= 90_000, "a change never snaps");
    if (next.to === "storm") assert.ok(["rain", "overcast"].includes(next.from), `a storm grows out of rain or cloud, not ${next.from}`);
    assert.ok(next.until > next.since + next.blend, "each spell lasts a while");
    // Halfway through a change, the look is halfway between.
    if (next.blend > 0) {
      const mid = weatherLookAt(next, next.since + next.blend / 2);
      const a = WEATHER_LOOK[next.from].visibility;
      const b = WEATHER_LOOK[next.to].visibility;
      assert.ok(mid.visibility <= Math.max(a, b) && mid.visibility >= Math.min(a, b));
    }
    w = next;
    t = next.until;
  }
  for (const kind of WEATHERS) assert.ok(seen.has(kind), `${kind} turns up`);

  // The Harmattan (November to February) brings far more haze to clear skies.
  const hazeShare = (month: number) => {
    const r = seeded(11);
    const ms = Date.UTC(2026, month, 10, 12);
    let n = 0;
    for (let i = 0; i < 3000; i++) if (rollNextWeather("aetheria", "clear", ms, r) === "haze") n++;
    return n / 3000;
  };
  assert.ok(hazeShare(11) > hazeShare(6) * 2, "December is hazier than July");

  // Fog and storms close in how far a Legend can see; underground the atmosphere does.
  const still = (kind: Weather): ZoneWeather => ({ zone: "aetheria", from: kind, to: kind, since: 0, blend: 0, until: 1 });
  assert.ok(visibilityAt(still("fog"), 0) < visibilityAt(still("rain"), 0));
  assert.ok(visibilityAt(still("storm"), 0) < visibilityAt(still("clear"), 0) / 2);
  assert.equal(visibilityAt(still("rain"), 0, true), UNDERGROUND_LOOK.rain.visibility);
});

test("The server's sky: weather turns over by itself, the owner can change it and skip the clock, listeners hear", () => {
  let now = at(20);
  const s = new SkyService(() => now, seeded(3));
  const heard: string[] = [];
  s.listeners.add((zone, state) => heard.push(`${zone}:${state.weather.to}`));
  const first = s.weather("aetheria");
  now = first.until + 1;
  s.tick();
  assert.notDeepEqual(s.weather("aetheria"), first, "a new spell begins");
  assert.ok(
    heard.some((h) => h.startsWith("aetheria:")),
    "rooms hear about the change",
  );

  s.setWeather("terra", "storm");
  const storm = s.weather("terra");
  assert.equal(storm.to, "storm");
  assert.equal(storm.since, now);
  assert.ok(storm.blend === 0 || storm.blend === 20_000, "the owner's change still blends");
  assert.ok(storm.until - now >= 20 * 60_000, "and holds for a while");

  assert.equal(s.isNight(), false);
  s.skipTo("night");
  assert.equal(gameClock(s.time()).phase, "night");
  assert.equal(s.isNight(), true);
  assert.ok(isNightAt(s.time()));
  s.skipTo("dawn");
  assert.equal(gameClock(s.time()).phase, "dawn", "only ever forwards, to the next dawn");
  s.stop();
});

test("Night in the wilds: monsters stronger, rewards richer, decided as each floor begins", () => {
  let night = false;
  const sim = new DungeonSim({ isNight: () => night }, 9);
  const day = floorPlan(12);
  sim.startFloor(12);
  assert.equal(sim.night, false);
  assert.equal(sim.plan.hpScale, day.hpScale);

  night = true;
  sim.startFloor(13);
  const plain = floorPlan(13);
  assert.equal(sim.night, true);
  assert.ok(Math.abs(sim.plan.hpScale - plain.hpScale * NIGHT_BONUS.monsterHp) < 1e-9);
  assert.ok(Math.abs(sim.plan.damageScale - plain.damageScale * NIGHT_BONUS.monsterDamage) < 1e-9);
  assert.ok(Math.abs(sim.plan.rewardScale - plain.rewardScale * NIGHT_BONUS.nexium) < 1e-9);
  assert.equal(sim.plan.clearNexium, Math.round(plain.clearNexium * NIGHT_BONUS.nexium));

  // Dawn breaking mid-floor changes nothing until the next floor.
  night = false;
  assert.equal(sim.night, true);
});

/* ---------- In the rooms ---------- */

const PORT = 25688;
const mem = memoryServices();
setServices(mem);
const server = makeServer();
for (const [uid, name] of [
  ["owner", "Skywright"],
  ["kit", "Kittering"],
] as const) {
  mem.legends.set(uid, { name, classId: "mage", appearance: DEFAULT_APPEARANCE });
  mem.progress.set(uid, { ...defaultProgress(), nexium: 500, grants: { initialSpawn: true } });
}
mem.admins.add("owner");

before(async () => {
  setSky(new SkyService());
  await server.listen(PORT);
});
after(() => {
  sky().stop();
  return server.gracefullyShutdown(false);
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check: () => boolean, ms = 4000, what = "condition") {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}

function connect(uid: string) {
  const c = new Client(`http://localhost:${PORT}`);
  c.auth.token = `test:${uid}`;
  return c;
}

function watchSky(room: Room) {
  const states: SkyState[] = [];
  room.onMessage(SKY_MESSAGES.state, (s: SkyState) => states.push(s));
  room.onMessage("*", () => {});
  return states;
}

test("Everyone in a zone gets the server's clock and weather on joining, and every change after", async () => {
  const a = await connect("owner").joinOrCreate("aetheria");
  const aSky = watchSky(a);
  const b = await connect("kit").joinOrCreate("aetheria");
  const bSky = watchSky(b);
  await a.request(HUB_MESSAGES.hello);
  await b.request(HUB_MESSAGES.hello);
  await waitFor(() => aSky.length > 0 && bSky.length > 0, 3000, "sky state on join");
  assert.ok(Math.abs(aSky[0]!.serverNow - Date.now()) < 2000, "the server's own clock");
  assert.equal(aSky[0]!.weather.zone, "aetheria");

  // Not an owner: refused, as if the tool didn't exist; nothing changes, nothing is logged.
  const before = mem.adminLog.length;
  const refused = (await b.request(ADMIN_MESSAGES.sky, { zone: "aetheria", weather: "storm" })) as AdminResponse;
  assert.deepEqual(refused, { ok: false, error: NOT_A_REQUEST });
  assert.equal(mem.adminLog.length, before);

  // The owner changes the weather: both screens hear the same change.
  const ok = (await a.request(ADMIN_MESSAGES.sky, { zone: "aetheria", weather: "storm" })) as AdminResponse;
  assert.equal(ok.ok, true);
  await waitFor(() => bSky.some((s) => s.weather.to === "storm"), 3000, "the storm reaching the other Legend");
  assert.ok(aSky.some((s) => s.weather.to === "storm"));
  assert.equal(mem.adminLog.at(-1)!.action, "sky");
  assert.equal(mem.adminLog.at(-1)!.details.weather, "storm");

  // Skipping to night shifts everyone's clock the same way.
  await a.request(ADMIN_MESSAGES.sky, { zone: "aetheria", phase: "night" });
  await waitFor(() => bSky.some((s) => s.clockShift !== 0), 3000, "the clock shift");
  const last = bSky.at(-1)!;
  assert.equal(gameClock(last.serverNow + last.clockShift).phase, "night");
  const bad = (await a.request(ADMIN_MESSAGES.sky, { zone: "moon", weather: "snow" })) as AdminResponse;
  assert.equal(bad.ok, false);
  await a.leave();
  await b.leave();
});

test("Terra's floors begin at night with the bonus, and Terra's weather reaches its rooms", async () => {
  sky().skipTo("night");
  const room = await connect("kit").create("terra", { start: 1 });
  const states = watchSky(room);
  const events: CombatEvent[] = [];
  room.onMessage(DUNGEON_MESSAGES.fx, (batch: CombatEvent[]) => events.push(...batch));
  await room.request(DUNGEON_MESSAGES.hello);
  await waitFor(() => states.length > 0, 3000, "Terra's sky");
  assert.equal(states[0]!.weather.zone, "terra");
  const { matchMaker } = await import("@colyseus/core");
  const sim = (matchMaker.getLocalRoomById(room.roomId) as unknown as { sim: DungeonSim }).sim;
  assert.equal(sim.night, true, "a floor begun at night");
  sky().setWeather("terra", "rain");
  await waitFor(() => states.some((s) => s.weather.to === "rain"), 3000, "Terra's rain");
  await room.leave();
});
