"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Benches } from "./Benches";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { TOWN_SCALE, type Landmark, type Placement, type TownLayout } from "@eternal-nexus/shared";
import { loadGLTF } from "../three/gltf";
import { NamePlate } from "../three/NamePlate";
import { activeSky } from "../sky/activeSky";
import { swayMaterial, wetMaterial } from "../sky/wind";

const WINDOW_LIGHT = new THREE.Color("#FFB05A");

/**
 * Lights only the window panes: the town atlas is an 8 × 4 grid of colour
 * cells, and the buildings' panes all use the dark grey one (column 3, top
 * row). The map is the same grid with just that cell lit.
 */
let windows: THREE.CanvasTexture | null = null;
function windowMap(): THREE.CanvasTexture {
  if (windows) return windows;
  const c = document.createElement("canvas");
  c.width = 8;
  c.height = 4;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, 8, 4);
  g.fillStyle = "#fff";
  g.fillRect(3, 0, 1, 1);
  windows = new THREE.CanvasTexture(c);
  windows.flipY = false;
  windows.magFilter = THREE.NearestFilter;
  windows.minFilter = THREE.NearestFilter;
  windows.generateMipmaps = false;
  return windows;
}

// Aetheria's capital, built entirely from the KayKit Medieval Hexagon pack
// (tiles, buildings, nature and props from public/models/town.glb). Repeated
// pieces are drawn with instancing, and everything shares one material, so
// the whole town is a few dozen draw calls.

export const TOWN_URL = "/models/town.glb";

/** Instanced meshes for every placement, grouped by model (also used for the Terra dungeon). */
export function buildInstances(
  gltf: GLTF,
  placements: Placement[],
  material: THREE.Material | ((model: string) => THREE.Material),
  baseScale = TOWN_SCALE,
): THREE.Group {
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
      console.warn(`No model named ${model}`);
      continue;
    }
    root.traverse((o) => {
      const src = o as THREE.Mesh;
      if (!src.isMesh) return;
      // The mesh's transform within its model (includes the dequantization transform).
      const local = src.matrixWorld.clone();
      const mesh = new THREE.InstancedMesh(src.geometry, typeof material === "function" ? material(model) : material, list.length);
      mesh.name = `${model}:${src.name}`;
      list.forEach((p, i) => {
        q.setFromAxisAngle(up, p.rotY);
        scale.setScalar(baseScale * (p.scale ?? 1));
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
    // Windows glow at night (their panes use one cell of the pack's colour atlas), and everything looks wet after rain.
    const make = () =>
      wetMaterial(new THREE.MeshLambertMaterial({ map, flatShading: true, emissiveMap: windowMap(), emissive: "#000000" }));
    const material = make();
    // Trees bend in the wind; flags ripple from their poles.
    const trees = swayMaterial(make(), { kind: "tree", amount: 0.0028 });
    const cloth = swayMaterial(make(), { kind: "cloth", amount: 0.09 });
    const materials = [material, trees, cloth];
    const materialFor = (model: string) => (model.startsWith("flag_") ? cloth : /^(tree_single|trees_)/.test(model) ? trees : material);
    const group = buildInstances(gltf, [...layout.tiles, ...layout.objects], materialFor);
    group.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      if (!m.isInstancedMesh) return;
      // Ground tiles only catch shadows; everything standing casts them too.
      m.receiveShadow = true;
      m.castShadow = !m.name.startsWith("hex_");
    });
    return { group, materials };
  }, [gltf, layout]);

  useEffect(
    () => () => {
      town?.materials.forEach((m) => m.dispose());
      town?.group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
    },
    [town],
  );

  // Lamplight in the windows from dusk to dawn, flickering a little.
  useFrame(({ clock }) => {
    if (!town) return;
    const night = activeSky.frame?.night ?? 0;
    const k = THREE.MathUtils.smoothstep(night, 0.25, 0.75) * (0.92 + 0.08 * Math.sin(clock.elapsedTime * 3.1));
    for (const m of town.materials) {
      (m as THREE.MeshLambertMaterial).emissive.copy(WINDOW_LIGHT).multiplyScalar(k * 1.6);
    }
  });

  if (!town || !gltf) return null;
  return (
    <group>
      <primitive object={town.group} />
      <Benches layout={layout} />
      <Clouds gltf={gltf} />
      {layout.landmarks.map((l) => (
        <LandmarkLabel key={l.id} landmark={l} />
      ))}
    </group>
  );
}

const DUSK_CLOUD = new THREE.Color("#FFB38A");
const STORM_CLOUD = new THREE.Color("#5C636E");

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

  const tint = useMemo(() => new THREE.Color(), []);
  useFrame((_, delta) => {
    const f = activeSky.frame;
    // Clouds drift with the wind and take the sky's light: white by day, gold at dusk, grey in a storm, dark at night.
    const speed = 0.6 + (f?.wind ?? 0.2) * 3;
    if (f) {
      tint
        .setRGB(1, 1, 1)
        .lerp(DUSK_CLOUD, f.golden * 0.7)
        .lerp(STORM_CLOUD, Math.max(0, f.cloud - 0.4) * 1.4);
      tint.multiplyScalar(0.12 + 0.88 * f.daylight + f.flash * 0.8);
    }
    for (const c of group.current?.children ?? []) {
      c.position.x += delta * speed;
      if (c.position.x > 80) c.position.x = -80;
      if (f)
        c.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
          if (m?.color) {
            m.color.copy(tint);
            m.opacity = 0.92 * (1 - 0.5 * f.haze);
          }
        });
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

function LandmarkLabel({ landmark }: { landmark: Landmark }) {
  return (
    <NamePlate
      title={landmark.name}
      subtitle={landmark.subtitle}
      position={[landmark.x, landmark.labelY, landmark.z]}
      height={landmark.subtitle ? 1.25 : 0.9}
    />
  );
}
