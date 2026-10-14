import assert from "node:assert/strict";
import { test } from "node:test";
import { aetheriaTown, isWalkable } from "@eternal-nexus/shared";
import { capitalPublicDoors, civicRoute, civicSegmentClear } from "./capitalLifeMath";

test("capital civilians target public doorsteps only, never player-owned homes", () => {
  const layout = aetheriaTown();
  const doors = capitalPublicDoors(layout);
  assert.ok(doors.length >= 4, "public destinations include inn, library, market and church");
  assert.ok(doors.some(d => d.id === "inn"), "visitors go to the inn");
  for (const d of doors) {
    assert.ok(isWalkable(layout, d.x, d.z, 0.22), `${d.id} doorstep is outside building collision`);
    assert.ok(!d.id.includes("plot") && d.id !== "house", "no Legend homes used as civilian shelter");
  }
});

test("civilian routes connect multiple public destinations without clipping buildings", () => {
  const layout = aetheriaTown();
  const doors = capitalPublicDoors(layout);
  let reachable = 0;
  for (let i=0; i<Math.min(4, doors.length); i++) {
    for (let j=i+1; j<Math.min(5, doors.length); j++) {
      const start = doors[i]!, end = doors[j]!;
      const path = civicRoute(layout, start, end);
      if (!path.length) continue;
      reachable++;
      let previous: { x: number; z: number } = start;
      for (const next of path) {
        assert.ok(civicSegmentClear(layout, previous, next), `${start.id} -> ${end.id} never crosses a building`);
        previous = next;
      }
      assert.ok(Math.hypot(previous.x-end.x, previous.z-end.z)<0.001);
    }
  }
  assert.ok(reachable >= 3, "multiple safe cross-city journeys available to pedestrians");
});
