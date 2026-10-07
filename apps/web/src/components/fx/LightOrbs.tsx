"use client";

// Light Orbs (the Church's light magic): a small orb that floats over a
// Legend's shoulder and lights the way. Illumination only. Everyone's orbs are
// drawn as glowing sprites with a pool of light on the ground (cheap); a small
// fixed pool of real lights goes to the orbs nearest the camera, like the
// capital's lanterns (Lamps.tsx). Orbs ease after their Legend so they trail
// a little, and bob.

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { activeSky } from "../sky/activeSky";
import { useQuality } from "./quality";

export interface OrbSource {
  key: string;
  x: number;
  y: number;
  z: number;
}

const ORB = new THREE.Color("#FFF1B8");
const MAX_ORBS = 16;

let glowTex: THREE.CanvasTexture | null = null;
function glow(): THREE.CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,250,220,0.7)");
  grad.addColorStop(1, "rgba(255,240,200,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

/** `sources` is read every frame: the Legends whose orb is lit, with their positions. */
export function LightOrbs({ sources }: { sources: () => OrbSource[] }) {
  const q = useQuality();
  // Fixed per quality (changing the number of lights recompiles every material).
  const realCount = q.shadowMap >= 2048 ? 3 : q.shadowMap > 0 ? 2 : 1;
  const mats = useMemo(
    () => ({
      core: new THREE.SpriteMaterial({ map: glow(), color: ORB, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      halo: new THREE.SpriteMaterial({ map: glow(), color: ORB, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }),
      pool: new THREE.MeshBasicMaterial({
        map: glow(),
        color: ORB,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    }),
    [],
  );
  const groups = useRef<THREE.Group[]>([]);
  const pools = useRef<THREE.Mesh[]>([]);
  const lights = useRef<THREE.PointLight[]>([]);
  const smooth = useRef(new Map<string, THREE.Vector3>());

  useFrame(({ clock, camera }, dt) => {
    const t = clock.elapsedTime;
    const list = sources().slice(0, MAX_ORBS);
    const night = activeSky.zone === "terra" ? 1 : (activeSky.frame?.night ?? 0);
    const seen = new Set<string>();
    const k = 1 - Math.exp(-dt * 6);
    list.forEach((s, i) => {
      seen.add(s.key);
      const target = new THREE.Vector3(s.x + 0.45, s.y + 2.05 + Math.sin(t * 2.2 + i) * 0.08, s.z - 0.25);
      let p = smooth.current.get(s.key);
      if (!p) smooth.current.set(s.key, (p = target.clone()));
      else if (p.distanceTo(target) > 6) p.copy(target);
      else p.lerp(target, k);
      const g = groups.current[i];
      if (g) {
        g.visible = true;
        g.position.copy(p);
        g.scale.setScalar(1 + Math.sin(t * 5 + i) * 0.05);
      }
      const pool = pools.current[i];
      if (pool) {
        pool.visible = true;
        pool.position.set(p.x, s.y + 0.05, p.z);
      }
    });
    for (let i = list.length; i < MAX_ORBS; i++) {
      if (groups.current[i]) groups.current[i]!.visible = false;
      if (pools.current[i]) pools.current[i]!.visible = false;
    }
    for (const key of smooth.current.keys()) if (!seen.has(key)) smooth.current.delete(key);
    mats.pool.opacity = 0.08 + 0.22 * night;
    mats.halo.opacity = 0.3 + 0.3 * night;

    // Real light for the orbs nearest the camera.
    const near = list
      .map((s, i) => [i, Math.hypot(s.x - camera.position.x, s.z - camera.position.z)] as const)
      .sort((a, b) => a[1] - b[1])
      .slice(0, realCount);
    lights.current.forEach((light, j) => {
      const i = near[j]?.[0];
      const g = i === undefined ? undefined : groups.current[i];
      if (!g) {
        light.intensity = 0;
        return;
      }
      light.position.copy(g.position);
      light.intensity = (4 + 10 * night) * (0.95 + Math.sin(t * 7 + j) * 0.05);
    });
  });

  return (
    <group>
      {Array.from({ length: MAX_ORBS }, (_, i) => (
        <group
          key={i}
          visible={false}
          ref={(g) => {
            if (g) groups.current[i] = g;
          }}
        >
          <sprite material={mats.halo} scale={1.1} />
          <sprite material={mats.core} scale={0.38} />
        </group>
      ))}
      {Array.from({ length: MAX_ORBS }, (_, i) => (
        <mesh
          key={`p${i}`}
          visible={false}
          material={mats.pool}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={6}
          ref={(m) => {
            if (m) pools.current[i] = m;
          }}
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
          color={ORB}
          intensity={0}
          distance={12}
          decay={2}
        />
      ))}
    </group>
  );
}
