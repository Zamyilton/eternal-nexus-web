// Balance spot checks (Phase 3c): floors 10, 30, 50, 70 and 90, each class
// played by the scripted Legend at the level and gear the floor is tuned for
// (growth/balance.ts; the owner's "test kit" tool makes the same Legend). Each
// must clear the floor without falling, needing some potions but not living
// on them. Also checks the test kit tool itself.
//   npm test -w @eternal-nexus/server

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client } from "@colyseus/sdk";
import {
  ADMIN_MESSAGES,
  DEFAULT_APPEARANCE,
  DungeonBot,
  ELEMENT_IDS,
  HUB_MESSAGES,
  NOT_A_REQUEST,
  SKILL_LIST,
  buildOf,
  defaultProgress,
  expectedFloorForLevel,
  expectedLegend,
  maxVitals,
  type AdminResponse,
  type BotView,
  type ClassId,
} from "@eternal-nexus/shared";
import { DungeonSim } from "./dungeon/sim";
import { memoryServices } from "./memoryStore";
import { makeServer } from "./server";
import { setServices } from "./services";

function view(sim: DungeonSim): BotView {
  return {
    arena: sim.arena,
    phase: sim.phase,
    exitOpen: sim.exitOpen,
    me: sim.players.get("p")!,
    monsters: [...sim.monsters.values()].map((m) => ({
      x: m.x,
      z: m.z,
      radius: m.radius,
      kind: m.kind,
      active: m.anim !== "dead" && m.spawnLeft <= 0 && m.y < 1.5,
      shielded: m.shielded,
    })),
    marks: [...sim.marks.values()],
    shots: [...sim.shots.values()].map((s) => ({ hostile: s.from === "monster", x: s.x, z: s.z, vx: s.vx, vz: s.vz })),
    chests: [...sim.chests.values()],
  };
}

/** The best Health Potion a Legend of this level can buy restores this much (economy.ts ITEMS). */
const potionFor = (level: number) => (level >= 35 ? 700 : level >= 15 ? 250 : 50);

function spotCheck(floor: number, classId: ClassId, seed: number) {
  const b = expectedLegend(floor, classId);
  const v = maxVitals(b.stats);
  // A realistic kit: the class's current skills, and a Mage of one element (it rotates with the floor).
  const element = ELEMENT_IDS[(floor / 10) % ELEMENT_IDS.length];
  const skills = SKILL_LIST.filter((s) => s.classId === classId && !s.retired && !s.rare && !s.rank && !s.subclass && !s.branch && (!s.element || s.element === element)).map((s) => s.id);
  const sim = new DungeonSim({}, seed);
  const p = sim.addPlayer({
    id: "p",
    name: "Tester",
    classId,
    appearance: DEFAULT_APPEARANCE,
    stats: b.stats,
    power: b.power,
    level: b.level,
    skills: new Set(skills),
    hp: v.hp,
    maxHp: v.hp,
    mana: v.mana,
    maxMana: v.mana,
  });
  sim.startFloor(floor);
  const bot = new DungeonBot(classId, skills, 10);
  const dt = 1 / 30;
  let t = 0;
  let potions = 0;
  let lowest = 1;
  const done = () => sim.phase === "cleared" && [...sim.chests.values()].every((c) => c.opened);
  for (; t < 600 && !done() && p.alive; t += dt) {
    const a = bot.think(view(sim), dt);
    if (a.move && sim.walkable(a.move.x, a.move.z)) Object.assign(p, { x: a.move.x, z: a.move.z, rotY: a.move.rotY });
    if (a.potion) {
      sim.heal("p", potionFor(p.level), 0);
      potions++;
    }
    if (a.skill) sim.skill("p", a.skill.id, a.skill.aim, a.skill.dist);
    if (a.attack !== null) sim.attack("p", a.attack);
    sim.step(dt);
    sim.drainEvents();
    lowest = Math.min(lowest, p.hp / p.maxHp);
  }
  return { cleared: done(), alive: p.alive, seconds: Math.round(t), potions, lowest, level: b.level };
}

for (const floor of [10, 30, 50, 70, 90]) {
  test(`Balance spot check, floor ${floor}: each class at its expected level and gear clears it (simulated)`, () => {
    const lines: string[] = [];
    for (const classId of ["swordsman", "mage", "merchant"] as ClassId[]) {
      const r = spotCheck(floor, classId, floor * 7 + 1);
      lines.push(
        `${classId} L${r.level}: ${r.cleared ? "cleared" : r.alive ? "timed out" : "fell"} in ${r.seconds}s, ${r.potions} potions, lowest HP ${Math.round(r.lowest * 100)}%`,
      );
      assert.ok(r.cleared, `floor ${floor}, ${classId}: ${lines.at(-1)}`);
      // A real fight, not a walkover: bosses and deep floors should cost some HP.
      if (floor >= 30) assert.ok(r.lowest < 0.95, `floor ${floor}, ${classId} was never touched`);
    }
    console.info(`[balance] floor ${floor}: ${lines.join(" · ")}`);
  });
}

/* ---------- The owner's test kit ---------- */

const PORT = 25686;
const mem = memoryServices();
setServices(mem);
const server = makeServer();
mem.legends.set("own", { name: "Ownling", classId: "mage", appearance: DEFAULT_APPEARANCE });
mem.legends.set("pl", { name: "Plainly", classId: "mage", appearance: DEFAULT_APPEARANCE });
mem.admins.add("own");
before(() => server.listen(PORT));
after(() => server.gracefullyShutdown(false));

test("Owner test kit: become the typical Legend of a level (for spot checks), owner only and logged", async () => {
  const join = async (uid: string) => {
    const c = new Client(`http://localhost:${PORT}`);
    c.auth.token = `test:${uid}`;
    const room = await c.joinOrCreate("aetheria");
    room.onMessage("*", () => {});
    await room.request(HUB_MESSAGES.hello);
    return room;
  };
  const own = await join("own");
  const pl = await join("pl");
  const rid = () => `kit-${Math.random().toString(36).slice(2, 12)}`;
  assert.deepEqual(await pl.request(ADMIN_MESSAGES.kit, { level: 31, requestId: rid() }), { ok: false, error: NOT_A_REQUEST });
  const res = (await own.request(ADMIN_MESSAGES.kit, { level: 31, requestId: rid() })) as AdminResponse;
  assert.ok(res.ok && res.progress, JSON.stringify(res));
  const p = res.progress;
  assert.equal(p.level, 31);
  assert.equal(p.statPoints, 0);
  const expected = expectedLegend(expectedFloorForLevel(31), "mage");
  assert.deepEqual(buildOf(p).stats, expected.stats, "the same Legend the floors are tuned for");
  assert.equal(Object.keys(p.equipped).length, 5);
  assert.equal(mem.adminLog.filter((e) => e.action === "kit").length, 1);
  assert.equal(defaultProgress().level, 1);
  await own.leave();
  await pl.leave();
});
