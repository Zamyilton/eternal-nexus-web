// Pieces the model packs don't have, made from simple shapes: Seraphina's
// longbow and an elf's pointed ears (canon: "Elemental Sovereign Seraphina,
// Elven Archer"). Sized in the rig's own units, like the pack's weapons.
// A GLB can replace either later without touching the callers.

import * as THREE from "three";

/** A longbow held in the left hand: stave along +Y, its back towards the target (+Z), the string towards the archer. */
export function makeBow(): THREE.Group {
  const g = new THREE.Group();
  g.name = "proc-bow";
  const half = 0.64;
  const draw = 0.2;
  // The stave: a smooth arc, thicker at the grip, tips bent back towards the archer.
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const y = -half + (2 * half * i) / 16;
    const k = y / half;
    // A recurve: the arc, with the last stretch flicking forward again at each tip.
    const z = -draw * k * k + 0.05 * Math.max(0, Math.abs(k) - 0.82) * 10 * 0.6;
    points.push(new THREE.Vector3(0, y, z));
  }
  const curve = new THREE.CatmullRomCurve3(points);
  const stave = new THREE.TubeGeometry(curve, 40, 0.042, 6, false);
  const wood = new THREE.MeshStandardMaterial({ color: "#D8C29A", roughness: 0.65, metalness: 0.05 });
  const gold = new THREE.MeshStandardMaterial({ color: "#E8C46A", roughness: 0.35, metalness: 0.7, emissive: "#5A4210", emissiveIntensity: 0.4 });
  g.add(new THREE.Mesh(stave, wood));
  // The grip, wrapped; gold caps at the tips.
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.2, 8), gold);
  g.add(grip);
  const top = points[points.length - 1]!;
  const bottom = points[0]!;
  for (const tip of [top, bottom]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), gold);
    cap.position.copy(tip);
    g.add(cap);
  }
  // The string, tip to tip.
  const len = top.distanceTo(bottom);
  const string = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.006, len, 4),
    new THREE.MeshBasicMaterial({ color: "#F4EBD8" }),
  );
  string.position.set(0, 0, (top.z + bottom.z) / 2);
  g.add(string);
  return g;
}

/** Two pointed ears on the head bone, in the skin's colour. */
export function makeElfEars(skin: string): THREE.Group {
  const g = new THREE.Group();
  g.name = "proc-elf-ears";
  const mat = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.8 });
  const shape = new THREE.ConeGeometry(0.08, 0.3, 6);
  shape.scale(1, 1, 0.45);
  for (const side of [1, -1]) {
    const ear = new THREE.Mesh(shape, mat);
    // Out from the side of the head, swept up and back.
    ear.position.set(side * 0.56, 0.5, -0.04);
    ear.rotation.set(-0.3, 0, -side * 1.2);
    g.add(ear);
  }
  return g;
}

/** Frees a piece's geometry and materials. */
export function disposeExtra(g: THREE.Object3D) {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
    }
  });
  g.removeFromParent();
}
