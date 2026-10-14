import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { ghostPickBounds, localDragTarget } from "./previewDragMath";

test("3D picking intersects the ghost at a translated house origin, not empty room space", () => {
  const origin = { x: 80, z: -36 };
  const bounds = ghostPickBounds({ x0: -0.4, x1: 0.4, z0: 1.5, z1: 2.3 }, origin, 0.23);
  const ray = new THREE.Ray(new THREE.Vector3(80, 2.5, -34.1), new THREE.Vector3(0, -1, 0));
  assert.ok(ray.intersectBox(bounds, new THREE.Vector3()), "LMB over a small ghost can grab it");
  const elsewhere = new THREE.Ray(new THREE.Vector3(88, 2.5, -34.1), new THREE.Vector3(0, -1, 0));
  assert.equal(elsewhere.intersectBox(bounds, new THREE.Vector3()), null, "LMB away from ghost remains camera/game input");
});

test("dragging preserves mouse-to-furniture offset and yields house-local coordinates", () => {
  const origin = { x: 90, z: -15 };
  const current = { x: 1.5, z: -2 };
  // Cursor floor projection is NOT the furniture origin when the user grabs an edge.
  const pointerStart = { x: 91.1, z: -17.35 };
  const offset = { x: current.x - (pointerStart.x - origin.x),
    z: current.z - (pointerStart.z - origin.z) };
  assert.deepEqual(localDragTarget(pointerStart, origin, offset), current, "no jump when pointer goes down");
  const later = { x: pointerStart.x + 2.5, z: pointerStart.z - 1.25 };
  assert.deepEqual(localDragTarget(later, origin, offset), { x: 4, z: -3.25 }, "moves on the real room floor");
});

test("wall-mounted ghost can be grabbed at height and tiny books have a minimum target", () => {
  const box = ghostPickBounds({ x0: 2.1, x1: 2.25, z0: 0.1, z1: 0.3 }, { x: 30, z: 10 }, 0.08, 1.45);
  assert.ok(box.max.y > 1.5, "wall decorations have full-height pick volume");
  assert.ok(box.max.x - box.min.x > 0.25, "small book ghosts get useful LMB hit areas");
  assert.ok(new THREE.Ray(new THREE.Vector3(32.2, 1.3, 12), new THREE.Vector3(0, 0, -1))
    .intersectBox(box, new THREE.Vector3()), "wall mounted decorations can be grabbed in 3D");
});
