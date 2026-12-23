"use client";

import { setVoiceListener } from "@/lib/voice";
import { WorldBoards } from "./WorldBoards";
import type { BoardSpot } from "@eternal-nexus/shared";
import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import {
  aetheriaTown,
  townFor,
  clearDistance,
  HEX_W,
  INTERACT_RADIUS,
  SEAT_REACH,
  isWalkable,
  type Seat,
  WALK_RADIUS,
  type AppearanceRecipe,
  type ClassId,
  type GearLookRecipe,
  type PanelState,
  type NpcId,
  type CivilianId,
  type TownLayout,
  type TravelPlace,
} from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";
import { ContextLossWatcher } from "../three/ContextLossWatcher";
import { GlowPass } from "../fx/GlowPass";
import { AetheriaTown } from "../town/AetheriaTown";
import type { Controls } from "./controls";
import { FollowCamera, type Clearance } from "./FollowCamera";
import { SkySystem } from "../sky/SkySystem";
import { FxLayer, type FxApi } from "../fx/FxLayer";
import { MagicCircle } from "../fx/MagicCircle";
import { useQuality } from "../fx/quality";
import { SwingArcs, type SwingFx } from "../terra/CombatActors";
import { Denizens } from "./Denizens";
import { CapitalLife } from "./CapitalLife";
import { CapitalInvasionScene } from "./CapitalInvasion3D";
import { OtherLegends, DuelBubbles } from "./HubPeople";
import { LightOrbs, type OrbSource } from "../fx/LightOrbs";
import { WalkingLegend, type Teleport } from "./WalkingLegend";
import type { OneShotName } from "../avatar/legendParts";
import { DragonSky } from "../wilds/DragonSky";
import { HouseInterior, HousePlots, HouseProximity, type HouseSpotNear } from "../housing/Houses3D";

// Aetheria's capital: the KayKit Medieval Hexagon town (packages/shared
// townLayout.ts) with the Legend, the Denizens and every other Legend online.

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

/** The Forest Gate: a red-gold shimmer in its doorway and a warning circle before it (beyond is a PvP Zone). */
function ForestGateVeil({ layout }: { layout: TownLayout }) {
  const gate = layout.forestGate;
  const veil = useRef<THREE.MeshBasicMaterial>(null);
  const pulse = useRef(0.7);
  const S = 4.5;
  useFrame(({ clock }) => {
    if (veil.current) veil.current.opacity = 0.32 + Math.sin(clock.elapsedTime * 1.7) * 0.08;
    pulse.current = 0.7 + Math.sin(clock.elapsedTime * 1.6) * 0.15;
  });
  return (
    <group position={[gate.x, 0, gate.z]} rotation={[0, gate.rotY, 0]}>
      <mesh position={[0, 0.42 * S, 0.02 * S]}>
        <planeGeometry args={[0.86 * S, 0.8 * S]} />
        <meshBasicMaterial ref={veil} color="#FF8A3D" transparent opacity={0.3} depthWrite={false} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} />
      </mesh>
      <MagicCircle style={FOREST_CIRCLE} size={3.4} position={[0, 0.05, 0.95 * S]} opacity={pulse} />
    </group>
  );
}
const FOREST_CIRCLE = { color: "#E5484D", accent: "#FF8A3D", points: 5, step: 2, runes: 20, spin: -0.7 };

/**
 * Lets the server place the Legend: on arrival, after a refused step, and
 * after travelling to a Denizen (then the camera swings round behind them).
 */
function ServerPlacement({ hub, teleport, controls }: { hub: HubConnection; teleport: RefObject<Teleport | null>; controls: Controls }) {
  useEffect(() => {
    hub.houses.onDecorPose = (pose) => { controls.furniturePose = pose ?? null; };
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
      hub.houses.onDecorPose = null;
      controls.furniturePose = null;
    };
  }, [hub, teleport, controls]);
  return null;
}

/** Tells the page which Denizen (if any) the Legend is standing next to, whether they're at the Portal Gate, and at which place (the Forest Gate, the Enforcers' Bureau). */
function NpcProximity({
  layout,
  body,
  onNearNpc,
  onNearPortal,
  onNearPlace,
}: {
  layout: TownLayout;
  body: RefObject<THREE.Group | null>;
  onNearNpc: (id: NpcId | null) => void;
  onNearPortal: (near: boolean) => void;
  onNearPlace?: (place: TravelPlace | null) => void;
}) {
  const current = useRef<NpcId | null>(null);
  const atPortal = useRef(false);
  const atPlace = useRef<TravelPlace | null>(null);
  useFrame(() => {
    const b = body.current;
    if (!b) return;
    // Voices of Legends nearby are heard from here (voice.ts).
    setVoiceListener(b.position.x, b.position.z);
    const { stand } = layout.portal;
    const nearPortal = Math.hypot(stand.x - b.position.x, stand.z - b.position.z) < 3.2;
    if (nearPortal !== atPortal.current) {
      atPortal.current = nearPortal;
      onNearPortal(nearPortal);
    }
    // A little inside the server's reach, so a press that shows the prompt always works.
    const within = (p: { x: number; z: number }, r: number) => Math.hypot(p.x - b.position.x, p.z - b.position.z) < r;
    const place: TravelPlace | null = within(layout.forestGate.stand, INTERACT_RADIUS + 1)
      ? "forest-gate"
      : within(layout.bureau.stand, INTERACT_RADIUS + 0.5)
        ? "enforcers-bureau"
        : within(layout.guildHall.stand, INTERACT_RADIUS + 0.5)
          ? "guild-hall"
          : null;
    if (place !== atPlace.current) {
      atPlace.current = place;
      onNearPlace?.(place);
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

/** Tells the page about the nearest free seat the Legend could sit on (none while sitting). */
function SeatProximity({
  layout,
  body,
  hub,
  controls,
  onNearSeat,
}: {
  layout: TownLayout;
  body: RefObject<THREE.Group | null>;
  hub: HubConnection | null;
  controls: Controls;
  onNearSeat: (seat: Seat | null) => void;
}) {
  const current = useRef<Seat | null>(null);
  useFrame(() => {
    const b = body.current;
    if (!b) return;
    let near: Seat | null = null;
    if (!controls.seat) {
      // A little inside the server's reach, so a press that shows the prompt always works.
      let best = SEAT_REACH - 0.3;
      const taken = new Set<string>();
      hub?.others.forEach((o) => o.seat && taken.add(o.seat));
      for (const seat of layout.seats) {
        const d = Math.hypot(seat.x - b.position.x, seat.z - b.position.z);
        if (d < best && !taken.has(seat.id)) {
          best = d;
          near = seat;
        }
      }
    }
    if (near !== current.current) {
      current.current = near;
      onNearSeat(near);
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
  onCivilianQuest,
  onNearCivilian,
  talkingCivilian,
  onNearPortal,
  onNearPlace,
  onSelectLegend,
  onNearSeat,
  onNearHouse,
  onNearBoard,
  gear,
  statsPanel = 0,
  levelUpAt = 0,
  rankUpAt = 0,
  raidAttack,
  auraLevel = 1,
  auraStrength,
  auraAffinity,
  auraOutput = 1,
  lightOn = false,
  redRoom = false,
}: {
  /** Let into the Red Room: its name and Tyrian are shown (redRoom.ts). */
  redRoom?: boolean;
  /** The nearest free seat (or null). */
  onNearSeat: (seat: Seat | null) => void;
  /** A plot's sign, a house's front door, or inside a house. */
  onNearHouse?: (near: HouseSpotNear) => void;
  /** Standing in front of a leaderboard (WorldBoards). */
  onNearBoard?: (spot: BoardSpot | null) => void;
  recipe: AppearanceRecipe;
  classId: ClassId;
  /** This Legend's equipped gear look. */
  gear?: GearLookRecipe;
  /** Their stats panel: open (1), open and shared (2). */
  statsPanel?: PanelState;
  /** performance.now() of their latest level-up. */
  levelUpAt?: number;
  /** performance.now() when their trainer presented a new rank. */
  rankUpAt?: number;
  raidAttack?: { name: OneShotName; key: number } | null;
  auraLevel?: number;
  auraStrength?: number;
  auraAffinity?: string;
  auraOutput?: number;
  /** Their Light Orb is on. */
  lightOn?: boolean;
  hub: HubConnection | null;
  controls: Controls;
  /** Lower-case names of Legends this player muted (no bubbles from them). */
  muted: ReadonlySet<string>;
  onNearNpc: (id: NpcId | null) => void;
  onCivilianQuest?: (id: CivilianId) => void;
  onNearCivilian: (id: CivilianId | null) => void;
  talkingCivilian: CivilianId | null;
  onNearPortal: (near: boolean) => void;
  /** The Forest Gate or the Enforcers' Bureau, when standing at one. */
  onNearPlace?: (place: TravelPlace | null) => void;
  /** Clicking another Legend opens their card. */
  onSelectLegend?: (name: string) => void;
}) {
  const body = useRef<THREE.Group>(null);
  const teleport = useRef<Teleport | null>(null);
  const fxApi = useRef<FxApi | null>(null);
  const swing = useRef<SwingFx | null>(null);
  const shake = useRef(0);
  const q = useQuality();
  // The town as this Legend sees it: the Red Room's name and Tyrian only for those let in (redRoom.ts).
  const layout = useMemo(() => townFor(aetheriaTown(), redRoom), [redRoom]);
  // The town's walls, the Hearthward's houses (solid), and the inside of the house the Legend is in.
  const walkable = useMemo(
    () => (x: number, z: number) => (hub ? hub.houses.walkable(x, z, 0.35, (bx, bz) => isWalkable(layout, bx, bz)) : isWalkable(layout, x, z)),
    [layout, hub],
  );
  // Tap-to-walk reaches the Hearthward too.
  const groundRadius = useMemo(() => Math.max((WALK_RADIUS + 1) * HEX_W, ...layout.plots.map((p) => Math.hypot(p.x, p.z) + 12)), [layout]);
  const clear = useMemo<Clearance>(() => (from, dir, max) => clearDistance(layout, from, dir, max), [layout]);
  const { spawn } = layout;
  const lightRef = useRef(lightOn);
  lightRef.current = lightOn;
  const orbs = useMemo(
    () => () => {
      const out: OrbSource[] = [];
      const me = body.current?.position;
      if (lightRef.current && me) out.push({ key: "me", x: me.x, y: me.y, z: me.z });
      if (hub) for (const o of hub.others.values()) if (o.light) out.push({ key: o.sessionId, x: o.x, y: o.y, z: o.z });
      return out;
    },
    [hub],
  );

  return (
    <Canvas
      dpr={[1, q.maxDpr]}
      camera={{ position: [spawn.x, 5.5, spawn.z + 11], fov: 45, far: 900 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      shadows={q.shadowMap > 0}
    >
      {/* First: the sky sets the light, wind and wetness everything else reads this frame. */}
      <SkySystem layout={layout} focus={body} />

      <ContextLossWatcher />
      <GlowPass />
      <AetheriaTown layout={layout} />
      <WalkingLegend
        recipe={recipe}
        classId={classId}
        gear={gear}
        weaponDrawn={() => hub?.isWeaponDrawn() ?? false}
        oneShot={raidAttack}
        statsPanel={statsPanel}
        levelUpAt={levelUpAt}
        rankUpAt={rankUpAt}
        auraLevel={auraLevel}
        auraStrength={auraStrength}
        auraAffinity={auraAffinity}
        auraOutput={auraOutput}
        bodyRef={body}
        walkable={walkable}
        spawn={spawn}
        groundRadius={groundRadius}
        controls={controls}
        onMove={hub ? (m) => hub.sendMove(m) : undefined}
        onDodge={hub ? (dir, kind) => hub.dodge(dir, kind) : undefined}
        onStand={hub ? () => hub.stand() : undefined}
        onFurnitureStand={hub ? () => { void hub.houses.decorOp({ op: "stand" }); } : undefined}
        teleportRef={teleport}
        bubble={hub ? () => (hub.sessionId ? hub.bubbles.get(hub.sessionId) : undefined) : undefined}
      />
      <Denizens layout={layout} player={body} fxApi={fxApi} swing={swing} hub={hub} />
      <CapitalLife layout={layout} player={body} hub={hub} onQuest={(id) => onCivilianQuest?.(id)} onNearby={onNearCivilian} talkingTo={talkingCivilian} />
      {hub && <CapitalInvasionScene hub={hub} />}
      {hub && <OtherLegends hub={hub} muted={muted} onSelect={onSelectLegend} />}
      {hub && <DuelBubbles hub={hub} />}
      {hub && <ServerPlacement hub={hub} teleport={teleport} controls={controls} />}
      <NpcProximity layout={layout} body={body} onNearNpc={onNearNpc} onNearPortal={onNearPortal} onNearPlace={onNearPlace} />
      <SeatProximity layout={layout} body={body} hub={hub} controls={controls} onNearSeat={onNearSeat} />
      {hub && <HousePlots client={hub.houses} />}
      {hub && <HouseInterior client={hub.houses} body={body} />}
      {hub && onNearHouse && <HouseProximity client={hub.houses} body={body} onNear={onNearHouse} />}
      <WorldBoards layout={layout} social={hub?.social ?? null} body={body} onNearBoard={onNearBoard} />
      <PortalVeil layout={layout} fxApi={fxApi} />
      <ForestGateVeil layout={layout} />
      {/* The dragon's flights cross the capital's sky too (no fire: a Safe Zone). */}
      <DragonSky zone="aetheria" shake={shake} />
      <FxLayer api={fxApi} />
      <SwingArcs api={swing} />
      <LightOrbs sources={orbs} />

      <FollowCamera body={body} clear={clear} controls={controls} shake={shake} />
    </Canvas>
  );
}
