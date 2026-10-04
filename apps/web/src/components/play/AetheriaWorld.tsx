"use client";

import { Canvas, useFrame } from "@react-three/fiber";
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
import { AetheriaTown } from "../town/AetheriaTown";
import type { Controls } from "./controls";
import { FollowCamera } from "./FollowCamera";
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

/**
 * Lets the server place the Legend: on arrival, after a refused step, and
 * after travelling to a Denizen (then the camera swings round behind them).
 */
function ServerPlacement({ hub, teleport, controls }: { hub: HubConnection; teleport: RefObject<Teleport | null>; controls: Controls }) {
  useEffect(() => {
    hub.onTeleport = (spot, reason) => {
      if (reason === "travel" && spot.rotY !== undefined) {
        // Behind the Legend, over the shoulder, so the Denizen they face isn't hidden.
        controls.camera.yaw = spot.rotY + Math.PI + 0.55;
        controls.camera.pitch = 0.4;
        controls.camera.distance = 8;
      }
      teleport.current?.(spot);
    };
    if (hub.welcome) teleport.current?.(hub.welcome);
    return () => {
      hub.onTeleport = null;
    };
  }, [hub, teleport, controls]);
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
  controls,
  muted,
  onNearNpc,
}: {
  recipe: AppearanceRecipe;
  classId: ClassId;
  hub: HubConnection | null;
  controls: Controls;
  /** Lower-case names of Legends this player muted (no bubbles from them). */
  muted: ReadonlySet<string>;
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
      <AetheriaTown layout={layout} />
      <WalkingLegend
        recipe={recipe}
        classId={classId}
        bodyRef={body}
        walkable={walkable}
        spawn={spawn}
        groundRadius={(WALK_RADIUS + 1) * HEX_W}
        controls={controls}
        onMove={hub ? (m) => hub.sendMove(m) : undefined}
        teleportRef={teleport}
        bubble={hub ? () => (hub.sessionId ? hub.bubbles.get(hub.sessionId) : undefined) : undefined}
      />
      <Denizens layout={layout} />
      {hub && <OtherLegends hub={hub} muted={muted} />}
      {hub && <ServerPlacement hub={hub} teleport={teleport} controls={controls} />}
      <NpcProximity layout={layout} body={body} onNearNpc={onNearNpc} />

      <FollowCamera body={body} layout={layout} controls={controls} />
    </Canvas>
  );
}
