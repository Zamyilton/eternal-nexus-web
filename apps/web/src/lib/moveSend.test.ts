import assert from "node:assert/strict";
import { test } from "node:test";
import { cornerToSend } from "./moveSend";

const at = (x: number, z: number) => ({ x, z, y: 0, rotY: 0, gait: 1 as const, air: false });

test("a bend in the path is sent at once; a straight line or a tiny wobble isn't", () => {
  // Walking north, then turning east round a corner: the corner goes out.
  assert.deepEqual(cornerToSend(at(0, 0), at(0, 0.4), at(0.05, 0.4)), at(0, 0.4));
  // Straight on: nothing extra.
  assert.equal(cornerToSend(at(0, 0), at(0, 0.4), at(0, 0.45)), null);
  // A gentle curve (under 20°): nothing extra yet.
  assert.equal(cornerToSend(at(0, 0), at(0, 0.4), at(0.01, 0.45)), null);
  // Barely moved since the last send: too small to count.
  assert.equal(cornerToSend(at(0, 0), at(0, 0.03), at(0.05, 0.03)), null);
  // Nothing sent yet, or no previous frame.
  assert.equal(cornerToSend(null, at(0, 0.4), at(1, 1)), null);
  assert.equal(cornerToSend(at(0, 0), null, at(1, 1)), null);
});
