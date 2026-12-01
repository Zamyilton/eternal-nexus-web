// Canon systems: first-kill bonuses and the bestiary, the Grace of the Boundless, XP events off in tests.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_APPEARANCE, defaultProgress, learnBlock, maxVitals, ownClassMastered, SKILL_LIST, SKILLS } from "@eternal-nexus/shared";
import { DungeonSim, FIRST_KILL_XP } from "./dungeon/sim";
import { memoryServices } from "./memoryStore";
import { combatXpNow } from "./world/xpEvents";

function legend(bestiary?: Set<string>) {
  const sim = new DungeonSim({}, 5);
  const stats = defaultProgress().stats;
  const v = maxVitals(stats);
  sim.addPlayer({ id: "p", name: "P", classId: "swordsman", appearance: DEFAULT_APPEARANCE, stats, skills: new Set(), hp: v.hp, maxHp: v.hp, mana: 50, maxMana: 50, ...(bestiary ? { bestiary } : {}) });
  sim.startFloor(1);
  return sim;
}

test("first kill of a new monster type: a bonus, a bestiary entry and an event; the second kill pays normally", () => {
  const sim = legend(new Set());
  const p = sim.players.get("p")!;
  const a = sim.spawn("shade", 0, 0);
  sim.killMonster(a);
  const first = p.xpPending;
  const events = sim.drainEvents();
  assert.ok(events.some((e) => e.t === "bestiary" && e.kind === "shade"));
  assert.deepEqual(p.newKinds, ["shade"]);
  sim.killMonster(sim.spawn("shade", 1, 1));
  const second = p.xpPending - first;
  assert.ok(first > second * FIRST_KILL_XP, `first ${first}, then ${second}`);
  // Rooms without a bestiary (balance sims) aren't affected.
  const plain = legend();
  plain.killMonster(plain.spawn("shade", 0, 0));
  assert.equal(plain.drainEvents().some((e) => e.t === "bestiary"), false);
});

test("the Grace of the Boundless opens other classes' skills only after the Legend's own are mastered", () => {
  const otherSkill = SKILL_LIST.find((s) => s.classId === "mage" && !s.element && !s.rank && !s.subclass && !s.branch && !s.retired)!;
  const base = { ...defaultProgress(), level: 99, martialRank: 10 as const };
  assert.ok(learnBlock(otherSkill, "swordsman", base), "no Grace: rejected");
  assert.ok(learnBlock(otherSkill, "swordsman", { ...base, grace: true }), "Grace, own class unmastered: rejected");
  const own = SKILL_LIST.filter((s) => s.classId === "swordsman" && !s.retired && !s.power && !s.subclass && !s.branch && !s.element && !s.rank).map((s) => s.id);
  assert.ok(ownClassMastered("swordsman", own));
  assert.equal(learnBlock(otherSkill, "swordsman", { ...base, grace: true, skills: own }), null, "Grace, own class mastered: allowed");
  assert.ok(SKILLS[otherSkill.id]);
});

test("XP events are off on in-memory (test) services", () => {
  memoryServices();
  assert.equal(combatXpNow(Date.now()), 1);
});
