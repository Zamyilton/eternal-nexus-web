"use client";

// Live capital invaders and hired Denizens are drawn from server-synchronised
// Colyseus state. Clicking an invader asks the server to validate range and hit.
// The renderer does not own damage, loot, lifetime, or player-vs-player combat.
import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { CREATURE_META, DEFAULT_APPEARANCE, aetheriaTown, apprenticeRankName, apprenticeStrikeOf, type InvasionVisual } from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";
import { Creature, creatureScale } from "../wilds/Creature";
import { LegendAvatar } from "../avatar/LegendAvatar";
import { NamePlate } from "../three/NamePlate";
import { AuraFlame } from "../avatar/PowerAura";
import { glowTexture } from "../avatar/GrowthFx";
import { MagicCircle } from "../fx/MagicCircle";
import { CIRCLES } from "../fx/spells";


export function CapitalInvasionScene({ hub }: { hub: HubConnection }) {
  const [mobIds, setMobIds] = useState<string[]>([]);
  const [raidActive, setRaidActive] = useState(false);
  const [guardIds, setGuardIds] = useState<string[]>([]);
  const [hits, setHits] = useState<Array<InvasionVisual & { at: number; key: number }>>([]);
  const [falls, setFalls] = useState<Array<{ id: string; x: number; z: number; at: number }>>([]);
  const next = useRef(0);
  const prev = useRef({ mobs: "", guards: "" });
  useEffect(() => {
    hub.invasionFx = (event) => {
      setHits((h) => [...h.slice(-15), { ...event, at: performance.now(), key: ++next.current }]);
      if (event.kind === "fall") setFalls((f) => [...f.slice(-7), { id: event.id, x: event.x, z: event.z, at: performance.now() }]);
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
    if (falls.length && falls.some((f) => performance.now() - f.at > FALL_MS)) setFalls((f) => f.filter((e) => performance.now() - e.at < FALL_MS));
  });
  return <>
    {mobIds.map((id) => <Invader3D key={id} hub={hub} id={id} />)}
    {guardIds.map((id) => <Guard3D key={id} hub={hub} id={id} />)}
    {raidActive && <Seraphina3D hub={hub} />}
    {hits.map((h) => <InvasionImpact key={h.key} event={h} />)}
    {falls.map((f) => <FallenInvader key={`${f.id}:${f.at}`} {...f} />)}
  </>;
}

/* ---------- Invaders: a corrupted horde ---------- */

// Canon's invasions are "hordes of monsters, demons, or invaders". The server
// sends only an id, rank, position and health, so the look is picked here
// from the id: the same invader is the same beast on every screen. Every one
// is corrupted (dark hide, crimson or void glow, a burning aura), climbs out
// of a rift when it arrives and dissolves into embers when it falls.

interface Breed { name: string; scale: number; tint: string; glow: string; aura: string; /** Aura width (body lengths, for four-legged beasts). */ wide?: number }
// "golem" in the model pack is a winged demon; it and the ghost fly.
const BREEDS: Breed[] = [
  { name: "raptor", scale: 0.95, tint: "#4A2E4A", glow: "#FF2D55", aura: "#E5484D" },
  { name: "wolf", scale: 0.8, tint: "#3C3458", glow: "#9F6BFF", aura: "#A98BFF", wide: 1.4 },
  { name: "golem", scale: 0.75, tint: "#4A2E3E", glow: "#FF5A2D", aura: "#FF8A3D" },
  { name: "sporeling", scale: 0.75, tint: "#4C2E5C", glow: "#C64BFF", aura: "#A98BFF" },
  { name: "ghost", scale: 0.85, tint: "#3E3A74", glow: "#7F6BFF", aura: "#A98BFF" },
  { name: "bull", scale: 0.95, tint: "#4A2A32", glow: "#FF2D3E", aura: "#E5484D", wide: 1.6 },
  { name: "slime", scale: 0.6, tint: "#4C2C52", glow: "#FF3D7A", aura: "#E5484D" },
];
/** Corruption: their own colours mostly drowned in the dark tint. */
const CORRUPT = 0.82;
/** Height of a flyer's body above the ground (metres), so its aura burns around it, not under it. */
const liftOf = (breed: Breed, size: number) => (CREATURE_META[breed.name]?.lift ?? 0) * creatureScale(breed.name, size);
const hashOf = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
const breedOf = (id: string) => BREEDS[hashOf(id) % BREEDS.length]!;
/** Higher-rank invaders stand a little taller. */
const sizeOf = (breed: Breed, rank: number) => breed.scale * (1 + Math.min(6, Math.max(0, rank - 1)) * 0.05);

/** Shared looks per breed and size (a new object would rebuild the model). */
const looks = new Map<string, { scale: number; tint: string; glow: string; opacity: number }>();
function lookOf(breed: Breed, size: number) {
  const key = `${breed.name}|${size.toFixed(2)}`;
  let l = looks.get(key);
  if (!l) looks.set(key, (l = { scale: size, tint: breed.tint, glow: breed.glow, opacity: 1 }));
  return l;
}

const RIFT_MS = 900;

function Invader3D({ hub, id }: { hub: HubConnection; id: string }) {
  const first = hub.invasionView().invaders.find((m) => m.id === id);
  const group = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const fill = useRef<THREE.Mesh>(null);
  const [anim, setAnim] = useState<"idle" | "walk" | "attack">("walk");
  const [hurtKey, setHurtKey] = useState(0);
  const flashAt = useRef(-Infinity);
  const oldHp = useRef(first?.hp ?? 0);
  const born = useRef(performance.now());
  const riftForm = useRef(1);
  const riftOpacity = useRef(1);
  const breed = breedOf(id);
  const size = sizeOf(breed, first?.rank ?? 1);
  const look = lookOf(breed, size);
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const next = hub.invasionView().invaders.find((m) => m.id === id);
    const g = group.current;
    if (!g || !next) return;
    const k = Math.min(1, dt * 12);
    const dx = (next.x - g.position.x) * k, dz = (next.z - g.position.z) * k;
    g.position.x += dx;
    g.position.z += dz;
    // Face the way it's going (the server sends no facing for invaders).
    if (body.current && dx * dx + dz * dz > 1e-6) {
      const want = Math.atan2(dx, dz);
      const turn = Math.atan2(Math.sin(want - body.current.rotation.y), Math.cos(want - body.current.rotation.y));
      body.current.rotation.y += turn * Math.min(1, dt * 8);
    }
    // Climbing out of the rift: rises from below the ground while the circle burns, then the circle fades.
    const t = (performance.now() - born.current) / RIFT_MS;
    if (body.current) {
      const rise = Math.min(1, t);
      const ease = 1 - Math.pow(1 - rise, 3);
      body.current.position.y = (ease - 1) * 1.6 * size;
      body.current.scale.setScalar(0.4 + 0.6 * ease);
    }
    riftForm.current = Math.min(1, t * 2.5);
    riftOpacity.current = t < 1 ? 1 : Math.max(0, 1 - (t - 1) * 1.6);
    if (fill.current) {
      const ratio = Math.max(0.001, next.hp / Math.max(1, next.maxHp));
      fill.current.scale.x = ratio;
      fill.current.position.x = -(1 - ratio) * 0.42;
    }
    if (next.hp < oldHp.current) {
      setHurtKey((i) => i + 1);
      flashAt.current = performance.now();
    }
    const want = next.anim === "attack" ? "attack" : next.anim === "walk" ? "walk" : anim === "attack" ? "idle" : anim;
    if (want !== anim) setAnim(want);
    oldHp.current = next.hp;
  });
  if (!first) return null;
  const attack = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6) return;
    e.stopPropagation();
    void hub.strikeInvader(id);
  };
  const top = 1.8 * size + 0.35;
  return <group ref={group} position={[first.x, 0, first.z]} onClick={attack}>
    <MagicCircle style={CIRCLES.hostile} size={2.4 * size} position={[0, 0.05, 0]} form={riftForm} opacity={riftOpacity} />
    <group ref={body}>
      <Creature name={breed.name} look={look} anim={anim} hurtKey={hurtKey} flashAt={flashAt} tintMix={CORRUPT} />
      <group position={[0, liftOf(breed, size) * 0.85, 0]}>
        <AuraFlame color={breed.aura} power={0.55} radius={0.5 * size * (breed.wide ?? 1)} height={1.5 * size} ground={liftOf(breed, size) < 0.2} hot={0.25} />
      </group>
    </group>
    <mesh position={[0, 0.85, 0]} onClick={attack}>
      <cylinderGeometry args={[0.8, 0.8, 1.6, 10]} />
      <meshBasicMaterial visible={false} />
    </mesh>
    <group position={[0, top, 0]}>
      <mesh>
        <planeGeometry args={[0.9, 0.12]} />
        <meshBasicMaterial color="#321724" depthTest={false} />
      </mesh>
      <mesh ref={fill} position={[0, 0, 0.012]}>
        <planeGeometry args={[0.84, 0.085]} />
        <meshBasicMaterial color="#E56D7A" depthTest={false} />
      </mesh>
    </group>
    <NamePlate title="INVADER" subtitle={`Wave · ${apprenticeRankName(first.rank)}`} position={[0, top + 0.23, 0]} height={0.34} near={[1, 2]} far={[20, 30]} color="#FF868A" />
  </group>;
}

const FALL_MS = 1900;

/** A fallen invader: its death clip, then it sinks and burns away into rising embers. */
function FallenInvader({ id, x, z, at }: { id: string; x: number; z: number; at: number }) {
  const breed = breedOf(id);
  const size = breed.scale;
  const look = lookOf(breed, size);
  const body = useRef<THREE.Group>(null);
  const power = useRef(0.9);
  const burst = useRef<THREE.Mesh>(null);
  const burstMat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    const t = (performance.now() - at) / FALL_MS;
    if (body.current) {
      // Falls (0–45 %), then sinks into the ground.
      const sink = Math.max(0, (t - 0.45) / 0.55);
      body.current.position.y = -sink * sink * 1.4 * size;
    }
    power.current = Math.max(0, 0.9 - t * 0.9);
    if (burst.current && burstMat.current) {
      const b = Math.min(1, t * 3);
      burst.current.scale.setScalar(0.3 + b * 2.4 * size);
      burstMat.current.opacity = (1 - b) * 0.9;
      burst.current.visible = b < 1;
    }
  });
  return <group position={[x, 0, z]}>
    <group ref={body}>
      <Creature name={breed.name} look={look} anim="dead" tintMix={CORRUPT} />
    </group>
    <DyingFlame color={breed.aura} power={power} size={size} />
    <mesh ref={burst} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]}>
      <ringGeometry args={[0.55, 0.62, 40]} />
      <meshBasicMaterial ref={burstMat} color={breed.glow} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
    </mesh>
  </group>;
}

/** The corruption leaving the body: the aura flares and burns out. */
function DyingFlame({ color, power, size }: { color: string; power: { current: number }; size: number }) {
  const [p, setP] = useState(power.current);
  useFrame(() => {
    // Step in coarse notches so React re-renders a handful of times, not every frame.
    const notch = Math.round(power.current * 10) / 10;
    if (notch !== p) setP(notch);
  });
  return <AuraFlame color={color} power={p} output={Math.min(1, p * 1.4)} radius={0.5 * size} height={2.2 * size} ground={false} hot={0.6} />;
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

/** A hit lands: a hot flash, a star of light and a ring snapping outward (the glow pass makes them bloom). */
function InvasionImpact({ event }: { event: InvasionVisual & { at: number } }) {
  const flash = useRef<THREE.Mesh>(null);
  const star = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const spin = useMemo(() => Math.random() * Math.PI, []);
  const color = ("denizen" in event && event.denizen) ? "#B6A5FF" : event.kind === "invaderHit" ? "#FF5A5E" : "#FFD27A";
  const big = "damage" in event && event.damage >= 120;
  useFrame(({ camera }) => {
    const t = Math.min(1, (performance.now() - event.at) / 420);
    const fade = 1 - t;
    if (flash.current) {
      flash.current.scale.setScalar((0.25 + t * 0.6) * (big ? 1.4 : 1));
      (flash.current.material as THREE.MeshBasicMaterial).opacity = fade * fade;
      flash.current.quaternion.copy(camera.quaternion);
    }
    if (star.current) {
      star.current.scale.set((0.5 + t * 1.6) * (big ? 1.5 : 1), (0.18 + t * 0.2) * fade, 1);
      (star.current.material as THREE.MeshBasicMaterial).opacity = fade;
      star.current.quaternion.copy(camera.quaternion);
      star.current.rotateZ(spin);
    }
    if (ring.current) {
      ring.current.scale.setScalar(0.3 + t * (big ? 2.6 : 1.8));
      (ring.current.material as THREE.MeshBasicMaterial).opacity = fade * 0.8;
    }
  });
  if (event.kind === "fall") return null;
  return <group position={[event.x, 1.0, event.z]}>
    <mesh ref={flash} geometry={IMPACT_QUAD} renderOrder={6}>
      <meshBasicMaterial map={glowTexture()} color={"#FFFFFF"} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
    </mesh>
    <mesh ref={star} geometry={IMPACT_QUAD} renderOrder={6}>
      <meshBasicMaterial map={glowTexture()} color={color} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
    </mesh>
    <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.95, 0]} renderOrder={5}>
      <ringGeometry args={[0.42, 0.5, 36]} />
      <meshBasicMaterial color={color} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
    </mesh>
  </group>;
}

const IMPACT_QUAD = new THREE.PlaneGeometry(1.4, 1.4);
