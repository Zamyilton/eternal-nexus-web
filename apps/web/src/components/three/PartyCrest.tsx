"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import type { SocialClient } from "@/lib/social";
import { useSocial } from "../play/Social";

// The glowing gold crest above each party member's head. Drawn only by
// members of the same party (the party list is private to them), and seen
// through walls so the party can find each other.

const GOLD = new THREE.Color("#E8C46A");

export function PartyCrest({ y }: { y: number }) {
  const g = useRef<THREE.Group>(null);
  const material = useMemo(
    () => new THREE.MeshBasicMaterial({ color: GOLD, toneMapped: false, depthTest: false, transparent: true, opacity: 0.95 }),
    [],
  );
  const glow = useMemo(
    () => new THREE.MeshBasicMaterial({ color: GOLD, toneMapped: false, depthTest: false, transparent: true, opacity: 0.25 }),
    [],
  );
  useFrame(({ clock }) => {
    const c = g.current;
    if (!c) return;
    const t = clock.elapsedTime;
    c.position.y = y + Math.sin(t * 2.2) * 0.06;
    c.rotation.y = t * 1.6;
  });
  return (
    <group ref={g} position={[0, y, 0]} renderOrder={20}>
      {/* A diamond with a point aimed down at the Legend, and a soft halo. */}
      <mesh material={material} renderOrder={20} scale={[0.13, 0.2, 0.13]}>
        <octahedronGeometry args={[1, 0]} />
      </mesh>
      <mesh material={glow} renderOrder={19} scale={0.24}>
        <sphereGeometry args={[1, 12, 8]} />
      </mesh>
    </group>
  );
}

/** Names of this Legend's party members (empty when not in a party). */
export function usePartyNames(social: SocialClient | null | undefined): ReadonlySet<string> {
  const version = useSocial(social ?? null);
  return useMemo(() => new Set((social?.state.party?.members ?? []).map((m) => m.name)), [social, version]);
}
