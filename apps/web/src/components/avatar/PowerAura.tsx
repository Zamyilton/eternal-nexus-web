"use client";

// Flowing anime-inspired aura plumes (not a cone): overlapping ribbons of
// energy rise around a Legend, twist, narrow and break into floating sparks.
// All effects are cosmetic; remote suppression is controlled by server output.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { ClassId } from "@eternal-nexus/shared";
import { quality } from "../fx/quality";

const HUES: Record<string, string> = {
  fire: "#FF783D", ice: "#91DEFF", lightning: "#FFE27A", earth: "#CDA574",
  water: "#3AABFF", wind: "#A4F1C7", light: "#FFF2B3", dark: "#8651C9",
};
const BRANCHES: Record<string, string> = {
  pyromancer: "fire", cryomancer: "ice", electromancer: "lightning", geomancer: "earth",
};
export function auraColorFor(cls: ClassId, branch?: string, affinity?: string): string {
  if (cls === "swordsman" || affinity === "white") return "#F5F5FF";
  if (cls === "merchant" || affinity === "gold") return "#E8C46A";
  return HUES[affinity ?? BRANCHES[branch ?? ""] ?? ""] ?? "#B59AFF";
}
const SEGMENTS = 9;
export function PowerAura({ color, level, strength, output = 1 }: { color: string; level: number; strength?: number; output?: number }) {
  const force = Math.max(1, strength ?? Math.max(1, level) * 25);
  const intensity = Math.min(1, Math.max(0.18, Math.log2(force + 1) / 11)) * Math.max(0, Math.min(1, output));
  const streams = Math.max(7, Math.round(12 * quality().burst));
  const sparks = Math.max(8, Math.round(25 * quality().burst));
  const wave = useRef<THREE.Mesh>(null);
  const particles = useRef<THREE.Points>(null);
  const ring = useRef<THREE.Mesh>(null);
  const waveGeometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    // Two triangles per upward-moving ribbon segment. No allocations per frame.
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(streams * SEGMENTS * 18), 3));
    return geo;
  }, [streams]);
  const sparkGeometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(sparks * 3), 3));
    return geo;
  }, [sparks]);
  const waveMat = useMemo(() => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.3, side: THREE.DoubleSide,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  }), [color]);
  const sparkMat = useMemo(() => new THREE.PointsMaterial({
    color, size: 0.065, transparent: true, opacity: 0.48,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  }), [color]);
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.24, side: THREE.DoubleSide,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  }), [color]);
  useEffect(() => () => {
    waveGeometry.dispose(); sparkGeometry.dispose();
    waveMat.dispose(); sparkMat.dispose(); ringMat.dispose();
  }, [waveGeometry, sparkGeometry, waveMat, sparkMat, ringMat]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const visible = intensity > 0.005;
    if (wave.current) wave.current.visible = visible;
    if (particles.current) particles.current.visible = visible;
    if (ring.current) ring.current.visible = visible;
    if (!visible) return;
    const pos = (waveGeometry.getAttribute("position") as THREE.BufferAttribute).array as Float32Array;
    let k = 0;
    const vertex = (angle: number, radius: number, y: number) => {
      pos[k++] = Math.sin(angle) * radius;
      pos[k++] = y;
      pos[k++] = Math.cos(angle) * radius;
    };
    const TAU = Math.PI * 2;
    const waveHeight = 1.25 + intensity * 0.95;
    for (let i = 0; i < streams; i++) {
      const origin = i * TAU / streams;
      const phase = i * 1.91;
      const length = waveHeight * (0.72 + 0.28 * (0.5 + Math.sin(phase * 2.2) * 0.5));
      const point = (j: number, edge: number) => {
        const q = j / SEGMENTS;
        const twist = t * (0.47 + intensity * 0.32) + q * (0.8 + Math.sin(phase) * 0.5);
        const a = origin + twist * 0.28 + Math.sin(t * 1.9 + phase + q * 8) * 0.085;
        const width = Math.sin(Math.PI * Math.min(0.995, 0.08 + q * 0.9)) * (0.18 + intensity * 0.2);
        const radius = (0.32 + 0.17 * Math.sin(q * 5 - t * 2.3 + phase) +
          0.13 * Math.sin(q * 11 + t * 1.7 + phase)) * (0.8 + intensity * 0.4);
        return { a: a + edge * width, r: Math.max(0.15, radius), y: 0.13 + q * length +
          Math.sin(t * 2.1 + phase + q * 6) * 0.075 };
      };
      for (let j = 0; j < SEGMENTS; j++) {
        const left = point(j, -1), right = point(j, 1);
        const nextLeft = point(j + 1, -1), nextRight = point(j + 1, 1);
        vertex(left.a, left.r, left.y);
        vertex(right.a, right.r, right.y);
        vertex(nextLeft.a, nextLeft.r, nextLeft.y);
        vertex(right.a, right.r, right.y);
        vertex(nextRight.a, nextRight.r, nextRight.y);
        vertex(nextLeft.a, nextLeft.r, nextLeft.y);
      }
    }
    waveGeometry.getAttribute("position").needsUpdate = true;
    const a = (sparkGeometry.getAttribute("position") as THREE.BufferAttribute).array as Float32Array;
    for (let i = 0; i < sparks; i++) {
      const q = (i * 0.618033 + t * (0.14 + intensity * 0.18)) % 1;
      const angle = i * 2.399963 + t * 0.36;
      const radius = 0.25 + Math.sin(q * Math.PI) * 0.37;
      a[i * 3] = Math.cos(angle) * radius;
      a[i * 3 + 1] = 0.13 + q * (1.2 + intensity * 1.2);
      a[i * 3 + 2] = Math.sin(angle) * radius;
    }
    sparkGeometry.getAttribute("position").needsUpdate = true;
    const pulse = 0.82 + 0.18 * Math.sin(t * 2.8);
    waveMat.opacity = (0.12 + 0.26 * intensity) * pulse;
    sparkMat.opacity = (0.16 + 0.64 * intensity) * pulse;
    ringMat.opacity = (0.08 + 0.24 * intensity) * pulse;
    if (ring.current) ring.current.rotation.z = t * (0.18 + intensity * 0.27);
  });
  return <group>
    <mesh ref={wave} geometry={waveGeometry} material={waveMat} frustumCulled={false} />
    <points ref={particles} geometry={sparkGeometry} material={sparkMat} frustumCulled={false} />
    <mesh ref={ring} material={ringMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.045, 0]}>
      <ringGeometry args={[0.48, 0.53, 40]} />
    </mesh>
  </group>;
}
