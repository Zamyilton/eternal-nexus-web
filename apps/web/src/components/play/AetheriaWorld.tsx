"use client";

import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { AppearanceRecipe, ClassId } from "@eternal-nexus/shared";
import { ContextLossWatcher } from "../three/ContextLossWatcher";
import { Orbit } from "../three/Orbit";
import { AetheriaTown } from "../town/AetheriaTown";
import { buildTown, HEX_W, isWalkable, WALK_RADIUS } from "../town/townLayout";
import { WalkingLegend } from "./WalkingLegend";

// Aetheria's capital: the KayKit Medieval Hexagon town (see townLayout.ts)
// with the Legend standing in the central plaza.

function SkyDome() {
  const geo = useMemo(() => {
    const radius = 320;
    const g = new THREE.SphereGeometry(radius, 24, 16);
    const top = new THREE.Color("#5A8FD8");
    const mid = new THREE.Color("#9CC4EC");
    const horizon = new THREE.Color("#F6D9B0");
    const colors: number[] = [];
    const pos = g.attributes.position as THREE.BufferAttribute;
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const h = pos.getY(i) / radius;
      if (h > 0.2) c.copy(mid).lerp(top, Math.min(1, (h - 0.2) / 0.6));
      else c.copy(horizon).lerp(mid, Math.max(0, (h + 0.05) / 0.25));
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

/** Places the camera for the first view, further back on portrait screens. */
function CameraStart({ x, z }: { x: number; z: number }) {
  const camera = useThree((s) => s.camera);
  const aspect = useThree((s) => s.size.width / s.size.height);
  useEffect(() => {
    // From the east-south-east, down the open avenues, so no building blocks the first view.
    const back = aspect < 1 ? 15 : 11;
    camera.position.set(x + back * 0.9, aspect < 1 ? 8 : 6, z + back * 0.42);
    camera.lookAt(x, 1.1, z);
  }, [camera, aspect, x, z]);
  return null;
}

export default function AetheriaWorld({ recipe, classId }: { recipe: AppearanceRecipe; classId: ClassId }) {
  const body = useRef<THREE.Group>(null);
  const layout = useMemo(() => buildTown(), []);
  const walkable = useMemo(() => (x: number, z: number) => isWalkable(layout, x, z), [layout]);
  const { spawn } = layout;

  return (
    <Canvas
      dpr={[1, 1.75]}
      camera={{ position: [spawn.x, 5.5, spawn.z + 11], fov: 45, far: 900 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
    >
      <SkyDome />
      <fog attach="fog" args={["#CFE0EE", 45, 150]} />
      <hemisphereLight args={["#FFFFFF", "#6E7F58", 1.55]} />
      <directionalLight position={[-30, 50, 25]} intensity={1.9} color="#FFF6EA" />

      <ContextLossWatcher />
      <CameraStart x={spawn.x} z={spawn.z} />
      <AetheriaTown layout={layout} />
      <WalkingLegend
        recipe={recipe}
        classId={classId}
        bodyRef={body}
        walkable={walkable}
        spawn={spawn}
        groundRadius={(WALK_RADIUS + 1) * HEX_W}
      />

      <Orbit target={[0, 1.1, 0]} minDistance={3} maxDistance={22} minPolar={0.35} maxPolar={1.36} follow={body} />
    </Canvas>
  );
}
