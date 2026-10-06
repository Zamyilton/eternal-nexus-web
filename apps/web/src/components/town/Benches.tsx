"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BENCH, type TownLayout } from "@eternal-nexus/shared";
import { wetMaterial } from "../sky/wind";

// The capital's benches (townLayout.ts places them): chunky wooden benches in
// the pack's bright low-poly style, all drawn in one instanced mesh. Legends
// sit on them (the seat height matches the pack's sitting clip).

const WOOD = "#B07A48";
const WOOD_DARK = "#7A5232";
const IRON = "#4A4650";

function painted(g: THREE.BufferGeometry, hex: string) {
  const c = new THREE.Color(hex);
  const flat = g.toNonIndexed();
  const n = flat.getAttribute("position").count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return flat;
}

/** One bench, its seat's front edge toward +Z, centred on the origin. */
export function benchGeometry(): THREE.BufferGeometry {
  const { length, depth, seatHeight } = BENCH;
  const parts: THREE.BufferGeometry[] = [];
  // Two planks for the seat, with a gap between.
  for (const z of [-depth / 4, depth / 4]) {
    parts.push(painted(new THREE.BoxGeometry(length, 0.06, depth / 2 - 0.02).translate(0, seatHeight - 0.03, z), WOOD));
  }
  // The back: a plank on two posts, leaning back a little.
  const back = new THREE.BoxGeometry(length, 0.16, 0.05).rotateX(-0.18).translate(0, seatHeight + 0.27, -depth / 2 - 0.02);
  parts.push(painted(back, WOOD));
  // Legs and back posts at either end, with an iron band under the seat.
  for (const x of [-length / 2 + 0.12, length / 2 - 0.12]) {
    for (const z of [-depth / 2 + 0.05, depth / 2 - 0.05]) {
      parts.push(painted(new THREE.BoxGeometry(0.07, seatHeight - 0.06, 0.07).translate(x, (seatHeight - 0.06) / 2, z), WOOD_DARK));
    }
    parts.push(painted(new THREE.BoxGeometry(0.07, 0.36, 0.06).rotateX(-0.18).translate(x, seatHeight + 0.15, -depth / 2 - 0.0), WOOD_DARK));
    parts.push(painted(new THREE.BoxGeometry(0.08, 0.04, depth).translate(x, seatHeight - 0.09, 0), IRON));
  }
  const g = mergeGeometries(parts);
  g.computeVertexNormals();
  return g;
}

export function Benches({ layout }: { layout: TownLayout }) {
  const mesh = useMemo(() => {
    const material = wetMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    const m = new THREE.InstancedMesh(benchGeometry(), material, layout.benches.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    layout.benches.forEach((b, i) => {
      m4.compose(new THREE.Vector3(b.x, 0, b.z), q.setFromAxisAngle(up, b.rotY), one);
      m.setMatrixAt(i, m4);
    });
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }, [layout]);
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    },
    [mesh],
  );
  return <primitive object={mesh} />;
}
