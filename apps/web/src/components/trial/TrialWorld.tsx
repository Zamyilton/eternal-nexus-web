"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import {
  NPCS,
  aetheriaTown,
  clearDistance,
  type AppearanceRecipe,
  type ClassId,
  type CombatEvent,
  type GearLookRecipe,
  type NpcId,
  type PanelState,
  type TownLayout,
  type TrialRing,
} from "@eternal-nexus/shared";
import type { TerraConnection } from "@/lib/terra";
import { LegendAvatar } from "../avatar/LegendAvatar";
import type { OneShotName } from "../avatar/legendParts";
import { MOVES } from "../avatar/moves";
import { FxLayer, type FxApi } from "../fx/FxLayer";
import { MagicCircle } from "../fx/MagicCircle";
import { useQuality } from "../fx/quality";
import { castFx, moveFor } from "../fx/spells";
import { SkySystem } from "../sky/SkySystem";
import { ContextLossWatcher } from "../three/ContextLossWatcher";
import { GlowPass } from "../fx/GlowPass";
import { NamePlate } from "../three/NamePlate";
import { AetheriaTown } from "../town/AetheriaTown";
import { aimLocked, cameraAim, lockFacing, type Controls } from "../play/controls";
import { FollowCamera, type Clearance } from "../play/FollowCamera";
import { WalkingLegend, type Teleport } from "../play/WalkingLegend";
import { FloatingText, FxRegistry, Marks, Monsters, PartyLegends, Shields, Shots, SwingArcs, Traps, type FloatApi, type SwingFx } from "../terra/CombatActors";
import { SpellFields } from "../terra/SpellFields";
import { runCombatFrame, type CombatInput } from "../terra/combatInput";
import { combatFeedback } from "../terra/DungeonWorld";
import { DuelDome } from "../fx/DuelDome";

// A rank trial in 3D: the capital around a sparring ring at the trainer's
// training ground, the trainer watching from its edge, and the fight (the
// server runs it, in the ring's own coordinates: its middle is 0, 0, so the
// town is drawn shifted to put the ring there). A duel bubble in the capital
// is drawn the same way: no trainer, the opponent in the ring, and the
// bubble's dome over it (DuelView).

export interface TrialWorldProps {
  conn: TerraConnection;
  ring: TrialRing;
  /** The trainer watching (a trial), or null (a duel bubble: the other duellist is drawn instead, under a dome). */
  trainer: NpcId | null;
  /** The fight is over (the trial's result, or the duel's end): no more moves. */
  over: boolean;
  recipe: AppearanceRecipe;
  classId: ClassId;
  controls: Controls;
  input: CombatInput;
  floatLayer: RefObject<HTMLDivElement | null>;
  onLoaded: () => void;
  onSkillError: (message: string) => void;
  onHurt: () => void;
  gear?: GearLookRecipe;
  statsPanel?: PanelState;
  speedMult?: number;
}

/** A duel bubble's ring: the void's violet. */
const DUEL_RING = { color: "#A98BFF", accent: "#EDE6FF" };

/** The ring's colour per trainer: the Guild's gold, the Tower's violet, the training ground's ember. */
const RING_COLOR: Record<string, { color: string; accent: string }> = {
  kaelan: { color: "#E8C46A", accent: "#FFF3D6" },
  thalorin: { color: "#A98BFF", accent: "#EDE6FF" },
  rorik: { color: "#FF8A3D", accent: "#FFE2C8" },
};

/** The town moved so the ring's middle is the origin; small props inside the ring are set aside. */
function townAroundRing(ring: TrialRing): TownLayout {
  const town = aetheriaTown();
  const dx = ring.x;
  const dz = ring.z;
  const move = <T extends { x: number; z: number }>(p: T): T => ({ ...p, x: p.x - dx, z: p.z - dz });
  const inRing = (p: { x: number; z: number }) => Math.hypot(p.x - dx, p.z - dz) < ring.r + 0.4;
  return {
    ...town,
    tiles: town.tiles.map(move),
    objects: town.objects.filter((o) => !inRing(o)).map(move),
    landmarks: town.landmarks.map(move),
    blockers: town.blockers.map(move),
    npcs: town.npcs.map(move),
    spawn: move(town.spawn),
    portal: move(town.portal),
    forestGate: move(town.forestGate),
    bureau: move(town.bureau),
    lamps: town.lamps.filter((l) => !inRing(l)).map(move),
    benches: town.benches.filter((b) => !inRing(b)).map(move),
    seats: [],
  };
}

export default function TrialWorld(props: TrialWorldProps) {
  const q = useQuality();
  return (
    <Canvas
      dpr={[1, q.maxDpr]}
      camera={{ position: [0, 9, 12], fov: 50, far: 600 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      shadows={q.shadowMap > 0}
    >
      <ContextLossWatcher />
      <GlowPass />
      <Trial {...props} />
    </Canvas>
  );
}

function Trial({ conn, ring, trainer, over, recipe, classId, controls, input, floatLayer, onLoaded, onSkillError, onHurt, gear, statsPanel = 0, speedMult = 1 }: TrialWorldProps) {
  const layout = useMemo(() => townAroundRing(ring), [ring]);
  const body = useRef<THREE.Group>(null);
  const teleport = useRef<Teleport | null>(null);
  const shake = useRef(0);
  const fx = useMemo(() => new FxRegistry(), []);
  const swing = useRef<SwingFx | null>(null);
  const floats = useRef<FloatApi | null>(null);
  const fxApi = useRef<FxApi | null>(null);
  const hand = useRef<THREE.Object3D | null>(null);
  const handPos = () => (hand.current ? hand.current.getWorldPosition(new THREE.Vector3()) : null);
  const [oneShot, setOneShot] = useState<{ name: OneShotName; key: number } | null>(null);
  const play = (name: OneShotName) => setOneShot((o) => ({ name, key: (o?.key ?? 0) + 1 }));
  const myFlash = useRef(-Infinity);
  const combo = useRef(0);
  const othersCombo = useRef(new Map<string, number>());
  const [guarding, setGuarding] = useState(false);
  const [dead, setDead] = useState(false);
  const lastDescendAt = useRef(0);
  const myLevelUp = useRef<(() => void) | null>(null);
  const style = trainer ? (RING_COLOR[trainer] ?? RING_COLOR.kaelan!) : DUEL_RING;

  // The ring is the whole floor: a Legend can't step out of it.
  const walkable = useMemo(() => (x: number, z: number) => Math.hypot(x, z) <= ring.r - 0.4, [ring]);
  const spawn = useMemo(() => ({ x: 0, z: ring.r - 1.2, rotY: Math.PI }), [ring]);
  // The camera keeps out of the town's buildings, as in the capital.
  const clear = useMemo<Clearance>(() => (from, dir, max) => clearDistance(layout, from, dir, max), [layout]);

  useEffect(() => {
    onLoaded();
  }, [onLoaded]);

  useEffect(() => {
    controls.camera.pitch = 0.62;
    controls.camera.distance = 12;
  }, [controls]);

  useEffect(() => {
    conn.onTeleport = (spot) => teleport.current?.(spot);
    return () => {
      conn.onTeleport = null;
    };
  }, [conn]);

  useEffect(() => {
    const onFx = (events: CombatEvent[]) =>
      combatFeedback(events, { conn, fx, floats, fxApi, floatLayer, myFlash, shake, play, onHurt, swing, othersCombo, body, myLevelUp, controls });
    conn.fxListeners.add(onFx);
    return () => {
      conn.fxListeners.delete(onFx);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn, fx, onHurt, floatLayer]);

  useFrame(() => {
    const me = conn.me;
    if (me && !me.alive !== dead) setDead(!me.alive);
    if (me && me.guarding !== guarding) setGuarding(me.guarding);
    const b = body.current;
    if (!b || over) return;
    runCombatFrame({
      conn,
      classId,
      input,
      pos: { x: b.position.x, z: b.position.z, rotY: b.rotation.y },
      front: aimLocked() ? cameraAim(controls) : null,
      face: (aim) => {
        b.rotation.y = aim;
        lockFacing(controls, aim);
      },
      onAction: (_kind, aim, melee, attackId) => {
        const move = moveFor(attackId, combo.current++);
        play(move);
        const p = body.current?.position;
        if (!p) return;
        castFx(fxApi.current, attackId, move, { x: p.x, z: p.z, aim, lift: (body.current?.userData.lift as number) ?? 0, hand: handPos }, floatLayer.current, true);
        if (melee)
          swing.current?.show(p.x, p.z, aim, melee.range, melee.arc, {
            dir: move === "slashBack" ? -1 : 1,
            vertical: move === "rising",
            delay: MOVES[move].impact,
            color: move === "rising" ? "#FFE2A8" : undefined,
          });
      },
      onSkillError,
      lastDescendAt,
    });
  });

  return (
    <>
      <SkySystem layout={layout} focus={body} />
      <FxLayer api={fxApi} />
      <AetheriaTown layout={layout} />
      {/* The ring: a circle of the trainer's colour on the ground, a low glowing edge. */}
      <MagicCircle style={{ color: style.color, accent: style.accent, points: 8, step: 3, runes: 32, spin: 0.15 }} size={ring.r * 2} position={[0, 0.05, 0]} opacity={0.55} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]}>
        <ringGeometry args={[ring.r - 0.12, ring.r + 0.05, 64]} />
        <meshBasicMaterial color={style.color} transparent opacity={0.8} depthWrite={false} />
      </mesh>
      {trainer ? <Watcher trainer={trainer} ring={ring} /> : <DuelDome x={0} z={0} r={ring.r} opacity={0.45} />}
      {!trainer && <PartyLegends conn={conn} fx={fx} />}
      <WalkingLegend
        recipe={recipe}
        classId={classId}
        bodyRef={body}
        walkable={walkable}
        spawn={spawn}
        groundRadius={ring.r + 30}
        controls={controls}
        onMove={(m) => conn.sendMove(m)}
        teleportRef={teleport}
        onGroundClick={(p) => {
          input.clickAim = { x: p.x, z: p.z, at: performance.now() };
          input.attackQueuedAt = performance.now();
        }}
        oneShot={oneShot}
        dead={dead}
        flashAt={myFlash}
        stance={guarding ? "guarding" : null}
        handRef={hand}
        gear={gear}
        statsPanel={statsPanel}
        speedMult={speedMult}
        onDodge={(dir, kind) => conn.dodge(dir, kind)}
      />
      <Shields conn={conn} body={body} />
      <Monsters conn={conn} fx={fx} fxApi={fxApi} />
      <Traps conn={conn} />
      <Marks conn={conn} />
      <Shots conn={conn} fxApi={fxApi} />
      <SpellFields conn={conn} fxApi={fxApi} />
      <SwingArcs api={swing} />
      <FloatingText layer={floatLayer} api={floats} />
      <FollowCamera body={body} clear={clear} controls={controls} shake={shake} />
    </>
  );
}

/** The trainer, standing at the ring's far edge, watching. */
function Watcher({ trainer, ring }: { trainer: NpcId; ring: TrialRing }) {
  const npc = NPCS[trainer];
  const z = -(ring.r + 1.3);
  return (
    <group position={[0, 0, z]} rotation={[0, 0, 0]}>
      <LegendAvatar recipe={npc.appearance} classId={npc.weaponClass} unarmed={npc.unarmed} animation="idle" />
      <NamePlate title={npc.name} subtitle={npc.title} position={[0, 2.25, 0]} height={0.55} near={[1.5, 3]} far={[24, 32]} />
    </group>
  );
}
