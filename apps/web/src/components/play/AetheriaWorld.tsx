"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import {
  aetheriaTown,
  HEX_W,
  INTERACT_RADIUS,
  isWalkable,
  WALK_RADIUS,
  type AppearanceRecipe,
  type ClassId,
  type NpcId,
  type TownLayout,
} from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";
import { ContextLossWatcher } from "../three/ContextLossWatcher";
import { Orbit } from "../three/Orbit";
import { AetheriaTown } from "../town/AetheriaTown";
import { Denizens, OtherLegends } from "./HubPeople";
import { WalkingLegend, type Teleport } from "./WalkingLegend";

// Aetheria's capital: the KayKit Medieval Hexagon town (packages/shared
// townLayout.ts) with the Legend, the Denizens and every other Legend online.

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

/**
 * Lets the server place the Legend: on arrival, after a refused step, and
 * after travelling to a Denizen (then the camera swings round behind them).
 */
function ServerPlacement({
  hub,
  body,
  teleport,
}: {
  hub: HubConnection;
  body: RefObject<THREE.Group | null>;
  teleport: RefObject<Teleport | null>;
}) {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    hub.onTeleport = (spot, reason) => {
      const b = body.current;
      if (reason === "travel" && b && spot.rotY !== undefined) {
        // Orbit follows the Legend by moving the camera with them, so place the camera
        // relative to where the Legend is now; it arrives behind them after the jump.
        // Over the shoulder (a little to the side) so the Denizen isn't hidden behind the Legend.
        const a = spot.rotY + 0.55;
        camera.position.set(b.position.x - Math.sin(a) * 8, 5.5, b.position.z - Math.cos(a) * 8);
      }
      teleport.current?.(spot);
    };
    if (hub.welcome) teleport.current?.(hub.welcome);
    return () => {
      hub.onTeleport = null;
    };
  }, [hub, body, teleport, camera]);
  return null;
}

/** Tells the page which Denizen (if any) the Legend is standing next to. */
function NpcProximity({
  layout,
  body,
  onNearNpc,
}: {
  layout: TownLayout;
  body: RefObject<THREE.Group | null>;
  onNearNpc: (id: NpcId | null) => void;
}) {
  const current = useRef<NpcId | null>(null);
  useFrame(() => {
    const b = body.current;
    if (!b) return;
    let near: NpcId | null = null;
    let best = INTERACT_RADIUS - 0.5; // a little inside the server's limit
    for (const n of layout.npcs) {
      const d = Math.hypot(n.x - b.position.x, n.z - b.position.z);
      if (d < best) {
        best = d;
        near = n.id;
      }
    }
    if (near !== current.current) {
      current.current = near;
      onNearNpc(near);
    }
  });
  return null;
}

export default function AetheriaWorld({
  recipe,
  classId,
  hub,
  onNearNpc,
}: {
  recipe: AppearanceRecipe;
  classId: ClassId;
  hub: HubConnection | null;
  onNearNpc: (id: NpcId | null) => void;
}) {
  const body = useRef<THREE.Group>(null);
  const teleport = useRef<Teleport | null>(null);
  const layout = aetheriaTown();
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
        onMove={hub ? (m) => hub.sendMove(m) : undefined}
        teleportRef={teleport}
      />
      <Denizens layout={layout} />
      {hub && <OtherLegends hub={hub} />}
      {hub && <ServerPlacement hub={hub} body={body} teleport={teleport} />}
      <NpcProximity layout={layout} body={body} onNearNpc={onNearNpc} />

      <Orbit target={[0, 1.1, 0]} minDistance={3} maxDistance={22} minPolar={0.35} maxPolar={1.36} follow={body} />
    </Canvas>
  );
}
