import assert from "node:assert/strict";
import { test } from "node:test";
import {
  APPEARANCE_OPTIONS, DEFAULT_APPEARANCE, parseAppearance,
  floorPlan, isBossFloor, isCheckpointFloor, SEALED_FLOOR,
} from "@eternal-nexus/shared";
import { hasBossScript } from "./dungeon/bosses";

test("outfits and dyes are appended without renumbering earlier Legends", () => {
  assert.equal(APPEARANCE_OPTIONS.of.length, 15);
  assert.equal(APPEARANCE_OPTIONS.oc.length, 16);
  assert.equal(APPEARANCE_OPTIONS.of[0]?.name, "Ranger tunic");
  assert.equal(APPEARANCE_OPTIONS.of[4]?.name, "Knight plate");
  assert.equal(APPEARANCE_OPTIONS.oc[7]?.name, "Sky");
  assert.deepEqual(parseAppearance(DEFAULT_APPEARANCE), DEFAULT_APPEARANCE);
  const newLook = { ...DEFAULT_APPEARANCE, of: 14, oc: 15 };
  assert.deepEqual(parseAppearance(newLook), newLook);
  assert.equal(parseAppearance({ ...newLook, of: 15 }), null);
});

test("Floor 100 is a scripted final boss, while the Architect's door remains the end", () => {
  const last = floorPlan(SEALED_FLOOR);
  const prev = floorPlan(90);
  assert.equal(isBossFloor(100), true);
  assert.equal(isCheckpointFloor(100), true);
  assert.equal(isBossFloor(99), false);
  assert.equal(prev.boss, "lich-sovereign");
  assert.equal(last.boss, "nexus-arbiter");
  assert.equal(last.sealed, false, "the sealed-door phase is entered after victory");
  assert.equal(hasBossScript(last.boss!), true);
  assert.equal(last.waves.length, 0, "the final encounter spawns a boss, not empty waves");
  assert.ok(last.bossHpScale > prev.bossHpScale * 1.8);
  assert.ok(last.damageScale > floorPlan(99).damageScale);
  assert.equal(last.traps.count, 0, "the scripted boss supplies its own telegraphs");
});
