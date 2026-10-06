"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { HEX_W, hexDistance, worldToHex, type TownLayout } from "@eternal-nexus/shared";
import { swayMaterial } from "./wind";

// Tufts of grass across the capital's lawns, swaying in the wind (more on
// higher graphics settings, none on Low). Five thin blades each, in the
// lawn's yellow-green, darker at the root; kept clear of roads and anything
// solid.

function tuftGeometry(): THREE.BufferGeometry {
  const blades: number[] = [];
  const colors: number[] = [];
  const normals: number[] = [];
  const root = new THREE.Color("#8E9A2E");
  const tip = new THREE.Color("#D8DE68");
  const BLADES = 5;
  for (let i = 0; i < BLADES; i++) {
    const a = (i * Math.PI * 2) / BLADES + 0.4 * Math.sin(i * 7.1);
    const w = 0.028;
    const h = 0.2 + (0.07 * ((i * 37) % 5)) / 4;
    const out = 0.06 + 0.04 * (i % 2);
    // A thin blade leaning outwards from the tuft's centre.
    const px = Math.cos(a + Math.PI / 2) * w;
    const pz = Math.sin(a + Math.PI / 2) * w;
    const tx = Math.cos(a) * out;
    const tz = Math.sin(a) * out;
    // Both faces, wound each way, lit like the lawn beneath (normals up): blades never go dark side-on or from behind.
    blades.push(-px, 0, -pz, px, 0, pz, tx, h, tz, px, 0, pz, -px, 0, -pz, tx, h, tz);
    for (let k = 0; k < 2; k++) colors.push(root.r, root.g, root.b, root.r, root.g, root.b, tip.r, tip.g, tip.b);
    for (let k = 0; k < 6; k++) normals.push(0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(blades, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  return g;
}

export function Grass({ layout, count }: { layout: TownLayout; count: number }) {
  const mesh = useMemo(() => {
    const lawns = layout.tiles.filter((t) => t.model === "hex_grass" && hexDistance(worldToHex(t.x, t.z)) <= 5);
    const material = swayMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), {
      kind: "grass",
      amount: 0.55,
    });
    const mesh = new THREE.InstancedMesh(tuftGeometry(), material, count);
    let seed = 99;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    let placed = 0;
    for (let tries = 0; placed < count && tries < count * 6 && lawns.length; tries++) {
      const t = lawns[Math.floor(rand() * lawns.length)]!;
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * HEX_W * 0.48;
      const x = t.x + Math.cos(a) * d;
      const z = t.z + Math.sin(a) * d;
      if (layout.blockers.some((b) => Math.hypot(b.x - x, b.z - z) < b.r + 0.3)) continue;
      q.setFromAxisAngle(up, rand() * Math.PI * 2);
      const s = 0.8 + rand() * 0.9;
      m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s * (0.7 + rand() * 0.6), s));
      mesh.setMatrixAt(placed++, m);
    }
    mesh.count = placed;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    return mesh;
  }, [layout, count]);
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
