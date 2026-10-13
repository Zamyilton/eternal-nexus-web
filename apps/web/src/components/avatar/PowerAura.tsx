"use client";

// The Nexus's visible mana pressure. Client-only cosmetics: the server remains
// authoritative for any future concealment fee or mechanical effects.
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
  const element = affinity ?? BRANCHES[branch ?? ""] ?? "";
  return HUES[element] ?? "#B59AFF";
}

export function PowerAura({ color, level, strength, output = 1 }: { color: string; level: number; strength?: number; output?: number }) {
  const force = Math.max(1, strength ?? Math.max(1, level) * 25);
  const intensity = Math.min(1, Math.max(0.18, Math.log2(force + 1) / 11)) * Math.max(0, Math.min(1, output));
  const count = Math.max(6, Math.round(22 * quality().burst));
  const shell = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    return geo;
  }, [count]);
  const motes = useMemo(() => new THREE.PointsMaterial({
    color, size: 0.055, transparent: true, opacity: 0.45,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  }), [color]);
  const shellMat = useMemo(() => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.07, side: THREE.DoubleSide,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  }), [color]);
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.35, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false,
  }), [color]);
  useEffect(() => () => {
    geometry.dispose(); motes.dispose(); shellMat.dispose(); ringMat.dispose();
  }, [geometry, motes, shellMat, ringMat]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const positions = geometry.getAttribute("position") as THREE.BufferAttribute;
    const a = positions.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const phase = (i / count + t * (0.12 + intensity * 0.09)) % 1;
      const angle = i * 2.399963 + t * 0.52;
      const radius = (0.29 + Math.sin(phase * Math.PI) * 0.28) * (0.7 + intensity * 0.4);
      a[i * 3] = Math.cos(angle) * radius;
      a[i * 3 + 1] = 0.12 + phase * (1.25 + intensity * 0.85);
      a[i * 3 + 2] = Math.sin(angle) * radius;
    }
    positions.needsUpdate = true;
    const pulse = 0.82 + Math.sin(t * 2.6) * 0.18;
    shellMat.opacity = (0.018 + 0.095 * intensity) * pulse;
    motes.opacity = (0.16 + 0.62 * intensity) * pulse;
    ringMat.opacity = (0.1 + 0.27 * intensity) * pulse;
    if (shell.current) shell.current.scale.setScalar(0.8 + intensity * 0.32);
    if (ring.current) ring.current.rotation.z = t * (0.25 + intensity * 0.35);
  });
  return (
    <group>
      <mesh ref={shell} position={[0, 0.91, 0]} material={shellMat}>
        <cylinderGeometry args={[0.38, 0.55, 1.7, 20, 1, true]} />
      </mesh>
      <points geometry={geometry} material={motes} frustumCulled={false} />
      <mesh ref={ring} position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]} material={ringMat}>
        <ringGeometry args={[0.43, 0.49, 32, 1, 0, Math.PI * 1.85]} />
      </mesh>
    </group>
  );
}
