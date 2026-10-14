"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { DEFAULT_APPEARANCE, isWalkable, type AppearanceRecipe, type TownLayout } from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";
import { LegendAvatar } from "../avatar/LegendAvatar";
import { NamePlate } from "../three/NamePlate";
import { Creature } from "../wilds/Creature";
import { useQuality } from "../fx/quality";

// Minor, non-combat town inhabitants. They're intentionally not server
// combatants: quest payouts go through the existing server-owned daily
// missions, not a clickable client-side Nexium grant.
const PUBLIC_PLACES = ["inn", "market", "library", "church", "smithy", "mage-tower", "guild", "barracks"] as const;
type Point = { x: number; z: number };
type Door = Point & { id: string; title: string };
const CIVILIANS = [
  "Mara the Courier", "Bren the Baker", "Edda the Weaver", "Hollis the Potter",
  "Kira the Scholar", "Orin the Fisher", "Tessa the Florist", "Venn the Mason",
  "Nella the Seamstress", "Darin the Porter", "Lora the Herbalist", "Perrin the Scribe",
  "Rhea the Cook", "Dove the Apprentice",
];
const CHICKEN = "#F1E3C2";
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const rand01 = (n: number) => (Math.sin(n * 91.723 + 17.63) * 43758.5453) % 1;
const rand = (n: number) => Math.abs(rand01(n));

/** Only established public institutions, never a Legend-owned home/plot. The
 * doorway is placed on walkable ground outside the building's own collider.
 */
export function capitalPublicDoors(layout: TownLayout): Door[] {
  const result: Door[] = [];
  for (const id of PUBLIC_PLACES) {
    const spot = layout.landmarks.find((l) => l.id === id);
    if (!spot) continue;
    const building = layout.blockers.find((b) => Math.hypot(b.x - spot.x, b.z - spot.z) < 0.05 && b.h > 0);
    if (!building) continue;
    const npc = layout.npcs.find((n) => dist(n, spot) < building.r + 3);
    const toward = npc ? Math.atan2(npc.x - spot.x, npc.z - spot.z) : Math.atan2(-spot.x, -spot.z);
    const angles = [0, 0.25, -0.25, 0.5, -0.5, 0.85, -0.85, 1.5, -1.5, Math.PI];
    let door: Door | null = null;
    for (const extra of [0.85, 1.25, 1.8, 2.4]) {
      for (const angle of angles) {
        const a = toward + angle;
        const test = { x: spot.x + Math.sin(a) * (building.r + extra),
          z: spot.z + Math.cos(a) * (building.r + extra) };
        if (isWalkable(layout, test.x, test.z, 0.3)) {
          door = { ...test, id, title: spot.name }; break;
        }
      }
      if (door) break;
    }
    if (door) result.push(door);
  }
  return result;
}

const WALK_GRID = 2;
const grid = (n: number) => Math.round(n / WALK_GRID);
const key = (x: number, z: number) => `${x}:${z}`;
/** Small A* around town obstacles. Plans at destination changes, never per
 * frame. Diagonals cannot cut through building corners. Failed paths simply
 * leave the NPC at their current safe spot instead of clipping through walls.
 */
export function civicRoute(layout: TownLayout, from: Point, to: Point): Point[] {
  const free = (x: number, z: number) => isWalkable(layout, x * WALK_GRID, z * WALK_GRID, 0.24);
  const start = [grid(from.x), grid(from.z)] as const;
  const goal = [grid(to.x), grid(to.z)] as const;
  const pending: Array<{ x: number; z: number; g: number; f: number }> = [{ x: start[0], z: start[1], g: 0, f: 0 }];
  const visited = new Set<string>();
  const parents = new Map<string, string>();
  const costs = new Map<string, number>([[key(...start), 0]]);
  let final = "";
  let iterations = 0;
  while (pending.length && iterations++ < 3500) {
    pending.sort((a, b) => a.f - b.f);
    const at = pending.shift()!;
    const here = key(at.x, at.z);
    if (visited.has(here)) continue;
    visited.add(here);
    if (at.x === goal[0] && at.z === goal[1]) { final = here; break; }
    for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
      if (!dx && !dz) continue;
      const x = at.x + dx, z = at.z + dz;
      if (!free(x, z) || (dx && dz && (!free(at.x + dx, at.z) || !free(at.x, at.z + dz)))) continue;
      const k = key(x, z);
      if (visited.has(k)) continue;
      const g = at.g + Math.hypot(dx, dz);
      if (g >= (costs.get(k) ?? Infinity)) continue;
      costs.set(k, g); parents.set(k, here);
      pending.push({ x, z, g, f: g + Math.hypot(goal[0] - x, goal[1] - z) });
    }
  }
  if (!final) return [];
  const path: Point[] = [];
  while (final !== key(...start)) {
    const [x, z] = final.split(":").map(Number);
    path.push({ x: x! * WALK_GRID, z: z! * WALK_GRID });
    final = parents.get(final) ?? "";
    if (!final) return [];
  }
  path.reverse();
  // Exact destination is already validated by capitalPublicDoors().
  if (isWalkable(layout, to.x, to.z, 0.24)) path.push(to);
  return path;
}

export function CapitalLife({ layout, player, hub, onQuest }: {
  layout: TownLayout;
  player: RefObject<THREE.Group | null>;
  hub: HubConnection | null;
  onQuest: () => void;
}) {
  const q = useQuality();
  const doors = useMemo(() => capitalPublicDoors(layout), [layout]);
  const [raid, setRaid] = useState(false);
  const raidRef = useRef(false);
  const nextRaidPoll = useRef(0);
  useFrame(({ clock }) => {
    if (clock.elapsedTime < nextRaidPoll.current) return;
    nextRaidPoll.current = clock.elapsedTime + 0.6;
    const active = Boolean(hub && hub.invasionView().endsAt > Date.now());
    if (raidRef.current !== active) { raidRef.current = active; setRaid(active); }
  });
  const size = q.level === "low" ? 5 : q.level === "medium" ? 9 : 13;
  return (
    <>
      {doors.length >= 2 && CIVILIANS.slice(0, size).map((name, i) =>
        <TownWanderer key={name} i={i} name={name} layout={layout} doors={doors}
          player={player} raid={raid} onQuest={onQuest} />)}
      <TownWildlife layout={layout} player={player} raid={raid} low={q.level === "low"} />
    </>
  );
}

function TownWanderer({ i, name, layout, doors, player, raid, onQuest }: {
  i: number; name: string; layout: TownLayout; doors: Door[];
  player: RefObject<THREE.Group | null>; raid: boolean; onQuest: () => void;
}) {
  const body = useRef<THREE.Group>(null);
  const [anim, setAnim] = useState<"idle" | "walk" | "run">("idle");
  const appearance = useMemo<AppearanceRecipe>(() => ({
    ...DEFAULT_APPEARANCE, hs: i % 5, sk: (i * 3) % 8,
    hc: (i * 2) % 8, of: i % 4, oc: (i * 2 + 3) % 15,
  }), [i]);
  const state = useRef({
    index: i % Math.max(1, doors.length), path: [] as Point[], next: 0,
    indoorsUntil: 0, hide: false, fleeing: false,
    seed: i * 31 + 1, nextDecision: 0,
  });
  const start = doors[state.current.index]!;
  const lastRaid = useRef(false);
  useFrame(({ clock }, rawDt) => {
    const g = body.current;
    if (!g) return;
    const brain = state.current, dt = Math.min(rawDt, 0.09);
    const now = clock.elapsedTime;
    if (lastRaid.current !== raid) {
      lastRaid.current = raid;
      brain.path = []; brain.next = 0;
      brain.fleeing = raid;
      brain.indoorsUntil = raid ? Infinity : now + 2 + rand(brain.seed++) * 7;
      if (raid && brain.hide) { g.visible = false; return; }
    }
    if (brain.hide) {
      g.visible = false;
      if (raid || now < brain.indoorsUntil) return;
      brain.hide = false;
      const door = doors[brain.index]!;
      g.position.set(door.x, 0, door.z);
    }
    g.visible = true;
    const me = player.current;
    const nearMe = me && dist(g.position, me.position) < 45;
    // On raids civilians run to the closest public shelter, never a player home.
    if (raid && !brain.path.length && !brain.hide) {
      const shelter = [...doors].sort((a, b) => dist(a, g.position) - dist(b, g.position))[0]!;
      brain.index = doors.indexOf(shelter);
      brain.path = civicRoute(layout, g.position, shelter);
      brain.next = 0;
    }
    if (!raid && brain.path.length === 0 && now >= brain.nextDecision) {
      const candidate = (brain.index + 1 + Math.floor(rand(brain.seed++) * (doors.length - 1))) % doors.length;
      const path = civicRoute(layout, g.position, doors[candidate]!);
      if (path.length) { brain.index = candidate; brain.path = path; brain.next = 0; }
      brain.nextDecision = now + 4 + rand(brain.seed++) * 6;
    }
    const point = brain.path[brain.next];
    if (point) {
      const distance = dist(point, g.position);
      if (distance <= 0.24) {
        brain.next++;
        if (brain.next >= brain.path.length) {
          brain.path = []; brain.next = 0;
          brain.hide = true;
          brain.indoorsUntil = raid ? Infinity : now + 9 + rand(brain.seed++) * 16;
          g.visible = false;
        }
      } else {
        const pace = raid ? 4.2 : 1.65;
        const step = Math.min(distance, pace * dt);
        const dx = (point.x - g.position.x) / distance;
        const dz = (point.z - g.position.z) / distance;
        const nx = g.position.x + dx * step, nz = g.position.z + dz * step;
        if (isWalkable(layout, nx, nz, 0.22)) {
          g.position.x = nx; g.position.z = nz;
          const targetYaw = Math.atan2(dx, dz);
          g.rotation.y += Math.atan2(Math.sin(targetYaw - g.rotation.y), Math.cos(targetYaw - g.rotation.y)) * Math.min(1, dt * 8);
        } else { brain.path = []; brain.nextDecision = now + 2; }
      }
    }
    const nextAnim = brain.path.length ? raid ? "run" : "walk" : "idle";
    if (anim !== nextAnim) setAnim(nextAnim);
    // Far-away citizens cost neither skinned rendering nor shadows.
    if (!nearMe) g.visible = false;
  });
  return (
    <group ref={body} position={[start.x, 0, start.z]} onClick={(e) => {
      e.stopPropagation();
      if (raid || !player.current || !body.current || dist(player.current.position, body.current.position) > 5) return;
      onQuest();
    }}>
      <LegendAvatar recipe={appearance} classId="merchant" unarmed weaponDrawn={false} animation={anim} />
      <NamePlate title={name} subtitle={raid ? "Seeking shelter" : "Ask about paid quests"} position={[0, 2.05, 0]} height={0.45} near={[1.4, 2.8]} far={[10, 18]} />
    </group>
  );
}

type CreatureKind = "chicken" | "squirrel" | "fox" | "bee";
/** Passive locals aren't in a combat room and never have a hostile hitbox,
 * loot table, rewards, attack ability or monster AI.
 */
function TownWildlife({ layout, player, raid, low }: {
  layout: TownLayout; player: RefObject<THREE.Group | null>; raid: boolean; low: boolean;
}) {
  const anchors = useMemo(() => {
    const spots = layout.landmarks.filter(l => l.id === "inn" || l.id === "market");
    const out: Array<Point & { kind: CreatureKind }> = [];
    for (let i = 0; i < (low ? 7 : 16); i++) {
      const a = spots[i % Math.max(1, spots.length)] ?? { x: 0, z: 0 };
      const kind: CreatureKind = i % 6 === 0 ? "fox" : i % 5 === 0 ? "bee" : i % 4 === 0 ? "squirrel" : "chicken";
      for (let j = 0; j < 32; j++) {
        const theta = rand(i * 31 + j * 9) * Math.PI * 2;
        const radius = 6 + rand(i * 11 + j * 7) * 12;
        const x = a.x + Math.sin(theta) * radius, z = a.z + Math.cos(theta) * radius;
        if (isWalkable(layout, x, z, 0.25)) { out.push({ x, z, kind }); break; }
      }
    }
    return out;
  }, [layout, low]);
  return <>{anchors.map((a, i) =>
    <Wildlife key={i} layout={layout} kind={a.kind} start={a} player={player} raid={raid} seed={i} />)}</>;
}

function Wildlife({ layout, kind, start, player, raid, seed }: {
  layout: TownLayout; kind: CreatureKind; start: Point;
  player: RefObject<THREE.Group | null>; raid: boolean; seed: number;
}) {
  const ref = useRef<THREE.Group>(null);
  const [anim, setAnim] = useState<"idle" | "walk" | "run">("idle");
  const mind = useRef({ yaw: rand(seed) * 6.28, until: 0, moving: false });
  useFrame(({ clock }, rawDt) => {
    const g = ref.current; if (!g) return;
    const now = clock.elapsedTime, dt = Math.min(0.09, rawDt);
    const p = player.current?.position;
    const d = p ? dist(p, g.position) : Infinity;
    g.visible = d < 42 && !raid;
    if (!g.visible) return;
    const brain = mind.current;
    if (now >= brain.until) {
      brain.yaw = d < 3.6 ? Math.atan2(g.position.x - p!.x, g.position.z - p!.z)
        : brain.yaw + (rand(seed * 100 + Math.floor(now)) - .5) * 3.2;
      brain.moving = d < 4 || rand(seed * 23 + Math.floor(now)) > 0.48;
      brain.until = now + (d < 4 ? 0.55 : 1.7 + rand(seed * 37 + Math.floor(now)) * 4);
    }
    const speed = d < 4 ? 3.0 : kind === "chicken" ? 0.5 : 1.1;
    if (brain.moving) {
      const x = g.position.x + Math.sin(brain.yaw) * speed * dt;
      const z = g.position.z + Math.cos(brain.yaw) * speed * dt;
      if (dist({ x, z }, start) < 10 && isWalkable(layout, x, z, 0.22)) {
        g.position.x = x; g.position.z = z; g.rotation.y = brain.yaw;
      } else brain.moving = false;
    }
    const next = brain.moving ? d < 4 ? "run" : "walk" : "idle";
    if (next !== anim) setAnim(next);
    if (kind === "chicken" || kind === "squirrel") {
      g.position.y = brain.moving ? Math.abs(Math.sin(now * 13 + seed)) * 0.055 : Math.abs(Math.sin(now * 2 + seed)) * 0.02;
    }
  });
  return <group ref={ref} position={[start.x, 0, start.z]}>
    {kind === "fox" || kind === "bee"
      ? <Creature name={kind} look={{ tint: "#E2AC78", glow: "#000000", opacity: 1, scale: kind === "fox" ? 0.56 : 0.23 }} anim={anim} />
      : kind === "chicken" ? <Chicken /> : <Squirrel />}
  </group>;
}

/** Tiny simple meshes keep the birds on mid-range phones. Source pack has
 * unconverted chicken/squirrel-like animals; until that bundle is built we
 * use inexpensive silhouettes rather than downloading many original GLTFs.
 */
function Chicken() {
  return <group scale={0.66}>
    <mesh position={[0, 0.4, 0]} castShadow><sphereGeometry args={[0.36, 9, 7]} /><meshLambertMaterial color={CHICKEN} /></mesh>
    <mesh position={[0, 0.7, 0.18]} castShadow><sphereGeometry args={[0.21, 9, 7]} /><meshLambertMaterial color={CHICKEN} /></mesh>
    <mesh position={[0, 0.71, 0.39]} rotation={[Math.PI / 2, 0, 0]}><coneGeometry args={[0.095, 0.19, 5]} /><meshLambertMaterial color="#E99B38" /></mesh>
    {[-1, 1].map(side=><group key={side}>
      <mesh position={[side * 0.21, 0.44, -0.03]}><sphereGeometry args={[0.19, 8, 6]}/><meshLambertMaterial color="#E5D2AB"/></mesh>
      <mesh position={[side * 0.16, 0.13, 0]}><cylinderGeometry args={[0.02, 0.02, 0.27, 5]}/><meshLambertMaterial color="#D88C31"/></mesh>
      <mesh position={[side * 0.13, 0.77, 0.31]}><sphereGeometry args={[0.028, 6, 5]}/><meshBasicMaterial color="#1C1514"/></mesh>
    </group>)}
    <mesh position={[0, 0.91, 0.15]}><coneGeometry args={[0.11, 0.22, 5]}/><meshLambertMaterial color="#CA463F"/></mesh>
  </group>;
}

function Squirrel() {
  return <group scale={0.7}>
    <mesh position={[0, 0.37, 0]} castShadow><sphereGeometry args={[0.23, 8, 7]}/><meshLambertMaterial color="#AC6B3D"/></mesh>
    <mesh position={[0, 0.62, 0.15]}><sphereGeometry args={[0.17, 8, 7]}/><meshLambertMaterial color="#B5794B"/></mesh>
    <mesh position={[0, 0.6, -0.36]} rotation={[0.55, 0, 0]}><capsuleGeometry args={[0.17, 0.49, 3, 8]}/><meshLambertMaterial color="#94502E"/></mesh>
    {[-1, 1].map(side=><group key={side}>
      <mesh position={[side * 0.13, 0.79, 0.1]}><coneGeometry args={[0.09, 0.2, 5]}/><meshLambertMaterial color="#94502E"/></mesh>
      <mesh position={[side * 0.095, 0.66, 0.27]}><sphereGeometry args={[0.025, 6, 5]}/><meshBasicMaterial color="#231B1A"/></mesh>
    </group>)}
  </group>;
}
