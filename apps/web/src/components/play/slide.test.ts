import assert from "node:assert/strict";
import { test } from "node:test";
import { tryMove } from "./slide";

// A wall along z = 1 (the Legend's radius already allowed for): nothing past it.
const wall = (_x: number, z: number) => z < 1;

test("walking straight into a wall stops; it doesn't drift off sideways", () => {
  const pos = { x: 0, z: 0.98 };
  const side = { current: 0 };
  for (let i = 0; i < 30; i++) tryMove(pos, { x: 0, z: 0.07 }, wall, side);
  assert.ok(Math.abs(pos.x) < 1e-9, `stayed put, x = ${pos.x}`);
});

test("walking into a wall at an angle slides along it, the same way every frame", () => {
  const pos = { x: 0, z: 0.98 };
  const side = { current: 0 };
  const xs: number[] = [];
  for (let i = 0; i < 20; i++) {
    assert.ok(tryMove(pos, { x: 0.03, z: 0.06 }, wall, side));
    xs.push(pos.x);
  }
  assert.ok(pos.z < 1);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i]! > xs[i - 1]!, "keeps sliding the way it was heading");
});

test("round a tree: walking at it a little off its middle goes round; someone stuck inside can walk out", () => {
  const tree = (x: number, z: number) => Math.hypot(x, z - 1) > 0.6;
  const pos = { x: 0.08, z: 0.4 };
  const side = { current: 0 };
  for (let i = 0; i < 40; i++) tryMove(pos, { x: 0, z: 0.06 }, tree, side);
  assert.ok(Math.abs(pos.x) > 0.3, "went round it");
  const stuck = { x: 0, z: 1 };
  assert.ok(tryMove(stuck, { x: 0.1, z: 0 }, tree, { current: 0 }));
});
