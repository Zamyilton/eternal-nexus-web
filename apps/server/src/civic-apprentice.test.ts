import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultProgress, CIVIC_QUESTS, civicQuestProgress, civicQuestOf,
  apprenticeClassOf, apprenticeAttackId, apprenticeStrikeOf, apprenticeReach,
  type CivicQuestRequest,
} from "@eternal-nexus/shared";
import { civicQuestRule } from "./economy/civicQuests";

const now = Date.now();
const req = (id: keyof typeof CIVIC_QUESTS, op: "accept" | "claim"): CivicQuestRequest =>
  ({ id, op, requestId: `civic-test-${op}-${id}` });

test("trainer vocation owns weapon/attack semantics; high ranks use real rig moves", () => {
  assert.equal(apprenticeClassOf("kaelan"), "swordsman");
  assert.equal(apprenticeClassOf("thalorin"), "mage");
  assert.equal(apprenticeClassOf("rorik"), "merchant");
  assert.equal(apprenticeAttackId("thalorin"), "staff-bolt");
  assert.equal(apprenticeAttackId("rorik"), "crossbow-bolt");
  assert.ok(apprenticeReach("thalorin") > apprenticeReach("kaelan"));
  assert.ok(apprenticeReach("rorik") > apprenticeReach("kaelan"));
  assert.equal(apprenticeStrikeOf("thalorin", 8, 3), "magicRaise");
  assert.equal(apprenticeStrikeOf("kaelan", 8, 4), "leap");
  assert.equal(apprenticeStrikeOf("rorik", 8, 3), "luckyShot");
});

test("separate resident commissions do not touch daily missions or pay before the goal", () => {
  const p = defaultProgress();
  const originalDaily = structuredClone(p.daily);
  const accepted = civicQuestRule(req("civ-mara", "accept"), now)(p);
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;
  assert.equal(accepted.progress.civicQuest?.id, "civ-mara");
  assert.deepEqual(accepted.progress.daily, originalDaily);
  assert.equal(accepted.progress.nexium, p.nexium);
  assert.equal(civicQuestRule(req("civ-bren", "accept"), now)(accepted.progress).ok, false);
  assert.equal(civicQuestRule(req("civ-mara", "claim"), now)(accepted.progress).ok, false);
  const earned = structuredClone(accepted.progress);
  earned.records = { ...(earned.records ?? {}), kills: civicQuestOf("civ-mara").target };
  assert.equal(civicQuestProgress(earned)?.done, civicQuestOf("civ-mara").target);
  const claimed = civicQuestRule(req("civ-mara", "claim"), now + 1000)(earned);
  assert.equal(claimed.ok, true);
  if (!claimed.ok) return;
  assert.equal(claimed.progress.civicQuest, undefined);
  assert.equal(claimed.progress.nexium, p.nexium + civicQuestOf("civ-mara").rewardNexium);
  assert.ok(claimed.progress.xp >= civicQuestOf("civ-mara").rewardXp);
  assert.equal(civicQuestRule(req("civ-mara", "claim"), now+2000)(claimed.progress).ok, false);
  assert.equal(civicQuestRule(req("civ-mara", "accept"), now+2000)(claimed.progress).ok, false);
  assert.deepEqual(claimed.progress.daily, originalDaily);
});

test("depth commissions require NEW dungeon progress; old floor records don't count", () => {
  const p = defaultProgress();
  p.deepestFloor = 50;
  const accepted = civicQuestRule(req("civ-kira", "accept"), now)(p);
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;
  assert.equal(civicQuestProgress(accepted.progress)?.done, 0);
  assert.equal(civicQuestRule(req("civ-kira", "claim"), now)(accepted.progress).ok, false);
  const after = structuredClone(accepted.progress);
  after.deepestFloor = 51;
  assert.equal(civicQuestRule(req("civ-kira", "claim"), now)(after).ok, true);
});

test("untrusted quest IDs and operations never mint Nexium", () => {
  const p = defaultProgress();
  for (const bad of [
    { id: "civ-hacker", op: "accept", requestId: "hack" },
    { id: "civ-mara", op: "grant", requestId: "hack" },
  ]) {
    const out = civicQuestRule(bad as CivicQuestRequest, now)(p);
    assert.equal(out.ok, false);
    assert.equal(p.nexium, defaultProgress().nexium);
  }
});
