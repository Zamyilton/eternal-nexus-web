// Seraphina's Archer's Lodge and Tyrian's Red Room (canon: Training Grounds).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  aetheriaTown,
  canBeBook,
  denizensFor,
  defaultProgress,
  DIALOGUES,
  learnBlock,
  normalizeProgress,
  NPC_LIST,
  NPCS,
  RED_ROOM,
  referralsLeft,
  SKILL_COMBAT,
  SKILLS,
  skillsTaughtBy,
  townFor,
  FORBIDDEN_IN_DIALOGUE,
} from "@eternal-nexus/shared";
import { learnSkill } from "./economy/rules";
import { openByReferral, openByReputation, returnReferral, spendReferral } from "./economy/redRoom";

const legend = (over: Partial<ReturnType<typeof defaultProgress>> = {}) => ({ ...defaultProgress(), nexium: 50_000, ...over });

test("Seraphina teaches archery to every class; each skill has a combat effect", () => {
  const taught = skillsTaughtBy("seraphina");
  assert.deepEqual(taught.map((s) => s.id).sort(), ["aimed-shot", "arrow-volley", "hawk-eye", "piercing-arrow"]);
  for (const classId of ["swordsman", "mage", "merchant"] as const) {
    const out = learnSkill(legend(), classId, "aimed-shot");
    assert.ok(out.ok, `${classId} learns Aimed Shot`);
  }
  for (const s of [...taught, ...skillsTaughtBy("tyrian")]) {
    assert.equal(s.classId, "any", `${s.id} is open to every class`);
    assert.ok(SKILL_COMBAT[s.id], `${s.id} has a combat effect`);
  }
  // The line holds: Piercing Arrow needs Aimed Shot first.
  assert.ok(learnBlock(SKILLS["piercing-arrow"]!, "mage", legend({ level: 20 })));
  assert.equal(learnBlock(SKILLS["piercing-arrow"]!, "mage", legend({ level: 20, skills: ["aimed-shot"] })), null);
});

test("Tyrian's arts go only to those the Red Room has let in, from him or a book", () => {
  const out = learnSkill(legend({ level: 30 }), "swordsman", "vanish");
  assert.equal(out.ok, false);
  assert.ok(learnBlock(SKILLS.vanish!, "swordsman", legend({ level: 30 }), "book"));
  const member = legend({ level: 30, redRoom: { at: 1, by: "reputation" } });
  assert.ok(learnSkill(member, "swordsman", "vanish").ok);
  // Never found in loot either: only Tyrian teaches them.
  for (const s of skillsTaughtBy("tyrian")) assert.equal(canBeBook(s), false, s.id);
});

test("The door opens by reputation at the threshold, once", () => {
  assert.equal(openByReputation(legend({ level: RED_ROOM.level - 1 })).ok, false);
  const out = openByReputation(legend({ level: RED_ROOM.level }), 123);
  assert.ok(out.ok);
  assert.deepEqual(out.progress.redRoom, { at: 123, by: "reputation" });
  assert.equal(openByReputation(out.progress).ok, false);
});

test("A member vouches for a few, ever; a referral to someone already in is returned", () => {
  let member = legend({ redRoom: { at: 1, by: "reputation" } });
  assert.equal(spendReferral(legend()).ok, false, "only members vouch");
  for (let i = 0; i < RED_ROOM.referrals; i++) {
    const out = spendReferral(member);
    assert.ok(out.ok);
    member = out.progress;
  }
  assert.equal(referralsLeft(member), 0);
  assert.equal(spendReferral(member).ok, false);
  const back = returnReferral(member);
  assert.ok(back.ok);
  assert.equal(referralsLeft(back.progress), 1);

  const opened = openByReferral(legend(), { uid: "u1", name: "Ayo" }, "Bisi", 5);
  assert.ok(opened.ok);
  assert.deepEqual(opened.progress.redRoom, { at: 5, by: "u1", from: "Ayo" });
  assert.equal(openByReferral(opened.progress, { uid: "u2", name: "Chi" }, "Bisi").ok, false);
  // The access survives a save and load.
  assert.deepEqual(normalizeProgress(JSON.parse(JSON.stringify(opened.progress))).redRoom, { at: 5, by: "u1", from: "Ayo" });
});

test("Only members see the Red Room's name and Tyrian; Seraphina stands at the Lodge", () => {
  const town = aetheriaTown();
  assert.ok(town.npcs.some((n) => n.id === "seraphina"));
  const outsider = townFor(town, false);
  assert.ok(!outsider.npcs.some((n) => NPCS[n.id].secret));
  assert.ok(!outsider.landmarks.some((l) => l.id === "red-room"));
  assert.ok(townFor(town, true).landmarks.some((l) => l.id === "red-room"));
  assert.ok(!denizensFor(NPC_LIST, false).some((n) => n.id === "tyrian"));
  assert.ok(denizensFor(NPC_LIST, true).some((n) => n.id === "tyrian"));
  // Tyrian is no invisible wall to those who can't see him.
  const tyrian = town.npcs.find((n) => n.id === "tyrian")!;
  assert.ok(!town.blockers.some((b) => b.h === 0 && Math.hypot(b.x - tyrian.x, b.z - tyrian.z) < 0.01));
});

test("Neither new Denizen gives hidden lore away in what they say", () => {
  for (const id of ["seraphina", "tyrian"] as const) {
    const text = JSON.stringify({ ...DIALOGUES[id], npcId: "" });
    for (const bad of FORBIDDEN_IN_DIALOGUE) assert.doesNotMatch(text, bad, id);
  }
});
