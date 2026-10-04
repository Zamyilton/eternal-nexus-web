"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { AppearanceRecipe, ClassId } from "@eternal-nexus/shared";
import { Orbit } from "../three/Orbit";
import { ContextLossWatcher } from "../three/ContextLossWatcher";
import { toon } from "../three/toon";
import { useSceneTime } from "../three/useSceneTime";
import { WalkingLegend } from "./WalkingLegend";

// Placeholder Aetheria: a plaza in the capital with the Legend standing in it.
// The walkable hub with the canon districts and institutions is Phase 2.

function SkyDome() {
  const geo = useMemo(() => {
    const g = new THREE.SphereGeometry(60, 24, 16);
    const top = new THREE.Color("#2A1E4A");
    const mid = new THREE.Color("#7A5BB8");
    const horizon = new THREE.Color("#FFB067");
    const colors: number[] = [];
    const pos = g.attributes.position as THREE.BufferAttribute;
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const h = pos.getY(i) / 60;
      if (h > 0.25) c.copy(mid).lerp(top, Math.min(1, (h - 0.25) / 0.6));
      else c.copy(horizon).lerp(mid, Math.max(0, (h + 0.05) / 0.3));
      colors.push(c.r, c.g, c.b);
    }
    g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    return g;
  }, []);
  return (
    <mesh geometry={geo}>
      <meshBasicMaterial vertexColors side={THREE.BackSide} fog={false} />
    </mesh>
  );
}

function Tree({ position, scale = 1 }: { position: [number, number, number]; scale?: number }) {
  return (
    <group position={position} scale={scale}>
      <mesh material={toon("#5B3A26")} position={[0, 0.45, 0]}>
        <cylinderGeometry args={[0.12, 0.16, 0.9, 7]} />
      </mesh>
      <mesh material={toon("#3E7D5A")} position={[0, 1.25, 0]}>
        <icosahedronGeometry args={[0.7, 0]} />
      </mesh>
      <mesh material={toon("#4F9A6B")} position={[0.15, 1.75, 0.05]}>
        <icosahedronGeometry args={[0.45, 0]} />
      </mesh>
    </group>
  );
}

function Building({
  position,
  rotationY = 0,
  w = 3,
  h = 3,
  d = 2.5,
  wall = "#D8C9A8",
  roof = "#7A4A6A",
}: {
  position: [number, number, number];
  rotationY?: number;
  w?: number;
  h?: number;
  d?: number;
  wall?: string;
  roof?: string;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh material={toon(wall)} position={[0, h / 2, 0]}>
        <boxGeometry args={[w, h, d]} />
      </mesh>
      <mesh material={toon(roof)} position={[0, h + 0.7, 0]} rotation={[0, Math.PI / 4, 0]} scale={[w * 0.78, 1, d * 0.78]}>
        <coneGeometry args={[1, 1.4, 4]} />
      </mesh>
      <mesh material={toon("#4A3426")} position={[0, 0.6, d / 2 + 0.01]}>
        <boxGeometry args={[0.7, 1.2, 0.05]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} material={toon("#FFE7A3", "#FFB067", 0.8)} position={[s * w * 0.28, h * 0.62, d / 2 + 0.01]}>
          <boxGeometry args={[0.45, 0.5, 0.04]} />
        </mesh>
      ))}
    </group>
  );
}

function Lantern({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh material={toon("#2A2240")} position={[0, 0.9, 0]}>
        <cylinderGeometry args={[0.04, 0.05, 1.8, 6]} />
      </mesh>
      <mesh material={toon("#FFE7A3", "#FF8A3D", 1.2)} position={[0, 1.88, 0]}>
        <octahedronGeometry args={[0.14, 0]} />
      </mesh>
    </group>
  );
}

function Fountain() {
  const water = useRef<THREE.Mesh>(null);
  const time = useSceneTime();
  useFrame(() => {
    if (water.current) water.current.position.y = 0.42 + Math.sin(time.current * 2) * 0.015;
  });
  return (
    <group position={[0, 0, -4.6]}>
      <mesh material={toon("#B8AE9A")} position={[0, 0.2, 0]}>
        <cylinderGeometry args={[1.3, 1.4, 0.4, 24]} />
      </mesh>
      <mesh ref={water} material={toon("#6FA8FF", "#3A6BC0", 0.25)} position={[0, 0.42, 0]}>
        <cylinderGeometry args={[1.15, 1.15, 0.05, 24]} />
      </mesh>
      <mesh material={toon("#B8AE9A")} position={[0, 0.9, 0]}>
        <cylinderGeometry args={[0.18, 0.28, 1.0, 10]} />
      </mesh>
      <mesh material={toon("#B8AE9A")} position={[0, 1.45, 0]}>
        <cylinderGeometry args={[0.55, 0.3, 0.16, 16]} />
      </mesh>
    </group>
  );
}

function Plaza() {
  const scatter = useMemo(() => {
    const trees: Array<{ p: [number, number, number]; s: number }> = [];
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < 26; i++) {
      const a = rand() * Math.PI * 2;
      const r = 11 + rand() * 14;
      trees.push({ p: [Math.cos(a) * r, 0, Math.sin(a) * r], s: 0.8 + rand() * 0.9 });
    }
    return trees;
  }, []);

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={toon("#5E9A5A")}>
        <circleGeometry args={[55, 48]} />
      </mesh>
      <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} material={toon("#CDBF9F")}>
        <circleGeometry args={[7, 40]} />
      </mesh>
      <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[6.7, 7, 48]} />
        <meshBasicMaterial color="#A6957A" />
      </mesh>
      {/* Road leading out of the plaza */}
      <mesh position={[0, 0.012, 12]} rotation={[-Math.PI / 2, 0, 0]} material={toon("#CDBF9F")}>
        <planeGeometry args={[3, 12]} />
      </mesh>

      <Fountain />
      {[-1, 1].map((s) => (
        <Lantern key={s} position={[s * 2.4, 0, 1.6]} />
      ))}
      <Lantern position={[-5, 0, -2]} />
      <Lantern position={[5, 0, -2]} />

      <Building position={[-9, 0, -6]} rotationY={0.6} />
      <Building position={[9, 0, -6.5]} rotationY={-0.6} w={3.4} h={3.6} roof="#3E5C8A" />
      <Building position={[0, 0, -11]} w={5} h={4.5} d={3} roof="#8A3A3E" wall="#E2D6BC" />
      <Building position={[-10, 0, 4]} rotationY={1.4} w={2.6} h={2.6} roof="#4A6A3A" />
      <Building position={[10, 0, 4.5]} rotationY={-1.4} w={2.8} h={3} roof="#7A5A2A" />

      {scatter.map((t, i) => (
        <Tree key={i} position={t.p} scale={t.s} />
      ))}
    </group>
  );
}

/** Pull the camera back on portrait screens so the Legend isn't hidden behind the HUD. */
function CameraFit() {
  const camera = useThree((s) => s.camera);
  const aspect = useThree((s) => s.size.width / s.size.height);
  useEffect(() => {
    if (aspect < 1) camera.position.set(0, 3.2, 10.5);
  }, [camera, aspect]);
  return null;
}

export default function AetheriaWorld({ recipe, classId }: { recipe: AppearanceRecipe; classId: ClassId }) {
  const body = useRef<THREE.Group>(null);
  return (
    <Canvas dpr={[1, 1.75]} camera={{ position: [0, 2.4, 7.2], fov: 40 }} gl={{ antialias: true, powerPreference: "high-performance" }}>
      <SkyDome />
      <fog attach="fog" args={["#B98A9A", 16, 50]} />
      <hemisphereLight args={["#FFE9C8", "#4A5A3A", 1.0]} />
      <directionalLight position={[-6, 8, 4]} intensity={1.8} color="#FFE2B8" />
      <directionalLight position={[5, 3, -6]} intensity={0.5} color="#A98BFF" />

      <ContextLossWatcher />
      <CameraFit />
      <Plaza />
      <WalkingLegend recipe={recipe} classId={classId} bodyRef={body} />

      <Orbit target={[0, 1.1, 0]} minDistance={2.5} maxDistance={12} minPolar={0.5} maxPolar={1.42} follow={body} />
    </Canvas>
  );
}
