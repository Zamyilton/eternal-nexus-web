"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  BASIC_ATTACKS,
  CLASSES,
  DEFAULT_APPEARANCE,
  DUNGEON_SCALE,
  arenaFor,
  bandOf,
  GRAVITY,
  JUMP_VELOCITY,
  isClassId,
  monsterDef,
  parseAppearance,
  type MonsterLook,
} from "@eternal-nexus/shared";
import type { LegendState, TerraConnection } from "@/lib/terra";
import { LegendAvatar, type AvatarTint } from "../avatar/LegendAvatar";
import { monsterLayout, type AnimationName, type LegendLayout, type OneShotName } from "../avatar/legendParts";
import { NamePlate } from "../three/NamePlate";
import { TAG_Y, selectable } from "../play/HubPeople";
import { PartyCrest, usePartyNames } from "../three/PartyCrest";

// Everything that moves in a Terra fight, drawn from the room's live state
// (positions arrive ~20 times a second and are smoothed here). Hit feedback
// (flashes, swings, numbers, shake) comes from the server's combat events.

/* ---------- Event fan-out to actors ---------- */

export interface ActorFx {
  flashAt: { current: number };
  play?: (name: OneShotName) => void;
}

/** Per-actor feedback handles, filled in by the actors themselves. */
export class FxRegistry {
  readonly actors = new Map<string, ActorFx>();
  get(id: string): ActorFx {
    let a = this.actors.get(id);
    if (!a) {
      a = { flashAt: { current: -Infinity } };
      this.actors.set(id, a);
    }
    return a;
  }
}

/** Re-renders when the keys of a live map change (checked every frame). */
function useLiveKeys(read: () => { forEach(cb: (v: unknown, k: string) => void): void } | undefined): string[] {
  const [keys, setKeys] = useState<string[]>([]);
  const last = useRef("");
  useFrame(() => {
    const ids: string[] = [];
    read()?.forEach((_, k) => ids.push(k));
    const key = ids.join(",");
    if (key !== last.current) {
      last.current = key;
      setKeys(ids);
    }
  });
  return keys;
}

const lerpAngle = (from: number, to: number, k: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k;

/* ---------- Monsters ---------- */

export function Monsters({ conn, fx }: { conn: TerraConnection; fx: FxRegistry }) {
  const ids = useLiveKeys(() => conn.state?.monsters);
  return (
    <>
      {ids.map((id) => (
        <Monster key={id} id={id} conn={conn} fx={fx} />
      ))}
    </>
  );
}

const MONSTER_ANIM: Record<string, AnimationName> = { spawn: "spawn", idle: "idle", walk: "walk", run: "run", attack: "run", dead: "dead" };

/** One layout per monster kind, shared by every monster of that kind. */
const layouts = new Map<string, LegendLayout>();
function layoutOfKind(kind: string): LegendLayout {
  let l = layouts.get(kind);
  if (!l) layouts.set(kind, (l = monsterLayout(monsterDef(kind).look)));
  return l;
}

function Monster({ id, conn, fx }: { id: string; conn: TerraConnection; fx: FxRegistry }) {
  const first = conn.state?.monsters.get(id);
  const kind = first?.kind ?? "shade";
  const def = monsterDef(kind);
  const isBoss = def.ai === "boss";
  const group = useRef<THREE.Group>(null);
  const ward = useRef<THREE.Mesh>(null);
  const lift = useRef(0);
  const bar = useRef<THREE.Group>(null);
  const barFill = useRef<THREE.Mesh>(null);
  const camera = useThree((s) => s.camera);
  const [anim, setAnim] = useState<AnimationName>("spawn");
  const animRef = useRef<AnimationName>("spawn");
  const [oneShot, setOneShot] = useState<{ name: OneShotName; key: number } | null>(null);
  const handle = useMemo(() => fx.get(id), [fx, id]);
  const tint = useMemo<AvatarTint>(() => ({ color: def.look.tint, glow: def.look.glow, opacity: def.look.opacity }), [def]);

  useEffect(() => {
    handle.play = (name) => setOneShot((o) => ({ name, key: (o?.key ?? 0) + 1 }));
    return () => {
      handle.play = undefined;
      fx.actors.delete(id);
    };
  }, [handle, fx, id]);

  useFrame((_, rawDt) => {
    const m = conn.state?.monsters.get(id);
    const g = group.current;
    if (!m || !g) return;
    const dt = Math.min(rawDt, 0.1);
    const k = 1 - Math.exp(-dt * 14);
    g.position.x += (m.x - g.position.x) * k;
    g.position.z += (m.z - g.position.z) * k;
    lift.current += (m.y - lift.current) * k;
    g.rotation.y = lerpAngle(g.rotation.y, m.rotY, k);
    const a = MONSTER_ANIM[m.anim] ?? "idle";
    if (a !== animRef.current) {
      animRef.current = a;
      setAnim(a);
    }
    // A boss behind its ward shimmers.
    if (ward.current) {
      ward.current.visible = m.shielded && m.anim !== "dead";
      if (ward.current.visible) ward.current.rotation.y += dt * 0.8;
    }
    // A small health bar once it's been hurt (a boss's is in the HUD).
    if (bar.current && barFill.current) {
      const hurt = m.hp < m.maxHp && m.anim !== "dead" && !isBoss;
      bar.current.visible = hurt;
      if (hurt) {
        bar.current.quaternion.copy(camera.quaternion);
        const r = Math.max(0, m.hp / m.maxHp);
        barFill.current.scale.x = Math.max(0.001, r);
        barFill.current.position.x = -(1 - r) * 0.4;
      }
    }
  });

  if (!first) return null;
  return (
    <group ref={group} position={[first.x, 0, first.z]} rotation={[0, first.rotY, 0]}>
      <group scale={def.look.scale}>
        {def.look.body === "crystal" ? (
          <Crystal look={def.look} dead={anim === "dead"} flashAt={handle.flashAt} />
        ) : (
          <LegendAvatar
            recipe={DEFAULT_APPEARANCE}
            classId="swordsman"
            layout={layoutOfKind(kind)}
            animation={anim}
            liftRef={lift}
            oneShot={oneShot}
            tint={tint}
            flashAt={handle.flashAt}
          />
        )}
      </group>
      {isBoss && (
        <mesh ref={ward} position={[0, def.radius * 1.1, 0]} visible={false}>
          <icosahedronGeometry args={[def.radius * 1.7, 1]} />
          <meshBasicMaterial
            color={def.look.glow}
            transparent
            opacity={0.22}
            wireframe
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}
      <group ref={bar} position={[0, TAG_Y * def.look.scale * 0.92, 0]} visible={false}>
        <mesh>
          <planeGeometry args={[0.84, 0.11]} />
          <meshBasicMaterial color="#0E0B1A" transparent opacity={0.75} depthWrite={false} />
        </mesh>
        <mesh ref={barFill} position={[0, 0, 0.001]}>
          <planeGeometry args={[0.8, 0.07]} />
          <meshBasicMaterial color="#E5484D" depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
}

/** A boss's anchor: a glowing crystal floating over a rune circle. */
function Crystal({ look, dead, flashAt }: { look: MonsterLook; dead: boolean; flashAt: RefObject<number> }) {
  const gem = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshLambertMaterial>(null);
  const born = useRef(performance.now());
  useFrame(({ clock }, dt) => {
    const g = gem.current;
    if (!g) return;
    const t = clock.elapsedTime;
    const rise = Math.min(1, (performance.now() - born.current) / 900);
    g.rotation.y += dt * 1.4;
    g.position.y = dead ? Math.max(0.2, g.position.y - dt * 2) : 0.6 + rise * 0.5 + Math.sin(t * 2) * 0.12;
    g.scale.setScalar(dead ? Math.max(0.01, g.scale.x - dt * 1.5) : rise);
    if (mat.current) {
      const k = Math.max(0, 1 - (performance.now() - (flashAt.current ?? 0)) / 140);
      mat.current.emissiveIntensity = 0.9 + k * 1.2 + Math.sin(t * 5) * 0.15;
    }
  });
  return (
    <group>
      <mesh ref={gem}>
        <octahedronGeometry args={[0.55, 0]} />
        <meshLambertMaterial ref={mat} color={look.tint} emissive={look.glow} transparent opacity={look.opacity} flatShading />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
        <ringGeometry args={[0.7, 0.85, 6]} />
        <meshBasicMaterial color={look.glow} transparent opacity={0.6} depthWrite={false} />
      </mesh>
    </group>
  );
}

/* ---------- Other Legends in the run (Phase 4 parties) ---------- */

export function PartyLegends({ conn, fx, onSelect }: { conn: TerraConnection; fx: FxRegistry; onSelect?: (name: string) => void }) {
  const ids = useLiveKeys(() => conn.state?.legends);
  const mine = conn.welcome?.playerId;
  const party = usePartyNames(conn.social);
  return (
    <>
      {ids
        .filter((id) => id !== mine)
        .map((id) => (
          <PartyLegend
            key={id}
            id={id}
            conn={conn}
            fx={fx}
            onSelect={onSelect}
            inParty={party.has(conn.state?.legends.get(id)?.name ?? "")}
          />
        ))}
    </>
  );
}

function PartyLegend({
  id,
  conn,
  fx,
  onSelect,
  inParty,
}: {
  id: string;
  conn: TerraConnection;
  fx: FxRegistry;
  onSelect?: (name: string) => void;
  inParty: boolean;
}) {
  const first = conn.state?.legends.get(id) as LegendState | undefined;
  const recipe = useMemo(() => (first ? parseAppearance(safeJson(first.appearance)) : null), [first]);
  const group = useRef<THREE.Group>(null);
  const lift = useRef(0);
  const vy = useRef(0);
  const [anim, setAnim] = useState<AnimationName>("idle");
  const animRef = useRef<AnimationName>("idle");
  const [oneShot, setOneShot] = useState<{ name: OneShotName; key: number } | null>(null);
  const handle = useMemo(() => fx.get(id), [fx, id]);
  useEffect(() => {
    handle.play = (name) => setOneShot((o) => ({ name, key: (o?.key ?? 0) + 1 }));
    return () => {
      handle.play = undefined;
    };
  }, [handle]);

  useFrame((_, rawDt) => {
    const l = conn.state?.legends.get(id);
    const g = group.current;
    if (!l || !g) return;
    // Dropped out (party runs keep their place for a while): hidden until they're back.
    g.visible = !l.away;
    const dt = Math.min(rawDt, 0.1);
    const k = 1 - Math.exp(-dt * 12);
    if ((l.x - g.position.x) ** 2 + (l.z - g.position.z) ** 2 > 25) g.position.set(l.x, 0, l.z);
    g.position.x += (l.x - g.position.x) * k;
    g.position.z += (l.z - g.position.z) * k;
    g.rotation.y = lerpAngle(g.rotation.y, l.rotY, k);
    if (l.air && lift.current === 0 && vy.current === 0) vy.current = JUMP_VELOCITY;
    if (l.air || lift.current > 0) {
      vy.current -= GRAVITY * dt;
      lift.current = Math.max(0, lift.current + vy.current * dt);
      if (lift.current === 0) vy.current = 0;
    }
    const a: AnimationName = !l.alive ? "dead" : l.air ? "air" : l.gait === 2 ? "run" : l.gait === 1 ? "walk" : "idle";
    if (a !== animRef.current) {
      animRef.current = a;
      setAnim(a);
    }
  });

  if (!first || !recipe || !isClassId(first.classId)) return null;
  return (
    <group ref={group} position={[first.x, 0, first.z]}>
      <LegendAvatar recipe={recipe} classId={first.classId} animation={anim} liftRef={lift} oneShot={oneShot} flashAt={handle.flashAt} />
      {/* Only the name tag opens their card: clicking a body in a fight is an attack. */}
      <group {...selectable(first.name, onSelect)}>
        <NamePlate
          title={first.name}
          subtitle={`Human · ${CLASSES[first.classId].name}`}
          position={[0, TAG_Y, 0]}
          height={0.45}
          near={[1.2, 2.5]}
          far={[22, 30]}
          color="#EDE6D6"
        />
      </group>
      {inParty && <PartyCrest y={TAG_Y + 0.62} />}
    </group>
  );
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/* ---------- Projectiles ---------- */

const SHOT_COLORS: Record<string, string> = {
  "staff-bolt": "#C9B6FF",
  "mana-bolt": "#A98BFF",
  "crossbow-bolt": "#E8C46A",
  "lucky-shot": "#FF8A3D",
  orb: "#E5484D",
  ring: "#B07CFF",
  spiral: "#FF5FA2",
  bolt: "#FFD27A",
  pulse: "#C9B8FF",
  quake: "#C8A070",
};
const MAX_SHOTS = 240;

export function Shots({ conn }: { conn: TerraConnection }) {
  const core = useRef<THREE.InstancedMesh>(null);
  const halo = useRef<THREE.InstancedMesh>(null);
  const shown = useRef(new Map<string, { x: number; z: number }>());
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  const color = useMemo(() => new THREE.Color(), []);
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const shots = conn.state?.shots;
    const c = core.current;
    const h = halo.current;
    if (!c || !h) return;
    let i = 0;
    const seen = new Set<string>();
    shots?.forEach((s, id) => {
      if (i >= MAX_SHOTS) return;
      seen.add(id);
      let p = shown.current.get(id);
      if (!p) {
        p = { x: s.x, z: s.z };
        shown.current.set(id, p);
      } else {
        // Carry on along its path between updates, then ease onto the server's position.
        p.x += s.vx * dt;
        p.z += s.vz * dt;
        p.x += (s.x - p.x) * Math.min(1, dt * 6);
        p.z += (s.z - p.z) * Math.min(1, dt * 6);
      }
      const r = Math.max(0.12, s.radius);
      m4.makeScale(r, r, r).setPosition(p.x, s.hostile ? 0.75 : 1.0, p.z);
      c.setMatrixAt(i, m4);
      m4.makeScale(r * 2.1, r * 2.1, r * 2.1).setPosition(p.x, s.hostile ? 0.75 : 1.0, p.z);
      h.setMatrixAt(i, m4);
      color.set(SHOT_COLORS[s.kind] ?? (s.hostile ? "#E5484D" : "#E8C46A"));
      c.setColorAt(i, color);
      h.setColorAt(i, color);
      i++;
    });
    for (const id of shown.current.keys()) if (!seen.has(id)) shown.current.delete(id);
    c.count = i;
    h.count = i;
    c.instanceMatrix.needsUpdate = true;
    h.instanceMatrix.needsUpdate = true;
    if (c.instanceColor) c.instanceColor.needsUpdate = true;
    if (h.instanceColor) h.instanceColor.needsUpdate = true;
  });
  return (
    <>
      <instancedMesh ref={core} args={[undefined, undefined, MAX_SHOTS]} frustumCulled={false}>
        <sphereGeometry args={[1, 10, 8]} />
        <meshBasicMaterial color="#FFFFFF" toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={halo} args={[undefined, undefined, MAX_SHOTS]} frustumCulled={false}>
        <sphereGeometry args={[1, 10, 8]} />
        <meshBasicMaterial color="#FFFFFF" transparent opacity={0.35} depthWrite={false} blending={THREE.AdditiveBlending} />
      </instancedMesh>
    </>
  );
}

/* ---------- Telegraphs: where an enemy attack is about to land ---------- */

export function Marks({ conn }: { conn: TerraConnection }) {
  const ids = useLiveKeys(() => conn.state?.marks);
  return (
    <>
      {ids.map((id) => (
        <Mark key={id} id={id} conn={conn} />
      ))}
    </>
  );
}

const HEAVY = "#E5484D";
const LIGHT = "#FF8A3D";
const SAFE = "#7CF2B0";

/**
 * One telegraph or hazard. Warnings fill up as the attack approaches; hazards
 * (pools, beams) glow steadily in the floor's torch colour and follow the
 * server (a beam turns with its boss). Every shape matches sim.ts playersIn.
 */
function Mark({ id, conn }: { id: string; conn: TerraConnection }) {
  const first = conn.state?.marks.get(id);
  const born = useRef(performance.now() - (first ? (first.duration - first.left) * 1000 : 0));
  const group = useRef<THREE.Group>(null);
  const fill = useRef<THREE.Mesh>(null);
  const fillMat = useRef<THREE.MeshBasicMaterial>(null);
  const edge = useRef<THREE.MeshBasicMaterial>(null);
  const floor = conn.state?.floor ?? 1;
  const hazardColor = useMemo(() => bandOf(floor).theme.torch, [floor]);
  const arena = useMemo(() => arenaFor(floor), [floor]);
  useFrame(() => {
    const live = conn.state?.marks.get(id);
    if (!first || !group.current) return;
    const now = performance.now();
    const k = Math.min(1, (now - born.current) / 1000 / Math.max(0.05, first.duration));
    const pulse = Math.sin(now / 60);
    if (live && first.hazard) {
      group.current.position.set(live.x, group.current.position.y, live.z);
      if (first.shape === "line") group.current.rotation.y = live.angle;
    }
    if (first.hazard) {
      if (fillMat.current) fillMat.current.opacity = (first.shape === "line" ? 0.55 : 0.3) + Math.sin(now / 180) * 0.08;
      if (edge.current) edge.current.opacity = 0.6 + Math.sin(now / 140) * 0.2;
      return;
    }
    switch (first.shape) {
      case "circle":
      case "cone":
        fill.current?.scale.setScalar(Math.max(0.001, k));
        break;
      case "line":
        if (fill.current) {
          fill.current.scale.y = Math.max(0.001, k);
          fill.current.position.z = (first.len * k) / 2;
        }
        break;
      case "ring":
      case "room":
        if (fillMat.current) fillMat.current.opacity = (first.shape === "room" ? 0.05 : 0.08) + k * 0.25;
        break;
      case "safe":
        if (fillMat.current) fillMat.current.opacity = 0.18 + Math.sin(now / 200) * 0.08;
        break;
    }
    if (edge.current) edge.current.opacity = 0.55 + pulse * 0.25;
  });
  if (!first) return null;
  const color = first.hazard ? hazardColor : first.heavy ? HEAVY : LIGHT;
  const flat: [number, number, number] = [-Math.PI / 2, 0, 0];

  if (first.shape === "line") {
    // A strip along the attack's line, filling from the attacker outward (a beam: solid and glowing).
    return (
      <group ref={group} position={[first.x, first.hazard ? 0.07 : 0.04, first.z]} rotation={[0, first.angle, 0]}>
        <mesh position={[0, 0, first.len / 2]} rotation={flat}>
          <planeGeometry args={[first.width, first.len]} />
          <meshBasicMaterial ref={edge} color={color} transparent opacity={0.3} depthWrite={false} />
        </mesh>
        {first.hazard ? (
          <mesh position={[0, 0.5, first.len / 2]} rotation={flat}>
            <planeGeometry args={[first.width * 0.45, first.len]} />
            <meshBasicMaterial
              ref={fillMat}
              color="#FFF3D6"
              transparent
              opacity={0.5}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        ) : (
          <mesh ref={fill} rotation={flat}>
            <planeGeometry args={[first.width, first.len]} />
            <meshBasicMaterial color={color} transparent opacity={0.3} depthWrite={false} />
          </mesh>
        )}
      </group>
    );
  }
  if (first.shape === "cone") {
    // circleGeometry's angle runs from +X towards -Z once laid flat; the sim's 0 points along +Z.
    const start = first.angle - Math.PI / 2 - first.arc / 2;
    return (
      <group ref={group} position={[first.x, 0.045, first.z]} rotation={flat}>
        <mesh>
          <circleGeometry args={[first.r, 40, start, first.arc]} />
          <meshBasicMaterial ref={edge} color={color} transparent opacity={0.35} depthWrite={false} />
        </mesh>
        <mesh ref={fill}>
          <circleGeometry args={[first.r, 40, start, first.arc]} />
          <meshBasicMaterial color={color} transparent opacity={0.3} depthWrite={false} />
        </mesh>
      </group>
    );
  }
  if (first.shape === "ring") {
    return (
      <group ref={group} position={[first.x, 0.045, first.z]} rotation={flat}>
        <mesh>
          <ringGeometry args={[first.inner - 0.09, first.inner, 56]} />
          <meshBasicMaterial ref={edge} color={color} transparent opacity={0.8} depthWrite={false} />
        </mesh>
        <mesh>
          <ringGeometry args={[first.inner, first.r, 56]} />
          <meshBasicMaterial ref={fillMat} color={color} transparent opacity={0.1} depthWrite={false} />
        </mesh>
      </group>
    );
  }
  if (first.shape === "room") {
    // The whole floor is about to be hit (only the safe circles are spared).
    return (
      <group ref={group} position={[0, 0.03, 0]} rotation={flat}>
        <mesh>
          <planeGeometry args={[arena.halfW * 2 + 1, arena.halfD * 2 + 1]} />
          <meshBasicMaterial ref={fillMat} color={HEAVY} transparent opacity={0.08} depthWrite={false} />
        </mesh>
      </group>
    );
  }
  if (first.shape === "safe") {
    return (
      <group ref={group} position={[first.x, 0.06, first.z]} rotation={flat}>
        <mesh>
          <ringGeometry args={[first.r - 0.14, first.r, 48]} />
          <meshBasicMaterial ref={edge} color={SAFE} transparent opacity={0.9} depthWrite={false} />
        </mesh>
        <mesh>
          <circleGeometry args={[first.r - 0.14, 48]} />
          <meshBasicMaterial ref={fillMat} color={SAFE} transparent opacity={0.2} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      </group>
    );
  }
  // Circle: a warning that fills up, or a pool that lingers.
  return (
    <group ref={group} position={[first.x, first.hazard ? 0.035 : 0.04, first.z]} rotation={flat}>
      <mesh>
        <ringGeometry args={[first.r - 0.09, first.r, 48]} />
        <meshBasicMaterial ref={edge} color={color} transparent opacity={0.8} depthWrite={false} />
      </mesh>
      <mesh ref={fill}>
        <circleGeometry args={[first.r, 48]} />
        <meshBasicMaterial ref={fillMat} color={color} transparent opacity={0.28} depthWrite={false} />
      </mesh>
    </group>
  );
}

/* ---------- Snare traps (Merchant) ---------- */

export function Traps({ conn }: { conn: TerraConnection }) {
  const ids = useLiveKeys(() => conn.state?.traps);
  return (
    <>
      {ids.map((id) => {
        const t = conn.state?.traps.get(id);
        return t ? <TrapRing key={id} x={t.x} z={t.z} r={t.r} /> : null;
      })}
    </>
  );
}

function TrapRing({ x, z, r }: { x: number; z: number; r: number }) {
  const ring = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => {
    if (ring.current) ring.current.rotation.z += dt * 1.2;
  });
  return (
    <group position={[x, 0.05, z]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh ref={ring}>
        <ringGeometry args={[r * 0.75, r, 6]} />
        <meshBasicMaterial color="#7CF2B0" transparent opacity={0.7} depthWrite={false} />
      </mesh>
      <mesh>
        <circleGeometry args={[r * 0.75, 24]} />
        <meshBasicMaterial color="#7CF2B0" transparent opacity={0.12} depthWrite={false} />
      </mesh>
    </group>
  );
}

/* ---------- Reward chests ---------- */

export function Chests({ conn, gltf }: { conn: TerraConnection; gltf: GLTF }) {
  const ids = useLiveKeys(() => conn.state?.chests);
  return (
    <>
      {ids.map((id) => (
        <Chest key={id} id={id} conn={conn} gltf={gltf} />
      ))}
    </>
  );
}

function Chest({ id, conn, gltf }: { id: string; conn: TerraConnection; gltf: GLTF }) {
  const first = conn.state?.chests.get(id);
  const model = useMemo(() => {
    const src = gltf.scene.getObjectByName(first?.gold ? "chest_gold" : "chest");
    return src ? src.clone() : null;
  }, [gltf, first?.gold]);
  const group = useRef<THREE.Group>(null);
  const glow = useRef<THREE.MeshBasicMaterial>(null);
  const born = useRef(performance.now());
  useFrame(({ clock }) => {
    const c = conn.state?.chests.get(id);
    const g = group.current;
    if (!c || !g) return;
    // Rises out of the floor, then bobs gently until opened.
    const age = (performance.now() - born.current) / 1000;
    g.position.y = Math.min(0, -0.8 + age * 1.6);
    if (glow.current)
      glow.current.opacity = c.opened ? Math.max(0, glow.current.opacity - 0.02) : 0.35 + Math.sin(clock.elapsedTime * 3) * 0.15;
    g.scale.setScalar(c.opened ? Math.max(0.6, g.scale.x - 0.01) : 1);
  });
  if (!first || !model) return null;
  return (
    <group position={[first.x, 0, first.z]}>
      <group ref={group}>
        <primitive object={model} scale={DUNGEON_SCALE} />
      </group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <circleGeometry args={[1.5, 32]} />
        <meshBasicMaterial ref={glow} color="#E8C46A" transparent opacity={0.35} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </group>
  );
}

/* ---------- Guard and ward around Legends ---------- */

export function Shields({ conn, body }: { conn: TerraConnection; body: RefObject<THREE.Group | null> }) {
  const guard = useRef<THREE.Mesh>(null);
  const ward = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const me = conn.me;
    const b = body.current;
    if (!b) return;
    if (guard.current) {
      guard.current.visible = Boolean(me?.guarding);
      guard.current.position.set(b.position.x, 0.06, b.position.z);
      guard.current.rotation.z = clock.elapsedTime * 2;
    }
    if (ward.current) {
      ward.current.visible = Boolean(me?.warded);
      ward.current.position.set(b.position.x, 0.95 + ((b.userData.lift as number) ?? 0), b.position.z);
    }
  });
  return (
    <>
      <mesh ref={guard} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.7, 0.85, 6]} />
        <meshBasicMaterial color="#E8C46A" transparent opacity={0.8} depthWrite={false} />
      </mesh>
      <mesh ref={ward} visible={false}>
        <sphereGeometry args={[0.95, 20, 14]} />
        <meshBasicMaterial color="#A98BFF" transparent opacity={0.22} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </>
  );
}

/* ---------- Melee swing arcs ---------- */

export interface SwingFx {
  /** Show a swing arc at a Legend: position, facing, reach and arc width. */
  show: (x: number, z: number, angle: number, range: number, arc: number) => void;
}

export function SwingArcs({ api }: { api: RefObject<SwingFx | null> }) {
  const mesh = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const shownAt = useRef(-Infinity);
  const [geo, setGeo] = useState(() => new THREE.RingGeometry(0.4, 2.3, 24, 1, -Math.PI / 2, Math.PI));
  useEffect(() => {
    api.current = {
      show: (x, z, angle, range, arc) => {
        const m = mesh.current;
        if (!m) return;
        setGeo((g) => {
          const p = (g as THREE.RingGeometry).parameters;
          if (Math.abs(p.outerRadius - range) < 0.01 && Math.abs(p.thetaLength - arc) < 0.01) return g;
          g.dispose();
          return new THREE.RingGeometry(0.4, range, 24, 1, Math.PI / 2 - arc / 2, arc);
        });
        m.position.set(x, 0.5, z);
        m.rotation.set(-Math.PI / 2, 0, angle - Math.PI / 2);
        shownAt.current = performance.now();
      },
    };
    return () => {
      api.current = null;
    };
  }, [api]);
  useFrame(() => {
    const k = 1 - (performance.now() - shownAt.current) / 180;
    if (mesh.current) mesh.current.visible = k > 0;
    if (mat.current) mat.current.opacity = Math.max(0, k) * 0.35;
  });
  return (
    <mesh ref={mesh} geometry={geo} visible={false}>
      <meshBasicMaterial
        ref={mat}
        color="#FFF3D6"
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}

export function meleeShape(attackId: string, classId: string) {
  if (!isClassId(classId)) return null;
  const basic = BASIC_ATTACKS[classId];
  if (basic.id === attackId && basic.shape.kind === "melee") return basic.shape;
  if (attackId === "rising-slash") return { kind: "melee" as const, range: 3, arc: Math.PI };
  return null;
}

/* ---------- Floating numbers (damage, loot, heals): a DOM layer over the canvas ---------- */

export interface FloatApi {
  add: (text: string, x: number, y: number, z: number, kind: "dmg" | "crit" | "hurt" | "loot" | "heal") => void;
}

export function FloatingText({ layer, api }: { layer: RefObject<HTMLDivElement | null>; api: RefObject<FloatApi | null> }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const items = useRef<Array<{ el: HTMLDivElement; x: number; y: number; z: number; born: number; drift: number }>>([]);
  const v = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => {
    api.current = {
      add: (text, x, y, z, kind) => {
        const root = layer.current;
        if (!root) return;
        // Keep it light on phones: at most 40 numbers on screen.
        if (items.current.length > 40) items.current.shift()?.el.remove();
        const el = document.createElement("div");
        el.className = `float-num float-${kind}`;
        el.textContent = text;
        root.appendChild(el);
        items.current.push({ el, x, y, z, born: performance.now(), drift: (Math.random() - 0.5) * 0.6 });
      },
    };
    return () => {
      api.current = null;
      items.current.forEach((i) => i.el.remove());
      items.current = [];
    };
  }, [api, layer]);
  useFrame(() => {
    const now = performance.now();
    items.current = items.current.filter((it) => {
      const t = (now - it.born) / 1000;
      if (t > 0.95) {
        it.el.remove();
        return false;
      }
      v.set(it.x + it.drift * t, it.y + t * 1.3, it.z).project(camera);
      const sx = (v.x * 0.5 + 0.5) * size.width;
      const sy = (-v.y * 0.5 + 0.5) * size.height;
      it.el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%) scale(${t < 0.1 ? 0.6 + t * 4 : 1})`;
      it.el.style.opacity = String(t > 0.6 ? 1 - (t - 0.6) / 0.35 : 1);
      return true;
    });
  });
  return null;
}
