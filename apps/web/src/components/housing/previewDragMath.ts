import * as THREE from "three";

/** A ray-pickable proxy matching the visible decor ghost, in world coordinates.
 * The tiny padding makes books and other low pieces practical to grab.
 */
export function ghostPickBounds(
  rect: { x0: number; x1: number; z0: number; z1: number },
  origin: { x: number; z: number },
  height: number,
  mount = 0,
): THREE.Box3 {
  const pad = 0.12;
  return new THREE.Box3(
    new THREE.Vector3(origin.x + rect.x0 - pad, 0.025, origin.z + rect.z0 - pad),
    new THREE.Vector3(
      origin.x + rect.x1 + pad,
      Math.max(0.28, height + mount + 0.14),
      origin.z + rect.z1 + pad,
    ),
  );
}

/** Preserve the initial grab offset so the ghost doesn't jump under the cursor.
 * Both new placement and relocation use the house's local X/Z floor plane.
 */
export function localDragTarget(
  floorPoint: { x: number; z: number },
  origin: { x: number; z: number },
  offset: { x: number; z: number },
): { x: number; z: number } {
  return { x: floorPoint.x - origin.x + offset.x, z: floorPoint.z - origin.z + offset.z };
}
