"use client";

// Live capital invaders and hired Denizens are drawn from server-synchronised
// Colyseus state. Clicking an invader asks the server to validate range and hit.
// The renderer does not own damage, loot, lifetime, or player-vs-player combat.
import { useEffect, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { DEFAULT_APPEARANCE, aetheriaTown, apprenticeRankName, apprenticeStrikeOf, type InvasionVisual } from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";
import { Creature } from "../wilds/Creature";
import { LegendAvatar } from "../avatar/LegendAvatar";
import { NamePlate } from "../three/NamePlate";


export function CapitalInvasionScene({ hub }: { hub: HubConnection }) {
  const [mobIds, setMobIds] = useState<string[]>([]);
  const [raidActive, setRaidActive] = useState(false);
  const [guardIds, setGuardIds] = useState<string[]>([]);
  const [hits, setHits] = useState<Array<InvasionVisual & { at: number; key: number }>>([]);
  const next = useRef(0);
  const prev = useRef({ mobs: "", guards: "" });
  useEffect(() => {
    hub.invasionFx = (event) => {
      setHits((h) => [...h.slice(-15), { ...event, at: performance.now(), key: ++next.current }]);
    };
    return () => { hub.invasionFx = null; };
  }, [hub]);
  useFrame(() => {
    const view = hub.invasionView();
    const active = view.endsAt > Date.now() && view.invaders.length > 0;
    setRaidActive((was) => was === active ? was : active);
    const mobs = view.invaders.map((m) => m.id).join("|");
    const guards = view.guards.map((g) => g.id).join("|");
    if (mobs !== prev.current.mobs) { prev.current.mobs = mobs; setMobIds(view.invaders.map((m) => m.id)); }
    if (guards !== prev.current.guards) { prev.current.guards = guards; setGuardIds(view.guards.map((g) => g.id)); }
    if (hits.length && hits.some((h) => performance.now() - h.at > 650)) setHits((h) => h.filter((e) => performance.now() - e.at < 650));
  });
  return <>
    {mobIds.map((id) => <Invader3D key={id} hub={hub} id={id} />)}
    {guardIds.map((id) => <Guard3D key={id} hub={hub} id={id} />)}
    {raidActive && <Seraphina3D hub={hub} />}
    {hits.map((h) => <InvasionImpact key={h.key} event={h} />)}
  </>;
}

function Invader3D({ hub, id }: { hub: HubConnection; id: string }) {
  const first = hub.invasionView().invaders.find((m) => m.id === id);
  const group = useRef<THREE.Group>(null);
  const fill = useRef<THREE.Mesh>(null);
  const [anim, setAnim] = useState<"idle" | "walk" | "attack">("walk");
  const [hurtKey, setHurtKey] = useState(0);
  const oldHp = useRef(first?.hp ?? 0);
  useFrame((_, dt) => {
    const next = hub.invasionView().invaders.find((m) => m.id === id);
    if (!group.current || !next) return;
    group.current.position.x += (next.x - group.current.position.x) * Math.min(1, dt * 12);
    group.current.position.z += (next.z - group.current.position.z) * Math.min(1, dt * 12);
    if (fill.current) {
      const ratio = Math.max(0.001, next.hp / Math.max(1, next.maxHp));
      fill.current.scale.x = ratio;
      fill.current.position.x = -(1 - ratio) * 0.42;
    }
    if (next.hp < oldHp.current) { setHurtKey((i) => i + 1); setAnim("attack"); }
    else if (next.anim !== "hit" && anim !== "walk") setAnim("walk");
    oldHp.current = next.hp;
  });
  if (!first) return null;
  const look = { scale: 1.35, tint: "#CE567C", glow: "#E54B6A", opacity: 1 };
  const attack = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6) return;
    e.stopPropagation();
    void hub.strikeInvader(id);
  };
  return <group ref={group} position={[first.x, 0, first.z]} onClick={attack}>
    <Creature name="slime" look={look} anim={anim} hurtKey={hurtKey} />
    <mesh position={[0, 0.85, 0]} onClick={attack}>
      <cylinderGeometry args={[0.8, 0.8, 1.6, 10]} />
      <meshBasicMaterial visible={false} />
    </mesh>
    <group position={[0, 2.15, 0]}>
      <mesh>
        <planeGeometry args={[0.9, 0.12]} />
        <meshBasicMaterial color="#321724" depthTest={false} />
      </mesh>
      <mesh ref={fill} position={[0, 0, 0.012]}>
        <planeGeometry args={[0.84, 0.085]} />
        <meshBasicMaterial color="#E56D7A" depthTest={false} />
      </mesh>
    </group>
    <NamePlate title="INVADER" subtitle={`Wave · ${apprenticeRankName(first.rank)}`} position={[0, 2.38, 0]} height={0.34} near={[1, 2]} far={[20, 30]} color="#FF868A" />
  </group>;
}

function Guard3D({ hub, id }: { hub: HubConnection; id: string }) {
  const first = hub.invasionView().guards.find((g) => g.id === id);
  const body = useRef<THREE.Group>(null);
  const [anim, setAnim] = useState<"walk" | "idle">("idle");
  const [social, setSocial] = useState("");
  const [displayName, setDisplayName] = useState(first?.name ?? "");
  const [swing, setSwing] = useState<{ name: "slash" | "thrust" | "spin" | "leap" | "cast" | "magicShoot" | "magicRaise" | "shoot" | "luckyShot"; key: number } | null>(null);
  const lastSwing = useRef(0);
  useFrame((_, dt) => {
    const g = hub.invasionView().guards.find((o) => o.id === id);
    const mesh = body.current;
    if (!g || !mesh) return;
    if (g.socialLine !== social) setSocial(g.socialLine);
    if (g.name !== displayName) setDisplayName(g.name);
    const s = Math.min(1, dt * 10);
    const dx = g.x - mesh.position.x, dz = g.z - mesh.position.z;
    if (dx * dx + dz * dz > 200) mesh.position.set(g.x, 0, g.z);
    else { mesh.position.x += dx * s; mesh.position.z += dz * s; }
    const struck = hub.guardStrikeAt.get(id) ?? 0;
    if (struck > lastSwing.current) {
      lastSwing.current = struck;
      setSwing(c => ({ name: apprenticeStrikeOf(g.trainer, g.rank, (c?.key ?? 0) + 1), key: (c?.key ?? 0) + 1 }));
    }
    let rotation = g.rotY - mesh.rotation.y;
    rotation = Math.atan2(Math.sin(rotation), Math.cos(rotation));
    mesh.rotation.y += rotation * Math.min(1, dt * 9);
    const move = g.gait || Math.hypot(dx, dz) > 0.12 ? "walk" : "idle";
    if (move !== anim) setAnim(move);
  });
  if (!first) return null;
  return <group ref={body} position={[first.x, 0, first.z]} rotation={[0, first.rotY, 0]}>
    <LegendAvatar recipe={DEFAULT_APPEARANCE} classId={gClass(first.trainer)} animation={anim}
      oneShot={swing} weaponDrawn />
    <NamePlate title={displayName} subtitle={social || `Hired Denizen · ${apprenticeRankName(first.rank)}`}
      position={[0, 2.06, 0]} height={0.4} near={[1, 2]} far={[24, 32]} color="#A2C8FF"/>
  </group>;
}

const gClass = (trainer: "kaelan" | "thalorin" | "rorik") =>
  trainer === "thalorin" ? "mage" : trainer === "rorik" ? "merchant" : "swordsman";

/** Seraphina fights from the Archer's Lodge; the common NPC roster has no
 * selectable Archer Lodge dialogue actor yet. Her shots are confirmed by the server. */
function Seraphina3D({ hub }: { hub: HubConnection }) {
  const lodge = aetheriaTown().landmarks.find((spot) => spot.id === "archers-lodge");
  const [shot, setShot] = useState<{ name: "cast"; key: number } | null>(null);
  const [anim, setAnim] = useState<"idle" | "walk">("idle");
  const group = useRef<THREE.Group>(null);
  const last = useRef(0);
  useFrame((_, dt) => {
    const at = hub.npcStrikeAt.get("seraphina") ?? 0;
    if (at > last.current) { last.current = at; setShot((current) => ({ name: "cast", key: (current?.key ?? 0) + 1 })); }
    const defender = hub.invasionView().defenders.find(d => d.id === "seraphina");
    if (!defender || !group.current) return;
    const k = 1 - Math.exp(-Math.min(dt, .1) * 10);
    group.current.position.x += (defender.x - group.current.position.x) * k;
    group.current.position.z += (defender.z - group.current.position.z) * k;
    const angle = Math.atan2(Math.sin(defender.rotY - group.current.rotation.y), Math.cos(defender.rotY - group.current.rotation.y));
    group.current.rotation.y += angle * k;
    setAnim(defender.gait ? "walk" : "idle");
  });
  if (!lodge) return null;
  // Archer bow animation assets aren't available yet: Merchant crossbow is a temporary visual.
  return <group ref={group} position={[lodge.x + 1.9, 0, lodge.z + 1.2]}>
    <LegendAvatar recipe={DEFAULT_APPEARANCE} classId="merchant" weaponDrawn
      animation={anim} oneShot={shot} />
    <NamePlate title="Elemental Sovereign Seraphina" subtitle="Archer's Lodge · Capital Defender"
      position={[0, 2.1, 0]} height={0.43} near={[1.2, 2]} far={[30, 40]} color="#E9D5FF"/>
  </group>;
}

function InvasionImpact({ event }: { event: InvasionVisual & { at: number } }) {
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!group.current) return;
    const t = Math.min(1, (performance.now() - event.at) / 650);
    group.current.scale.setScalar(0.3 + t * 2);
    group.current.visible = t < 1;
  });
  return <group ref={group} position={[event.x, 1.05, event.z]}>
    <mesh>
      <sphereGeometry args={[0.38, 10, 9]} />
      <meshBasicMaterial transparent opacity={event.kind === "fall" ? 0.55 : 0.4}
        color={("denizen" in event && event.denizen) ? "#B6C8FF" : event.kind === "invaderHit" ? "#DD5C60" : "#FFD693"}
        depthWrite={false}/>
    </mesh>
    {"denizen" in event && event.denizen && <pointLight color="#C2A5FF" distance={3} intensity={0.55}/>}
  </group>;
}
