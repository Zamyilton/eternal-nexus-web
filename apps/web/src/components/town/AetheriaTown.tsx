"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { loadGLTF } from "../three/gltf";
import { TOWN_SCALE, type Landmark, type Placement, type TownLayout } from "./townLayout";

// Aetheria's capital, built entirely from the KayKit Medieval Hexagon pack
// (tiles, buildings, nature and props from public/models/town.glb). Repeated
// pieces are drawn with instancing, and everything shares one material, so
// the whole town is a few dozen draw calls.

export const TOWN_URL = "/models/town.glb";

/** Instanced meshes for every placement, grouped by model. */
function buildInstances(gltf: GLTF, placements: Placement[], material: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const byModel = new Map<string, Placement[]>();
  for (const p of placements) {
    const list = byModel.get(p.model) ?? [];
    list.push(p);
    byModel.set(p.model, list);
  }
  gltf.scene.updateMatrixWorld(true);
  const place = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const scale = new THREE.Vector3();
  const pos = new THREE.Vector3();

  for (const [model, list] of byModel) {
    const root = gltf.scene.getObjectByName(model);
    if (!root) {
      console.warn(`town.glb has no model named ${model}`);
      continue;
    }
    root.traverse((o) => {
      const src = o as THREE.Mesh;
      if (!src.isMesh) return;
      // The mesh's transform within its model (includes the dequantization transform).
      const local = src.matrixWorld.clone();
      const mesh = new THREE.InstancedMesh(src.geometry, material, list.length);
      mesh.name = `${model}:${src.name}`;
      list.forEach((p, i) => {
        q.setFromAxisAngle(up, p.rotY);
        scale.setScalar(TOWN_SCALE * (p.scale ?? 1));
        pos.set(p.x, p.y ?? 0, p.z);
        place.compose(pos, q, scale).multiply(local);
        mesh.setMatrixAt(i, place);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    });
  }
  return group;
}

export function AetheriaTown({ layout }: { layout: TownLayout }) {
  const [gltf, setGltf] = useState<GLTF | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let cancelled = false;
    loadGLTF(TOWN_URL)
      .then((g) => !cancelled && setGltf(g))
      .catch((e: unknown) => !cancelled && setError(e));
    return () => {
      cancelled = true;
    };
  }, []);
  if (error) throw error instanceof Error ? error : new Error("Couldn't load the town models.");

  const town = useMemo(() => {
    if (!gltf) return null;
    let map: THREE.Texture | null = null;
    gltf.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!map && m?.map) map = m.map;
    });
    // The pack is faceted low-poly; normals were dropped at build time and flat shading rebuilds them.
    const material = new THREE.MeshLambertMaterial({ map, flatShading: true });
    return { group: buildInstances(gltf, [...layout.tiles, ...layout.objects], material), material };
  }, [gltf, layout]);

  useEffect(
    () => () => {
      town?.material.dispose();
      town?.group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
    },
    [town],
  );

  if (!town || !gltf) return null;
  return (
    <group>
      <primitive object={town.group} />
      <Clouds gltf={gltf} />
      {layout.landmarks.map((l) => (
        <LandmarkLabel key={l.id} landmark={l} />
      ))}
    </group>
  );
}

/** A few of the pack's clouds drifting high above the town. */
function Clouds({ gltf }: { gltf: GLTF }) {
  const group = useRef<THREE.Group>(null);
  const clouds = useMemo(() => {
    const out: THREE.Object3D[] = [];
    const specs: Array<[string, number, number, number, number]> = [
      ["cloud_big", -30, 34, -40, 3.4],
      ["cloud_small", 25, 30, -55, 3.0],
      ["cloud_big", 50, 38, 10, 3.6],
      ["cloud_small", -55, 32, 25, 2.8],
      ["cloud_big", 5, 40, 55, 3.2],
    ];
    for (const [name, x, y, z, s] of specs) {
      const src = gltf.scene.getObjectByName(name);
      if (!src) continue;
      const c = src.clone();
      c.position.set(x, y, z);
      c.scale.multiplyScalar(s);
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.material = new THREE.MeshBasicMaterial({ color: "#FFFFFF", transparent: true, opacity: 0.92, fog: false });
      });
      out.push(c);
    }
    return out;
  }, [gltf]);

  useFrame((_, delta) => {
    for (const c of group.current?.children ?? []) {
      c.position.x += delta * 0.6;
      if (c.position.x > 80) c.position.x = -80;
    }
  });

  return (
    <group ref={group}>
      {clouds.map((c, i) => (
        <primitive key={i} object={c} />
      ))}
    </group>
  );
}

/* ---------- Landmark labels ---------- */

function cssFont(variable: string, fallback: string) {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
  return v ? `${v}, ${fallback}` : fallback;
}

/** A billboard name plate drawn on a canvas in the site's fonts. */
function LandmarkLabel({ landmark }: { landmark: Landmark }) {
  const [texture, setTexture] = useState<{ tex: THREE.CanvasTexture; aspect: number } | null>(null);
  const sprite = useRef<THREE.Sprite>(null);

  // Fade labels that are very close (they'd cover the screen) or far away (clutter).
  useFrame(({ camera }) => {
    const s = sprite.current;
    if (!s) return;
    const d = camera.position.distanceTo(s.position);
    const near = THREE.MathUtils.smoothstep(d, 5, 9);
    const far = 1 - THREE.MathUtils.smoothstep(d, 45, 60);
    (s.material as THREE.SpriteMaterial).opacity = near * far;
    s.visible = near * far > 0.02;
  });

  useEffect(() => {
    let cancelled = false;
    let made: THREE.CanvasTexture | null = null;
    const draw = () => {
      if (cancelled) return;
      const display = cssFont("--font-display", "Georgia, serif");
      const text = cssFont("--font-text", "Georgia, serif");
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d")!;
      const titleFont = `500 64px ${display}`;
      const subFont = `600 30px ${text}`;
      ctx.font = titleFont;
      const tw = ctx.measureText(landmark.name).width;
      ctx.font = subFont;
      const sw = landmark.subtitle ? ctx.measureText(landmark.subtitle).width : 0;
      const w = Math.ceil(Math.max(tw, sw) + 64);
      const h = landmark.subtitle ? 136 : 96;
      canvas.width = w;
      canvas.height = h;
      // Plate
      ctx.fillStyle = "rgba(18, 14, 32, 0.82)";
      ctx.strokeStyle = "rgba(232, 196, 106, 0.55)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(2, 2, w - 4, h - 4, [8, 26, 8, 8]);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = titleFont;
      ctx.fillStyle = "#E8C46A";
      ctx.fillText(landmark.name, w / 2, landmark.subtitle ? 50 : h / 2 + 2);
      if (landmark.subtitle) {
        ctx.font = subFont;
        ctx.fillStyle = "#EDE6D6";
        ctx.fillText(landmark.subtitle, w / 2, 104);
      }
      made = new THREE.CanvasTexture(canvas);
      made.colorSpace = THREE.SRGBColorSpace;
      made.anisotropy = 4;
      setTexture({ tex: made, aspect: w / h });
    };
    // Wait for the web fonts so the labels use Grenze rather than a fallback.
    (document.fonts?.ready ?? Promise.resolve()).then(draw);
    return () => {
      cancelled = true;
      made?.dispose();
    };
  }, [landmark]);

  if (!texture) return null;
  const height = landmark.subtitle ? 1.25 : 0.9;
  return (
    <sprite ref={sprite} position={[landmark.x, landmark.labelY, landmark.z]} scale={[height * texture.aspect, height, 1]} renderOrder={10}>
      <spriteMaterial map={texture.tex} transparent depthWrite={false} fog={false} />
    </sprite>
  );
}
