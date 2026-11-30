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

test("Floor 100 is the canon sealed door: a checkpoint with no fight, and the Architect's door never opens", () => {
  const last = floorPlan(SEALED_FLOOR);
  assert.equal(isBossFloor(100), false);
  assert.equal(isCheckpointFloor(100), true);
  assert.equal(isBossFloor(90), true);
  assert.equal(floorPlan(90).boss, "lich-sovereign");
  assert.equal(hasBossScript("lich-sovereign"), true);
  assert.equal(last.boss, null);
  assert.equal(last.sealed, true);
  assert.equal(last.waves.length, 0, "nothing stirs on the deepest floor");
  assert.equal(last.traps.count, 0);
});
