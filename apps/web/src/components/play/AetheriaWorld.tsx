"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import {
  aetheriaTown,
  clearDistance,
  HEX_W,
  INTERACT_RADIUS,
  isWalkable,
  WALK_RADIUS,
  type AppearanceRecipe,
  type ClassId,
  type GearLookRecipe,
  type PanelState,
  type NpcId,
  type TownLayout,
} from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";
import { ContextLossWatcher } from "../three/ContextLossWatcher";
import { AetheriaTown } from "../town/AetheriaTown";
import type { Controls } from "./controls";
import { FollowCamera, type Clearance } from "./FollowCamera";
import { FxLayer, type FxApi } from "../fx/FxLayer";
import { MagicCircle } from "../fx/MagicCircle";
import { useQuality } from "../fx/quality";
import { SwingArcs, type SwingFx } from "../terra/CombatActors";
import { Denizens } from "./Denizens";
import { OtherLegends } from "./HubPeople";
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

/** The gate's circles: a great one on the ground before it, and a smaller one standing in the doorway. */
const PORTAL_CIRCLE = { color: "#A98BFF", accent: "#E8C46A", points: 7, step: 3, runes: 28, spin: 0.8 };
const PORTAL_DOOR_CIRCLE = { color: "#C9B6FF", accent: "#FFFFFF", points: 6, step: 2, runes: 20, spin: -1.4 };

/** The Portal Gate's shimmering veil, a magic circle standing in the doorway, and a great one on the ground before it. */
function PortalVeil({ layout, fxApi }: { layout: TownLayout; fxApi: RefObject<FxApi | null> }) {
  const { portal } = layout;
  const veil = useRef<THREE.MeshBasicMaterial>(null);
  const pulse = useRef(1);
  const lastMote = useRef(0);
  const texture = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 128;
    const g = c.getContext("2d")!;
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, "rgba(169,139,255,0.15)");
    grad.addColorStop(0.5, "rgba(169,139,255,0.9)");
    grad.addColorStop(1, "rgba(232,196,106,0.5)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 128);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(255,255,255,${0.2 + Math.random() * 0.5})`;
      g.fillRect(Math.random() * 64, Math.random() * 128, 2, 6 + Math.random() * 10);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }, []);
  // The gate is 2 pack units wide; its doorway is the middle 0.9, about 0.8 high.
  const S = 4.5;
  const front = useMemo(() => ({ x: Math.sin(portal.rotY), z: Math.cos(portal.rotY) }), [portal.rotY]);
  useFrame(({ clock }, dt) => {
    texture.offset.y -= dt * 0.25;
    if (veil.current) veil.current.opacity = 0.55 + Math.sin(clock.elapsedTime * 2.2) * 0.12;
    pulse.current = 0.8 + Math.sin(clock.elapsedTime * 1.6) * 0.15;
    // Motes of light drifting up from the ground circle.
    const api = fxApi.current;
    if (api && clock.elapsedTime - lastMote.current > 0.12) {
      lastMote.current = clock.elapsedTime;
      const a = Math.random() * Math.PI * 2;
      const r = 0.6 + Math.random() * 1.5;
      const cx = portal.x + front.x * 0.95 * S;
      const cz = portal.z + front.z * 0.95 * S;
      api.mote(
        cx + Math.cos(a) * r,
        0.1,
        cz + Math.sin(a) * r,
        Math.random() < 0.7 ? "#A98BFF" : "#E8C46A",
        0.12,
        1.6,
        0,
        0.9 + Math.random() * 0.6,
        0,
      );
    }
  });
  return (
    <group position={[portal.x, 0, portal.z]} rotation={[0, portal.rotY, 0]}>
      <mesh position={[0, 0.42 * S, 0.12 * S]}>
        <planeGeometry args={[0.86 * S, 0.8 * S]} />
        <meshBasicMaterial
          ref={veil}
          map={texture}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <MagicCircle style={PORTAL_DOOR_CIRCLE} size={0.78 * S} position={[0, 0.42 * S, 0.13 * S]} upright opacity={pulse} />
      <MagicCircle style={PORTAL_CIRCLE} size={4.4} position={[0, 0.05, 0.95 * S]} opacity={pulse} />
    </group>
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

/** Tells the page which Denizen (if any) the Legend is standing next to, and whether they're at the Portal Gate. */
function NpcProximity({
  layout,
  body,
  onNearNpc,
  onNearPortal,
}: {
  layout: TownLayout;
  body: RefObject<THREE.Group | null>;
  onNearNpc: (id: NpcId | null) => void;
  onNearPortal: (near: boolean) => void;
}) {
  const current = useRef<NpcId | null>(null);
  const atPortal = useRef(false);
  useFrame(() => {
    const b = body.current;
    if (!b) return;
    const { stand } = layout.portal;
    const nearPortal = Math.hypot(stand.x - b.position.x, stand.z - b.position.z) < 3.2;
    if (nearPortal !== atPortal.current) {
      atPortal.current = nearPortal;
      onNearPortal(nearPortal);
    }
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
  onNearPortal,
  onSelectLegend,
  gear,
  statsPanel = 0,
  levelUpAt = 0,
}: {
  recipe: AppearanceRecipe;
  classId: ClassId;
  /** This Legend's equipped gear look. */
  gear?: GearLookRecipe;
  /** Their stats panel: open (1), open and shared (2). */
  statsPanel?: PanelState;
  /** performance.now() of their latest level-up. */
  levelUpAt?: number;
  hub: HubConnection | null;
  controls: Controls;
  /** Lower-case names of Legends this player muted (no bubbles from them). */
  muted: ReadonlySet<string>;
  onNearNpc: (id: NpcId | null) => void;
  onNearPortal: (near: boolean) => void;
  /** Clicking another Legend opens their card. */
  onSelectLegend?: (name: string) => void;
}) {
  const body = useRef<THREE.Group>(null);
  const teleport = useRef<Teleport | null>(null);
  const fxApi = useRef<FxApi | null>(null);
  const swing = useRef<SwingFx | null>(null);
  const q = useQuality();
  const layout = aetheriaTown();
  const walkable = useMemo(() => (x: number, z: number) => isWalkable(layout, x, z), [layout]);
  const clear = useMemo<Clearance>(() => (from, dir, max) => clearDistance(layout, from, dir, max), [layout]);
  const { spawn } = layout;

  return (
    <Canvas
      dpr={[1, q.maxDpr]}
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
        gear={gear}
        statsPanel={statsPanel}
        levelUpAt={levelUpAt}
        bodyRef={body}
        walkable={walkable}
        spawn={spawn}
        groundRadius={(WALK_RADIUS + 1) * HEX_W}
        controls={controls}
        onMove={hub ? (m) => hub.sendMove(m) : undefined}
        teleportRef={teleport}
        bubble={hub ? () => (hub.sessionId ? hub.bubbles.get(hub.sessionId) : undefined) : undefined}
      />
      <Denizens layout={layout} player={body} fxApi={fxApi} swing={swing} hub={hub} />
      {hub && <OtherLegends hub={hub} muted={muted} onSelect={onSelectLegend} />}
      {hub && <ServerPlacement hub={hub} teleport={teleport} controls={controls} />}
      <NpcProximity layout={layout} body={body} onNearNpc={onNearNpc} onNearPortal={onNearPortal} />
      <PortalVeil layout={layout} fxApi={fxApi} />
      <FxLayer api={fxApi} />
      <SwingArcs api={swing} />

      <FollowCamera body={body} clear={clear} controls={controls} />
    </Canvas>
  );
}
