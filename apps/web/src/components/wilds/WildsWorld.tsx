"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import {
  forestDarkness,
  wildsLayout,
  wildsWalkable,
  type AppearanceRecipe,
  type ClassId,
  type CombatEvent,
  type GearLookRecipe,
  type PanelState,
  type WildsGate,
  DUEL,
} from "@eternal-nexus/shared";
import type { WildsConnection } from "@/lib/wilds";
import type { OneShotName } from "../avatar/legendParts";
import { MOVES } from "../avatar/moves";
import { cinematicMoment } from "../fx/look";
import { FxLayer, type FxApi } from "../fx/FxLayer";
import { useQuality } from "../fx/quality";
import { castFx, moveFor } from "../fx/spells";
import { LightOrbs, type OrbSource } from "../fx/LightOrbs";
import { screenFlash } from "../fx/screen";
import { SkySystem } from "../sky/SkySystem";
import { activeSky } from "../sky/activeSky";
import { ContextLossWatcher } from "../three/ContextLossWatcher";
import { GlowPass } from "../fx/GlowPass";
import { aimLocked, cameraAim, lockFacing, type Controls } from "../play/controls";
import { FollowCamera } from "../play/FollowCamera";
import { WalkingLegend, type Teleport } from "../play/WalkingLegend";
import {
  FloatingText,
  FxRegistry,
  Marks,
  Monsters,
  PartyLegends,
  Shields,
  Shots,
  SwingArcs,
  Traps,
  type FloatApi,
  type SwingFx,
} from "../terra/CombatActors";
import { DuelDomes } from "../fx/DuelDome";
import { SpellFields } from "../terra/SpellFields";
import { runCombatFrame, type CombatInput } from "../terra/combatInput";
import { combatFeedback } from "../terra/DungeonWorld";
import { DragonSky } from "./DragonSky";
import { playSample } from "@/lib/audio";
import { WildsFire, type FireApi } from "./Fire";
import { makeScorchMap } from "./scorch";
import { WildsTerrain, useWildsModels } from "./WildsTerrain";
import { HouseInterior, HousePlots, HouseProximity, type HouseSpotNear } from "../housing/Houses3D";

// The Old Forest or the Open Plains in 3D: the zone, the Legend (moved here,
// checked by the server), monsters, other Legends, fire and the dragon, with
// the capital's sky (the same clock, weather and day and night).

export interface WildsWorldProps {
  conn: WildsConnection;
  recipe: AppearanceRecipe;
  classId: ClassId;
  controls: Controls;
  input: CombatInput;
  floatLayer: RefObject<HTMLDivElement | null>;
  onLoaded: () => void;
  onSkillError: (message: string) => void;
  onHurt: () => void;
  onSelectLegend?: (name: string) => void;
  /** The gate the Legend stands at (or null). */
  onNearGate: (gate: WildsGate | null) => void;
  /** A plot's sign, a house's front door, or inside a house. */
  onNearHouse?: (near: HouseSpotNear) => void;
  /** How dark it is where they stand, 0–1 (the HUD reads it for the forest's depth). */
  gloomRef?: RefObject<number>;
  gear?: GearLookRecipe;
  statsPanel?: PanelState;
  speedMult?: number;
}

/** How far the wilds are drawn, by graphics setting (metres; the fog closes in before). */
const VIEW = { low: 70, medium: 110, high: 160 } as const;

export default function WildsWorld(props: WildsWorldProps) {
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
      <Wilds {...props} />
    </Canvas>
  );
}

function Wilds({
  conn,
  recipe,
  classId,
  controls,
  input,
  floatLayer,
  onLoaded,
  onSkillError,
  onHurt,
  onSelectLegend,
  onNearGate,
  onNearHouse,
  gloomRef,
  gear,
  statsPanel = 0,
  speedMult = 1,
}: WildsWorldProps) {
  const q = useQuality();
  const view = VIEW[q.level];
  const layout = useMemo(() => wildsLayout(conn.zone), [conn.zone]);
  const gltf = useWildsModels();
  const scorch = useMemo(() => makeScorchMap(layout), [layout]);
  useEffect(() => () => scorch.texture.dispose(), [scorch]);
  // E2E tests only (never set on Vercel): the fire map, for the test to read.
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_E2E === "1") Object.assign(window, { __scorch: scorch });
  }, [scorch]);
  const body = useRef<THREE.Group>(null);
  const teleport = useRef<Teleport | null>(null);
  useEffect(() => {
    conn.houses.onDecorPose = (pose) => { controls.furniturePose = pose ?? null; };
    return () => { conn.houses.onDecorPose = null; controls.furniturePose = null; };
  }, [conn, controls]);
  const shake = useRef(0);
  const fx = useMemo(() => new FxRegistry(), []);
  const swing = useRef<SwingFx | null>(null);
  const floats = useRef<FloatApi | null>(null);
  const fxApi = useRef<FxApi | null>(null);
  const fireApi = useRef<FireApi | null>(null);
  const hand = useRef<THREE.Object3D | null>(null);
  const handPos = () => (hand.current ? hand.current.getWorldPosition(new THREE.Vector3()) : null);
  const [oneShot, setOneShot] = useState<{ name: OneShotName; key: number } | null>(null);
  const play = (name: OneShotName) => setOneShot((o) => ({ name, key: (o?.key ?? 0) + 1 }));
  const myFlash = useRef(-Infinity);
  const combo = useRef(0);
  const othersCombo = useRef(new Map<string, number>());
  const [guarding, setGuarding] = useState(false);
  const [dead, setDead] = useState(false);
  const loadedOnce = useRef(false);
  const lastDescendAt = useRef(0);
  const myLevelUp = useRef<(() => void) | null>(null);
  const [levelUpAt, setLevelUpAt] = useState(0);
  myLevelUp.current = () => setLevelUpAt(performance.now());
  const localGloom = useRef(0);
  const gloom = gloomRef ?? localGloom;

  // The zone's trees and rocks, houses (solid), and the inside of the house the Legend is in.
  const walkable = useMemo(() => (x: number, z: number) => conn.houses.walkable(x, z, 0.4, (bx, bz) => wildsWalkable(layout, bx, bz, 0.4)), [layout, conn]);
  const spawn = conn.welcome?.spot ?? layout.gates[0]!.stand;

  const orbs = useMemo(
    () => () => {
      const out: OrbSource[] = [];
      const mine = conn.welcome?.playerId;
      conn.state?.legends.forEach((l, id) => {
        if (!l.light || !l.alive) return;
        const p = id === mine ? body.current?.position : null;
        out.push(p ? { key: id, x: p.x, y: p.y, z: p.z } : { key: id, x: l.x, y: l.y, z: l.z });
      });
      return out;
    },
    [conn],
  );

  useEffect(() => {
    if (gltf && !loadedOnce.current) {
      loadedOnce.current = true;
      onLoaded();
    }
  }, [gltf, onLoaded]);

  // A fighting view, a little further back than in town.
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

  // Hit feedback (shared with Terra), and the wilds' own: blows nullified, the dragon's breath, pickups.
  useEffect(() => {
    const onFx = (events: CombatEvent[]) => {
      combatFeedback(events, { conn, fx, floats, fxApi, floatLayer, myFlash, shake, play, onHurt, swing, othersCombo, body, myLevelUp, controls });
      const fxl = fxApi.current;
      const mine = conn.welcome?.playerId;
      for (const e of events) {
        if (e.t === "nullify") {
          floats.current?.add("Nullified", e.x, 2.3, e.z, "heal");
          fxl?.ring({ at: { x: e.x, y: 1.05, z: e.z }, color: "#A98BFF", radius: 1.1, life: 0.35, facing: new THREE.Quaternion() });
        } else if (e.t === "breath") {
          const m = conn.state?.monsters.get(e.id);
          const from = new THREE.Vector3(e.x, 4.5, e.z);
          if (m) from.set(m.x + Math.sin(e.angle) * 3, 4.2, m.z + Math.cos(e.angle) * 3);
          fireApi.current?.breath(from, { x: e.x + Math.sin(e.angle) * e.len, z: e.z + Math.cos(e.angle) * e.len }, 1.2, Math.tan(e.arc / 2) * e.len);
          shake.current = Math.min(24, shake.current + 6);
        } else if (e.t === "pickup" && e.id === mine) {
          floats.current?.add(`+${e.nexium} ◈${e.items ? ` · ${e.items} find${e.items === 1 ? "" : "s"}` : ""}`, e.x, 1.6, e.z, "loot");
          fxl?.burst({ at: { x: e.x, y: 0.4, z: e.z }, color: "#E8C46A", color2: "#FFF3D6", count: 24, speed: 2, life: 0.8, size: 0.1, gravity: 2, up: 1 });
        } else if (e.t === "slain" && e.bounty && floatLayer.current) {
          screenFlash(floatLayer.current, "rgba(229,72,77,0.5)", 0.4, 500, true);
        }
      }
    };
    conn.fxListeners.add(onFx);
    return () => {
      conn.fxListeners.delete(onFx);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn, fx, onHurt, floatLayer]);

  // Every frame: the fight, the gates, the forest's gloom.
  const bossSeen = useRef("");
  const nearGate = useRef<string | null>(null);
  useFrame(() => {
    const st = conn.state;
    const me = conn.me;
    // The dragon lands: its moment.
    if (st && st.bossId && st.bossId !== bossSeen.current) cinematicMoment("arrival");
    if (st) bossSeen.current = st.bossId;
    if (me && !me.alive !== dead) setDead(!me.alive);
    if (me && me.guarding !== guarding) setGuarding(me.guarding);
    const b = body.current;
    if (!b) return;
    // Trees between the camera and the Legend fade out of the way.
    scorch.focus.copy(b.position);
    // Deeper in the forest, darker; the plains are open sky.
    const target = layout.zone === "forest" ? forestDarkness(layout, b.position.x, b.position.z) : 0;
    gloom.current += (target - gloom.current) * 0.03;
    // The gate they stand at.
    const g = layout.gates.find((x) => Math.hypot(x.stand.x - b.position.x, x.stand.z - b.position.z) < x.reach) ?? null;
    if ((g?.id ?? null) !== nearGate.current) {
      nearGate.current = g?.id ?? null;
      onNearGate(g);
    }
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
        // Mage skill circles come once from server-confirmed swing events.
        if (classId !== "mage" || attackId === "staff-bolt")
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
      <SkySystem focus={body} gloom={gloom} fogCap={view} ambientFloor={0.7} />
      <Lantern body={body} />
      <FxLayer api={fxApi} />
      {gltf && <WildsTerrain layout={layout} gltf={gltf} scorch={scorch} viewDistance={view} />}
      <WildsFire conn={conn} layout={layout} scorch={scorch} api={fireApi} viewDistance={view} />
      <WalkingLegend
        recipe={recipe}
        classId={classId}
        weaponDrawn={() => Boolean(conn.me?.weaponDrawn)}
        bodyRef={body}
        walkable={walkable}
        spawn={spawn}
        groundRadius={Math.max(layout.halfW, layout.halfD) * 1.2}
        controls={controls}
        onMove={(m) => conn.sendMove(m)}
        onFurnitureStand={() => { void conn.houses.decorOp({ op: "stand" }); }}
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
        levelUpAt={levelUpAt}
        speedMult={speedMult}
        onDodge={(dir, kind) => conn.dodge(dir, kind)}
      />
      <HousePlots client={conn.houses} />
      <HouseInterior client={conn.houses} body={body} />
      {onNearHouse && <HouseProximity client={conn.houses} body={body} onNear={onNearHouse} />}
      <Shields conn={conn} body={body} />
      <Monsters conn={conn} fx={fx} fxApi={fxApi} />
      <PartyLegends conn={conn} fx={fx} onSelect={onSelectLegend} />
      <Pouches conn={conn} />
      <Traps conn={conn} />
      <Marks conn={conn} />
      <Shots conn={conn} fxApi={fxApi} />
      <SpellFields conn={conn} fxApi={fxApi} />
      <DuelDomes conn={conn} radius={DUEL.bubbleRadius} />
      <LightOrbs sources={orbs} />
      <SwingArcs api={swing} />
      <FloatingText layer={floatLayer} api={floats} />
      <DragonSky zone={layout.zone} shake={shake} fire={fireApi} />
      <DragonBattleAudio conn={conn} />
      <FollowCamera body={body} controls={controls} shake={shake} />
    </>
  );
}

/** Once Emberwing lands, DragonSky hides and the boss takes over. Keep
 * roar/wingbeat audio on the ACTUAL moving, server-owned boss in the plains. */
function DragonBattleAudio({ conn }: { conn: WildsConnection }) {
  const previous = useRef({ roar: -30, wing: -30, voice: 0 });
  useFrame(({ clock, camera }) => {
    if (!conn.state?.monsters) return;
    let dragon: { x: number; z: number; hp: number } | null = null;
    conn.state.monsters.forEach(m => {
      if (/dragon|emberwing/i.test(m.kind) && m.hp > 0) dragon = m;
    });
    if (!dragon) return;
    const boss = dragon as { x: number; z: number };
    const audio = { source: { x: boss.x, z: boss.z },
      listener: { x: camera.position.x, z: camera.position.z } };
    const time = clock.elapsedTime;
    if (time - previous.current.roar > 11.5) {
      const recording = previous.current.voice % 2 === 0 ? "dragonRoar" : "dragonRoarLong";
      if (playSample(recording, { ...audio, reach: 155, volume: 1 })) {
        previous.current.roar = time;
        previous.current.voice++;
      }
    }
    if (time - previous.current.wing > 9.7) {
      if (playSample("dragonWing", { ...audio, reach: 105, volume: .85 })) previous.current.wing = time;
    }
  });
  return null;
}

/** Pouches dropped by fallen Legends: a glowing sack anyone can walk over to pick up. */
function Pouches({ conn }: { conn: WildsConnection }) {
  const [ids, setIds] = useState<string[]>([]);
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const pouches = conn.wild?.pouches;
    const next: string[] = [];
    pouches?.forEach((_, id) => next.push(id));
    if (next.join() !== ids.join()) setIds(next);
    group.current?.children.forEach((c, i) => {
      const p = pouches?.get(ids[i] ?? "");
      if (!p) return;
      c.position.set(p.x, 0.35 + Math.sin(clock.elapsedTime * 2.5 + i) * 0.08, p.z);
      c.rotation.y = clock.elapsedTime * 1.2;
    });
  });
  return (
    <group ref={group}>
      {ids.map((id) => (
        <group key={id}>
          <mesh castShadow>
            <icosahedronGeometry args={[0.28, 0]} />
            <meshLambertMaterial color="#8A6A3A" emissive="#E8C46A" emissiveIntensity={0.35} flatShading />
          </mesh>
          <mesh position={[0, 0.3, 0]}>
            <sphereGeometry args={[0.55, 12, 8]} />
            <meshBasicMaterial color="#E8C46A" transparent opacity={0.16} depthWrite={false} blending={THREE.AdditiveBlending} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** A warm glow around the Legend from dusk to dawn (the wilds have no lamps). */
function Lantern({ body }: { body: RefObject<THREE.Group | null> }) {
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    const l = light.current;
    const b = body.current;
    if (!l || !b) return;
    const night = activeSky.frame?.night ?? 0;
    l.visible = night > 0.05;
    l.position.set(b.position.x, 2.6, b.position.z);
    l.intensity = night * 9 * (0.95 + Math.sin(clock.elapsedTime * 7) * 0.03);
  });
  return <pointLight ref={light} color="#FFC98A" distance={16} decay={1.2} intensity={0} />;
}
