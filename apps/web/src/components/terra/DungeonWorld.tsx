"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import {
  BASIC_ATTACKS,
  SKILL_COMBAT,
  TIER_INDEX,
  arenaFor,
  arenaWalkable,
  bandOf,
  tierOf,
  type AppearanceRecipe,
  type ClassId,
  type CombatEvent,
} from "@eternal-nexus/shared";
import type { TerraConnection } from "@/lib/terra";
import type { OneShotName } from "../avatar/legendParts";
import { ContextLossWatcher } from "../three/ContextLossWatcher";
import type { Controls } from "../play/controls";
import { FollowCamera } from "../play/FollowCamera";
import { WalkingLegend, type Teleport } from "../play/WalkingLegend";
import {
  Chests,
  FloatingText,
  FxRegistry,
  Marks,
  Monsters,
  PartyLegends,
  Shields,
  Shots,
  SwingArcs,
  Traps,
  meleeShape,
  type FloatApi,
  type SwingFx,
} from "./CombatActors";
import { runCombatFrame, type CombatInput } from "./combatInput";
import { DungeonFloor, useDungeonModels } from "./DungeonFloor";

// A Terra floor in 3D: the hall, the Legend (moved locally, checked by the
// server), monsters, projectiles and telegraphs from the room state, and hit
// feedback from the server's combat events.

export interface DungeonWorldProps {
  conn: TerraConnection;
  recipe: AppearanceRecipe;
  classId: ClassId;
  controls: Controls;
  input: CombatInput;
  /** DOM layer over the canvas for floating numbers. */
  floatLayer: RefObject<HTMLDivElement | null>;
  /** The floor's models are loaded and on screen. */
  onLoaded: () => void;
  /** A skill was refused (not enough mana, …). */
  onSkillError: (message: string) => void;
  /** The Legend was hurt (for the red edge flash). */
  onHurt: () => void;
  /** A party member's name tag was clicked (opens their card). */
  onSelectLegend?: (name: string) => void;
}

export default function DungeonWorld(props: DungeonWorldProps) {
  return (
    <Canvas
      dpr={[1, 1.6]}
      camera={{ position: [0, 9, 12], fov: 50, far: 200 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
    >
      <ContextLossWatcher />
      <Floor {...props} />
    </Canvas>
  );
}

function Floor({ conn, recipe, classId, controls, input, floatLayer, onLoaded, onSkillError, onHurt, onSelectLegend }: DungeonWorldProps) {
  const gltf = useDungeonModels();
  const [floor, setFloor] = useState(() => conn.state?.floor || 1);
  const [exitOpen, setExitOpen] = useState(false);
  const [dead, setDead] = useState(false);
  const arena = useMemo(() => arenaFor(floor), [floor]);
  const body = useRef<THREE.Group>(null);
  // Fallen in a party run: the camera follows a party member still standing.
  const watch = useRef<THREE.Group>(null);
  const [spectating, setSpectating] = useState(false);
  const teleport = useRef<Teleport | null>(null);
  const shake = useRef(0);
  const fx = useMemo(() => new FxRegistry(), []);
  const swing = useRef<SwingFx | null>(null);
  const floats = useRef<FloatApi | null>(null);
  const [oneShot, setOneShot] = useState<{ name: OneShotName; key: number } | null>(null);
  const myFlash = useRef(-Infinity);
  const play = (name: OneShotName) => setOneShot((o) => ({ name, key: (o?.key ?? 0) + 1 }));
  const loadedOnce = useRef(false);
  const lastDescendAt = useRef(0);

  const walkable = useMemo(() => (x: number, z: number) => arenaWalkable(arena, x, z, 0.4), [arena]);

  useEffect(() => {
    if (gltf && !loadedOnce.current) {
      loadedOnce.current = true;
      onLoaded();
    }
  }, [gltf, onLoaded]);

  // A good fighting view: higher and further back than in town.
  useEffect(() => {
    controls.camera.yaw = 0;
    controls.camera.pitch = 0.9;
    controls.camera.distance = 14;
  }, [controls]);

  // The server places the Legend (each floor's entrance, refused steps, reconnects).
  useEffect(() => {
    conn.onTeleport = (spot) => teleport.current?.(spot);
    return () => {
      conn.onTeleport = null;
    };
  }, [conn]);

  // Hit feedback from the server.
  useEffect(() => {
    const onFx = (events: CombatEvent[]) => {
      const mine = conn.welcome?.playerId;
      for (const e of events) {
        switch (e.t) {
          case "dmg": {
            const kind = e.player ? "hurt" : e.crit ? "crit" : "dmg";
            const y = e.player ? 2.1 : 1.9;
            floats.current?.add(e.crit ? `${e.amount}!` : String(e.amount), e.x, y, e.z, kind);
            if (e.id === mine) {
              myFlash.current = performance.now();
              shake.current += 3;
              play("hit");
              onHurt();
            } else fx.get(e.id).flashAt.current = performance.now();
            break;
          }
          case "block":
            floats.current?.add("Blocked", e.x, 2.2, e.z, "heal");
            break;
          case "mattack":
            fx.actors.get(e.id)?.play?.("attack");
            break;
          case "swing":
            if (e.id !== mine) {
              fx.actors.get(e.id)?.play?.(SKILL_COMBAT[e.attack]?.effect.kind === "attack" || e.attack in BASIC_IDS ? "attack" : "cast");
              const l = conn.state?.legends.get(e.id);
              const shape = l && meleeShape(e.attack, l.classId);
              if (l && shape) swing.current?.show(l.x, l.z, l.rotY, shape.range, shape.arc);
            }
            break;
          case "loot":
            if (e.id === mine) floats.current?.add(`+${e.amount} ◈`, e.x, 1.4, e.z, "loot");
            break;
          case "heal":
            if (e.id === mine && body.current)
              floats.current?.add(`+${e.amount}`, body.current.position.x, 2.3, body.current.position.z, "heal");
            break;
          case "shake":
            shake.current = Math.min(30, shake.current + e.amount);
            break;
        }
      }
    };
    conn.fxListeners.add(onFx);
    return () => {
      conn.fxListeners.delete(onFx);
    };
  }, [conn, fx, onHurt]);

  // Every frame: follow the floor; attacks, skills and the way down.
  useFrame(() => {
    const st = conn.state;
    const me = conn.me;
    if (st && st.floor && st.floor !== floor) setFloor(st.floor);
    if (st && st.exitOpen !== exitOpen) setExitOpen(st.exitOpen);
    if (me && !me.alive !== dead) setDead(!me.alive);
    const b = body.current;
    if (!b) return;
    const w = watch.current;
    let target: { x: number; z: number } | null = null;
    if (me && !me.alive && st) {
      st.legends.forEach((l, id) => {
        if (!target && id !== conn.welcome?.playerId && l.alive && !l.away) target = { x: l.x, z: l.z };
      });
    }
    if (w) {
      const t: { x: number; z: number } = target ?? { x: b.position.x, z: b.position.z };
      w.position.x += (t.x - w.position.x) * 0.15;
      w.position.z += (t.z - w.position.z) * 0.15;
    }
    if (Boolean(target) !== spectating) setSpectating(Boolean(target));
    runCombatFrame({
      conn,
      classId,
      input,
      pos: { x: b.position.x, z: b.position.z, rotY: b.rotation.y },
      face: (aim) => (b.rotation.y = aim),
      onAction: (kind, aim, melee) => {
        play(kind);
        if (melee && body.current) swing.current?.show(body.current.position.x, body.current.position.z, aim, melee.range, melee.arc);
      },
      onSkillError,
      lastDescendAt,
    });
  });

  if (!gltf) return null;
  return (
    <>
      <BandLighting floor={floor} />
      <DungeonFloor arena={arena} gltf={gltf} exitOpen={exitOpen} />
      <WalkingLegend
        recipe={recipe}
        classId={classId}
        bodyRef={body}
        walkable={walkable}
        spawn={arena.start}
        groundRadius={Math.max(arena.halfW, arena.halfD) * 1.5}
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
      />
      <Shields conn={conn} body={body} />
      <Monsters conn={conn} fx={fx} />
      <PartyLegends conn={conn} fx={fx} onSelect={onSelectLegend} />
      <group ref={watch} position={[arena.start.x, 0, arena.start.z]} />
      <Chests conn={conn} gltf={gltf} />
      <Traps conn={conn} />
      <Marks conn={conn} />
      <Shots conn={conn} />
      <SwingArcs api={swing} />
      <FloatingText layer={floatLayer} api={floats} />
      <FollowCamera body={spectating ? watch : body} controls={controls} shake={shake} minPitch={0.35} />
    </>
  );
}

/**
 * Each stretch of floors has its own light: the First Gate's lilac, the
 * Ossuary's bone-yellow, the Thin Veil's red… Deeper tiers are darker and the
 * fog closes in, so the far end of the hall is harder to read.
 */
function BandLighting({ floor }: { floor: number }) {
  const theme = bandOf(floor).theme;
  const tier = TIER_INDEX[tierOf(floor)];
  const dim = floor <= 10 ? 1 : 1 - tier * 0.07;
  const fogNear = floor <= 10 ? 24 : 24 - tier * 3;
  const fogFar = floor <= 10 ? 60 : 60 - tier * 7;
  return (
    <>
      <color attach="background" args={[theme.fog]} />
      <fog attach="fog" args={[theme.fog, fogNear, fogFar]} />
      <hemisphereLight args={[theme.sky, theme.ground, 1.45 * dim]} />
      <directionalLight position={[8, 22, 12]} intensity={1.5 * dim} color={theme.sun} />
    </>
  );
}

const BASIC_IDS: Record<string, true> = Object.fromEntries(Object.values(BASIC_ATTACKS).map((a) => [a.id, true]));
