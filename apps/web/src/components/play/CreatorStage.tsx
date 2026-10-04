"use client";

import { Canvas } from "@react-three/fiber";
import type { AppearanceRecipe, ClassId } from "@eternal-nexus/shared";
import { LegendAvatar } from "../avatar/LegendAvatar";
import { Orbit } from "../three/Orbit";
import { ContextLossWatcher } from "../three/ContextLossWatcher";
import { toon } from "../three/toon";

const CLASS_GLOW: Record<ClassId, string> = {
  swordsman: "#E8C46A",
  mage: "#A98BFF",
  merchant: "#FF8A3D",
};

export default function CreatorStage({ recipe, classId }: { recipe: AppearanceRecipe; classId: ClassId }) {
  const glow = CLASS_GLOW[classId];
  return (
    <Canvas dpr={[1, 1.75]} camera={{ position: [0, 1.05, 5.1], fov: 34 }} gl={{ antialias: true, powerPreference: "high-performance" }}>
      <color attach="background" args={["#0E0B1A"]} />
      <fog attach="fog" args={["#0E0B1A", 6, 14]} />
      <hemisphereLight args={["#EDE6D6", "#2A2240", 1.1]} />
      <directionalLight position={[2.5, 4, 3]} intensity={1.6} />
      <directionalLight position={[-3, 2, -2]} intensity={0.6} color={glow} />

      <ContextLossWatcher />
      <LegendAvatar recipe={recipe} classId={classId} animation="idle" />

      {/* Rune pedestal */}
      <mesh position={[0, -0.06, 0]} material={toon("#2A2240")}>
        <cylinderGeometry args={[0.95, 1.05, 0.12, 40]} />
      </mesh>
      <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.78, 0.84, 48]} />
        <meshBasicMaterial color={glow} transparent opacity={0.85} />
      </mesh>
      <mesh position={[0, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.6, 0.62, 6]} />
        <meshBasicMaterial color={glow} transparent opacity={0.5} />
      </mesh>

      <Orbit target={[0, 0.8, 0]} minDistance={2.4} maxDistance={6} minPolar={0.6} maxPolar={1.62} />
    </Canvas>
  );
}
