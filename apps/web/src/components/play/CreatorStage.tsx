"use client";

import { Canvas } from "@react-three/fiber";
import type { AppearanceRecipe, ClassId, GearLookRecipe } from "@eternal-nexus/shared";
import { LegendAvatar } from "../avatar/LegendAvatar";
import { Orbit } from "../three/Orbit";
import { ContextLossWatcher } from "../three/ContextLossWatcher";
import { GlowPass } from "../fx/GlowPass";
import { toon } from "../three/toon";
import { MagicCircle } from "../fx/MagicCircle";

const CLASS_GLOW: Record<ClassId, string> = {
  swordsman: "#E8C46A",
  mage: "#A98BFF",
  merchant: "#FF8A3D",
};

/** The Legend on a rune pedestal. `gear`: a look to show over theirs (a path's off-hand piece and aura, in the path chooser). */
export default function CreatorStage({ recipe, classId, gear, glow: glowOver }: { recipe: AppearanceRecipe; classId: ClassId; gear?: GearLookRecipe; glow?: string }) {
  const glow = glowOver ?? CLASS_GLOW[classId];
  return (
    <Canvas dpr={[1, 1.75]} camera={{ position: [0, 1.05, 5.1], fov: 34 }} gl={{ antialias: true, powerPreference: "high-performance" }}>
      <color attach="background" args={["#0E0B1A"]} />
      <fog attach="fog" args={["#0E0B1A", 6, 14]} />
      <hemisphereLight args={["#EDE6D6", "#2A2240", 1.1]} />
      <directionalLight position={[2.5, 4, 3]} intensity={1.6} />
      <directionalLight position={[-3, 2, -2]} intensity={0.6} color={glow} />

      <ContextLossWatcher />
      <GlowPass />
      <LegendAvatar recipe={recipe} classId={classId} animation="idle" gear={gear} />

      {/* Rune pedestal */}
      <mesh position={[0, -0.06, 0]} material={toon("#2A2240")}>
        <cylinderGeometry args={[0.95, 1.05, 0.12, 40]} />
      </mesh>
      <MagicCircle
        style={{ color: glow, accent: "#EDE6D6", points: 6, step: 2, runes: 18, spin: 0.6 }}
        size={1.75}
        position={[0, 0.004, 0]}
        opacity={0.9}
      />

      <Orbit target={[0, 0.8, 0]} minDistance={2.4} maxDistance={6} minPolar={0.6} maxPolar={1.62} />
    </Canvas>
  );
}
