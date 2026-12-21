// The First Steps guide: shown to brand-new Legends only, each step read from
// what the server saved, and put away for good once finished or hidden.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  classTrainerOf,
  currentFirstStep,
  defaultProgress,
  firstStepsActive,
  firstStepsOf,
  normalizeProgress,
  SKILLS,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import { bankRun, grantStartingNexium, learnSkill, markGuideDone } from "./economy/rules";

const fresh = (): ProgressDoc => {
  const out = grantStartingNexium(defaultProgress());
  assert.ok(out.ok);
  return out.progress;
};

test("Only brand-new Legends get the guide; veterans never do", () => {
  assert.equal(firstStepsActive(fresh()), true);
  assert.equal(firstStepsActive({ ...defaultProgress(), grants: { initialSpawn: true } }), false);
  assert.equal(firstStepsActive(null), false);
});

test("Each class is sent to the Denizen who teaches its first skill, and can afford it", () => {
  for (const classId of ["swordsman", "mage", "merchant"] as const) {
    const trainer = classTrainerOf(classId);
    const cheapest = Object.values(SKILLS).filter((s) => s.classId === classId && s.trainer === trainer && !s.rank).sort((a, b) => a.price - b.price)[0];
    assert.ok(cheapest, `${classId} has a first skill at ${trainer}`);
    assert.ok(cheapest.price <= fresh().nexium, `${classId} can afford ${cheapest.name} with the starting Nexium`);
  }
  assert.equal(classTrainerOf("swordsman"), "kaelan");
  assert.equal(classTrainerOf("mage"), "thalorin");
  assert.equal(classTrainerOf("merchant"), "rorik");
});

test("Steps tick off from saved progress, in order", () => {
  let p = fresh();
  assert.equal(currentFirstStep(firstStepsOf(p, "swordsman"))?.id, "skill");

  const skill = Object.values(SKILLS).find((s) => s.classId === "swordsman" && s.trainer === "kaelan" && !s.rank && !s.level && s.price <= p.nexium)!;
  const learned = learnSkill(p, "swordsman", skill.id);
  assert.ok(learned.ok, learned.ok ? "" : learned.error);
  p = learned.progress;
  assert.equal(currentFirstStep(firstStepsOf(p, "swordsman"))?.id, "floor");

  p = { ...p, deepestFloor: 1 };
  assert.equal(currentFirstStep(firstStepsOf(p, "swordsman"))?.id, "bank");

  const banked = bankRun(p, "run-1", 40);
  assert.ok(banked.ok);
  p = banked.progress;
  assert.equal(p.grants.firstBank, true, "banking while the guide shows is remembered");
  assert.equal(currentFirstStep(firstStepsOf(p, "swordsman"))?.id, "stats");

  p = { ...p, alloc: { ...p.alloc, strength: 1 } };
  assert.equal(currentFirstStep(firstStepsOf(p, "swordsman")), null, "all done");
});

test("Banking nothing doesn't tick the bank step; veterans' banking adds no flag", () => {
  const p = fresh();
  const none = bankRun(p, "run-0", 0, 0);
  assert.equal(none.ok && none.progress.grants.firstBank, undefined);
  const vet = bankRun({ ...defaultProgress(), grants: { initialSpawn: true } }, "run-2", 50);
  assert.ok(vet.ok);
  assert.equal(vet.progress.grants.firstBank, undefined);
});

test("Putting the guide away is remembered, saved and loaded", () => {
  const p = fresh();
  const done = markGuideDone(p);
  assert.ok(done.ok && done.changed);
  assert.equal(firstStepsActive(done.progress), false);
  const again = markGuideDone(done.progress);
  assert.ok(again.ok && !again.changed);
  const vet = markGuideDone({ ...defaultProgress(), grants: { initialSpawn: true } });
  assert.ok(vet.ok && !vet.changed, "nothing to put away for a veteran");
  assert.equal(normalizeProgress(JSON.parse(JSON.stringify(p))).grants.guide, false);
  assert.equal(normalizeProgress(JSON.parse(JSON.stringify(done.progress))).grants.guide, true);
});
