"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Lamp, TownLayout } from "@eternal-nexus/shared";
import { useQuality } from "../fx/quality";
import type { AtmosphereFrame } from "./atmosphere";

// The capital's street lanterns and the Portal Gate's torches. They light up
// one after another as dusk falls (and go out at dawn): a warm glass, a
// flickering flame, a pool of light on the ground. The few nearest the
// Legend also cast real light on the buildings around them (more on higher
// graphics settings); the rest glow cheaply.

const WARM = new THREE.Color("#FFB45E");
const GLASS_OFF = new THREE.Color("#3A3A40");
const POST = "#3B2A20";
const IRON = "#2A2930";

let glowTex: THREE.CanvasTexture | null = null;
function glow(): THREE.CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.3, "rgba(255,255,255,0.55)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

/** A lantern post: a post, an arm and an iron lantern frame (the glass is separate, it glows). */
function lanternGeometry(): THREE.BufferGeometry {
  const post = new THREE.CylinderGeometry(0.07, 0.09, 2.5, 6).translate(0, 1.25, 0);
  const foot = new THREE.CylinderGeometry(0.16, 0.2, 0.18, 6).translate(0, 0.09, 0);
  const arm = new THREE.BoxGeometry(0.5, 0.06, 0.06).translate(0.22, 2.42, 0);
  const cap = new THREE.ConeGeometry(0.2, 0.16, 4).rotateY(Math.PI / 4).translate(0.42, 2.3, 0);
  const base = new THREE.BoxGeometry(0.24, 0.04, 0.24).translate(0.42, 1.94, 0);
  const color = (g: THREE.BufferGeometry, hex: string) => {
    const c = new THREE.Color(hex);
    const n = g.getAttribute("position").count;
    g.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(
        new Array(n).fill(0).flatMap(() => [c.r, c.g, c.b]),
        3,
      ),
    );
    return g.toNonIndexed();
  };
  return mergeGeometries([color(post, POST), color(foot, POST), color(arm, IRON), color(cap, IRON), color(base, IRON)]);
}

/** A wall torch: a short stick angled out from the wall. */
function torchGeometry(): THREE.BufferGeometry {
  const stick = new THREE.CylinderGeometry(0.04, 0.05, 0.5, 6).rotateX(0.5).translate(0, -0.18, 0.08);
  const cup = new THREE.CylinderGeometry(0.09, 0.05, 0.12, 6).translate(0, 0.06, 0.12);
  const c = new THREE.Color(IRON);
  return mergeGeometries(
    [stick, cup].map((g) => {
      const n = g.getAttribute("position").count;
      g.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(
          new Array(n).fill(0).flatMap(() => [c.r, c.g, c.b]),
          3,
        ),
      );
      return g.toNonIndexed();
    }),
  );
}

/** Where each lamp's flame is. */
function flameAt(l: Lamp): THREE.Vector3 {
  return l.kind === "torch" ? new THREE.Vector3(l.x, (l.y ?? 2) + 0.22, l.z) : new THREE.Vector3(l.x + 0.42, 2.1, l.z);
}

export function Lamps({ layout, frame, focus }: { layout: TownLayout; frame: AtmosphereFrame; focus: RefObject<THREE.Object3D | null> }) {
  const q = useQuality();
  const lanterns = useMemo(() => layout.lamps.filter((l) => l.kind === "lantern"), [layout]);
  const torches = useMemo(() => layout.lamps.filter((l) => l.kind === "torch"), [layout]);
  const flames = useMemo(() => layout.lamps.map(flameAt), [layout]);

  const parts = useMemo(() => {
    const body = new THREE.InstancedMesh(lanternGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), lanterns.length);
    const glassMat = new THREE.MeshBasicMaterial({ color: GLASS_OFF.clone(), toneMapped: false });
    const glass = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.28, 0.2).translate(0.42, 2.1, 0), glassMat, lanterns.length);
    const torch = new THREE.InstancedMesh(
      torchGeometry(),
      new THREE.MeshLambertMaterial({ vertexColors: true }),
      Math.max(1, torches.length),
    );
    const m = new THREE.Matrix4();
    const qy = new THREE.Quaternion();
    lanterns.forEach((l, i) => {
      // Lanterns hang towards the road (the arm points back to where the road runs).
      qy.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0);
      m.compose(new THREE.Vector3(l.x, 0, l.z), qy, new THREE.Vector3(1, 1, 1));
      body.setMatrixAt(i, m);
      glass.setMatrixAt(i, m);
    });
    torches.forEach((l, i) => {
      qy.setFromAxisAngle(new THREE.Vector3(0, 1, 0), l.rotY ?? 0);
      m.compose(new THREE.Vector3(l.x, l.y ?? 2, l.z), qy, new THREE.Vector3(1, 1, 1));
      torch.setMatrixAt(i, m);
    });
    torch.count = torches.length;
    for (const mesh of [body, torch]) {
      mesh.castShadow = true;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    glass.instanceMatrix.needsUpdate = true;
    glass.computeBoundingSphere();
    return { body, glass, glassMat, torch };
  }, [lanterns, torches]);

  useEffect(
    () => () => {
      for (const mesh of [parts.body, parts.glass, parts.torch]) {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        mesh.dispose();
      }
    },
    [parts],
  );

  const flameMats = useMemo(
    () =>
      flames.map(
        () =>
          new THREE.SpriteMaterial({
            map: glow(),
            color: WARM,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            transparent: true,
            opacity: 0,
          }),
      ),
    [flames],
  );
  useEffect(() => () => flameMats.forEach((m) => m.dispose()), [flameMats]);
  const poolMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: glow(),
        color: WARM,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    [],
  );
  const sprites = useRef<THREE.Sprite[]>([]);
  const pools = useRef<THREE.Mesh[]>([]);
  // Real lights: a small pool moved to the lamps nearest the Legend.
  const realCount = q.level === "high" ? 4 : q.level === "medium" ? 2 : 0;
  const lights = useRef<THREE.PointLight[]>([]);
  const lit = useRef<number[]>(layout.lamps.map(() => 0));
  const assignAt = useRef(0);
  const nearest = useRef<number[]>([]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    // Lamplighting: each lamp catches at its own moment as night falls.
    layout.lamps.forEach((_, i) => {
      const at = 0.28 + ((i * 0.37) % 1) * 0.22;
      lit.current[i] = THREE.MathUtils.clamp((frame.night - at) * 5, 0, 1);
    });
    parts.glassMat.color
      .copy(GLASS_OFF)
      .lerp(WARM, Math.max(...lit.current.slice(0, lanterns.length), 0) * 1.0)
      .multiplyScalar(1 + 1.6 * frame.night);
    sprites.current.forEach((s, i) => {
      const k = lit.current[i] ?? 0;
      const flick = 0.85 + Math.sin(t * 11 + i * 2.1) * 0.08 + Math.sin(t * 27 + i) * 0.05;
      const torch = layout.lamps[i]?.kind === "torch";
      s.visible = k > 0.01;
      s.scale.setScalar((torch ? 0.75 : 0.55) * flick * (0.4 + 0.6 * k));
      (s.material as THREE.SpriteMaterial).opacity = k;
    });
    pools.current.forEach((p, i) => {
      const k = lit.current[i] ?? 0;
      p.visible = k > 0.01;
      p.scale.setScalar(5.2 * (0.96 + Math.sin(t * 9 + i) * 0.03));
    });
    poolMat.opacity = 0.22 * Math.max(...lit.current, 0) * (0.85 + 0.15 * Math.sin(t * 13));

    // Every half second, hand the real lights to the lamps nearest the Legend.
    const me = focus.current?.position;
    if (me && realCount > 0 && t - assignAt.current > 0.5) {
      assignAt.current = t;
      nearest.current = flames
        .map((f, i) => [i, Math.hypot(f.x - me.x, f.z - me.z)] as const)
        .sort((a, b) => a[1] - b[1])
        .slice(0, realCount)
        .map(([i]) => i);
    }
    lights.current.forEach((light, j) => {
      const i = nearest.current[j];
      if (i === undefined) {
        light.intensity = 0;
        return;
      }
      light.position.copy(flames[i]!);
      light.intensity = 15 * (lit.current[i] ?? 0) * (0.9 + Math.sin(t * 10 + i * 1.7) * 0.06 + Math.sin(t * 23 + i) * 0.04);
    });
  });

  return (
    <group>
      <primitive object={parts.body} />
      <primitive object={parts.glass} />
      {torches.length > 0 && <primitive object={parts.torch} />}
      {flames.map((f, i) => (
        <sprite
          key={`f${i}`}
          ref={(s) => {
            if (s) sprites.current[i] = s;
          }}
          position={f}
          material={flameMats[i]}
        />
      ))}
      {layout.lamps.map((l, i) => (
        <mesh
          key={`p${i}`}
          ref={(m) => {
            if (m) pools.current[i] = m;
          }}
          material={poolMat}
          position={[flames[i]!.x, 0.04, flames[i]!.z]}
          rotation={[-Math.PI / 2, 0, 0]}
          visible={false}
        >
          <planeGeometry args={[1, 1]} />
        </mesh>
      ))}
      {Array.from({ length: realCount }, (_, j) => (
        <pointLight
          key={`l${j}`}
          ref={(light) => {
            if (light) lights.current[j] = light;
          }}
          color={WARM}
          intensity={0}
          distance={13}
          decay={2}
        />
      ))}
    </group>
  );
}
