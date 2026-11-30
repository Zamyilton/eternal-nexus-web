"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { forestDarkness, type Placement, type WildsLayout } from "@eternal-nexus/shared";
import { loadGLTF } from "../three/gltf";
import { NamePlate } from "../three/NamePlate";
import { MagicCircle } from "../fx/MagicCircle";
import { swayMaterial, wetMaterial } from "../sky/wind";
import { scorchMaterial, type ScorchMap } from "./scorch";

// The Old Forest and the Open Plains: the KayKit Forest Nature Pack and the
// Medieval Hexagon pack's ground and terrain (public/models/wilds.glb, from
// tools/models/build-wilds.mjs), laid out by packages/shared wilds/zones.ts.
//
// - Instanced by model and by 48 m chunk, so only the chunks near the camera
//   are drawn (how near depends on the graphics setting; the fog hides the edge).
// - The forest darkens with depth and away from the trail, the Hollow most of
//   all (each instance is tinted by forestDarkness); the plains stay bright.
// - Everything chars where the fire passed and glows while it burns (scorch.ts).

export const WILDS_URL = "/models/wilds.glb";
const CHUNK = 48;

export function useWildsModels(): GLTF | null {
  const [gltf, setGltf] = useState<GLTF | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let cancelled = false;
    loadGLTF(WILDS_URL)
      .then((g) => !cancelled && setGltf(g))
      .catch((e: unknown) => !cancelled && setError(e));
    return () => {
      cancelled = true;
    };
  }, []);
  if (error) throw error instanceof Error ? error : new Error("Couldn't load the wilds' models.");
  return gltf;
}

/** Ground tints: the forest floor deep green, the plains sun-warmed. */
const GROUND_TINT = { forest: new THREE.Color("#8DB070"), plains: new THREE.Color("#F2E6A8"), arcadia: new THREE.Color("#B8F0C0") };
const DARK = new THREE.Color("#34463C");

interface Chunk {
  cx: number;
  cz: number;
  meshes: THREE.InstancedMesh[];
}

function materialKind(model: string): "tree" | "grass" | "cloth" | "solid" {
  if (/^(Tree_|tree_single|trees_)/.test(model)) return "tree";
  if (/^(Grass_|Bush_)/.test(model)) return "grass";
  if (model.startsWith("flag_")) return "cloth";
  return "solid";
}

function buildChunks(gltf: GLTF, layout: WildsLayout, materialFor: (model: string, source: THREE.Material) => THREE.Material): Chunk[] {
  gltf.scene.updateMatrixWorld(true);
  const byChunk = new Map<string, Map<string, Placement[]>>();
  for (const p of [...layout.ground, ...layout.objects]) {
    const key = `${Math.floor(p.x / CHUNK)},${Math.floor(p.z / CHUNK)}`;
    const models = byChunk.get(key) ?? new Map<string, Placement[]>();
    const list = models.get(p.model) ?? [];
    list.push(p);
    models.set(p.model, list);
    byChunk.set(key, models);
  }
  const place = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const scale = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const color = new THREE.Color();
  const forest = layout.zone === "forest";
  const out: Chunk[] = [];
  for (const [key, models] of byChunk) {
    const [cx, cz] = key.split(",").map(Number) as [number, number];
    const chunk: Chunk = { cx: (cx + 0.5) * CHUNK, cz: (cz + 0.5) * CHUNK, meshes: [] };
    for (const [model, list] of models) {
      const root = gltf.scene.getObjectByName(model);
      if (!root) {
        console.warn(`No model named ${model}`);
        continue;
      }
      const ground = model.startsWith("hex_");
      root.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh) return;
        const local = src.matrixWorld.clone();
        const mesh = new THREE.InstancedMesh(src.geometry, materialFor(model, src.material as THREE.Material), list.length);
        mesh.name = `${model}:${src.name}`;
        list.forEach((p, i) => {
          q.setFromAxisAngle(up, p.rotY);
          scale.setScalar(p.scale ?? 1);
          pos.set(p.x, p.y ?? 0, p.z);
          place.compose(pos, q, scale).multiply(local);
          mesh.setMatrixAt(i, place);
          // Deeper (and further from the trail) is darker in the forest.
          color.set("#FFFFFF");
          if (ground) color.copy(GROUND_TINT[layout.zone]);
          if (forest) color.lerp(DARK, forestDarkness(layout, p.x, p.z) * 0.75);
          mesh.setColorAt(i, color);
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.receiveShadow = true;
        mesh.castShadow = !ground;
        chunk.meshes.push(mesh);
      });
    }
    out.push(chunk);
  }
  return out;
}

export function WildsTerrain({
  layout,
  gltf,
  scorch,
  viewDistance,
}: {
  layout: WildsLayout;
  gltf: GLTF;
  scorch: ScorchMap;
  /** Chunks further than this from the camera aren't drawn (metres). */
  viewDistance: number;
}) {
  const camera = useThree((s) => s.camera);
  const built = useMemo(() => {
    const textures = new Map<string, THREE.Texture | null>();
    const materials = new Map<string, THREE.Material>();
    const all: THREE.Material[] = [];
    const materialFor = (model: string, source: THREE.Material) => {
      const src = source as THREE.MeshStandardMaterial;
      const pack = src.name || "hex";
      if (!textures.has(pack)) textures.set(pack, src.map ?? null);
      const kind = materialKind(model);
      const key = `${pack}|${kind}|${model.startsWith("hex_") ? "ground" : "standing"}`;
      let m = materials.get(key);
      if (!m) {
        // Flat-shaded like the capital (normals were dropped at build time), wet after rain, charred by fire.
        let mat: THREE.MeshLambertMaterial = wetMaterial(new THREE.MeshLambertMaterial({ map: textures.get(pack) ?? null, flatShading: true }));
        if (kind === "tree") mat = swayMaterial(mat, { kind: "tree", amount: 0.0011 });
        else if (kind === "grass") mat = swayMaterial(mat, { kind: "grass", amount: 0.12 });
        else if (kind === "cloth") mat = swayMaterial(mat, { kind: "cloth", amount: 0.09 });
        // Ground never fades; anything standing does, when it's in the way of the camera.
        m = scorchMaterial(mat, scorch, pack !== "hex" || !model.startsWith("hex_"));
        materials.set(key, m);
        all.push(m);
      }
      return m;
    };
    const chunks = buildChunks(gltf, layout, materialFor);
    const group = new THREE.Group();
    for (const c of chunks) for (const m of c.meshes) group.add(m);
    return { chunks, group, materials: all };
  }, [gltf, layout, scorch]);

  useEffect(
    () => () => {
      built.materials.forEach((m) => m.dispose());
      for (const c of built.chunks) for (const m of c.meshes) m.dispose();
    },
    [built],
  );

  // Only the chunks near the camera.
  const reach = viewDistance + CHUNK * 0.75;
  useFrame(() => {
    const { x, z } = camera.position;
    for (const c of built.chunks) {
      const visible = Math.hypot(c.cx - x, c.cz - z) < reach;
      for (const m of c.meshes) m.visible = visible;
    }
  });

  return (
    <group>
      <primitive object={built.group} />
      <Trail layout={layout} scorch={scorch} />
      {layout.gates.map((g) => (
        <GateVeil key={g.id} gate={g} />
      ))}
    </group>
  );
}

/** The trail through the zone: a worn dirt path. */
function Trail({ layout, scorch }: { layout: WildsLayout; scorch: ScorchMap }) {
  const { geometry, material } = useMemo(() => {
    const pts = layout.trail;
    const width = layout.zone === "forest" ? 2.6 : 3.4;
    const positions: number[] = [];
    const index: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)]!;
      const b = pts[Math.min(pts.length - 1, i + 1)]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const p = pts[i]!;
      positions.push(p.x + nx * width, 0.03, p.z + nz * width, p.x - nx * width, 0.03, p.z - nz * width);
      if (i > 0) {
        const k = i * 2;
        index.push(k - 2, k - 1, k, k - 1, k + 1, k);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    const m = scorchMaterial(
      wetMaterial(new THREE.MeshLambertMaterial({ color: layout.zone === "forest" ? "#8A7350" : "#C9A86A", transparent: true, opacity: 0.85, depthWrite: false })),
      scorch,
    );
    return { geometry: g, material: m };
  }, [layout, scorch]);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  return <mesh geometry={geometry} material={material} receiveShadow renderOrder={-1} />;
}

/** A gate's shimmering way through, and its name. */
function GateVeil({ gate }: { gate: WildsLayout["gates"][number] }) {
  const pulse = useRef(0.8);
  const toCapital = gate.to === "aetheria";
  const style = useMemo(
    () =>
      toCapital
        ? { color: "#E8C46A", accent: "#FFF3D6", points: 6, step: 2, runes: 22, spin: 0.6 }
        : { color: "#E5484D", accent: "#FF8A3D", points: 5, step: 2, runes: 20, spin: -0.7 },
    [toCapital],
  );
  useFrame(({ clock }) => {
    pulse.current = 0.7 + Math.sin(clock.elapsedTime * 1.8) * 0.18;
  });
  return (
    <group>
      <MagicCircle style={style} size={4.2} position={[gate.stand.x, 0.06, gate.stand.z]} opacity={pulse} />
      <NamePlate
        title={gate.label.split(" · ")[0]!}
        subtitle={gate.label.split(" · ").slice(1).join(" · ") || undefined}
        position={[gate.x, 6.2, gate.z]}
        height={1.1}
        near={[9, 16]}
        far={[70, 90]}
        color={toCapital ? "#E8C46A" : "#FF8A3D"}
      />
    </group>
  );
}
