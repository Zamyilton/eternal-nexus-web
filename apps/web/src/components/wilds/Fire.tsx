"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { FUEL, fireCellCentre, windAngle, type FuelKind, type WildsLayout } from "@eternal-nexus/shared";
import type { WildsConnection } from "@/lib/wilds";
import { serverNow } from "@/lib/sky";
import { setFireSound } from "@/lib/sound";
import { activeSky } from "../sky/activeSky";
import { useQuality } from "../fx/quality";
import { ParticlePool, type Particle } from "./particles";
import { setScorchCell, type ScorchMap } from "./scorch";

// Fire in the wilds, drawn from the server's fire grid (WildsRoom state.fire):
// flames licking up from every burning cell (taller from trees and
// structures), heat shimmer above them, columns of smoke leaning with the
// wind, glowing embers, and tiny ash flakes that drift and swirl on the wind
// and linger long after the flames die. The ground, trees and structures char
// through the scorch map and slowly recover. The dragon's breath pours flames
// through `api`. Everything scales with the graphics setting.

export interface FireApi {
  /** A gout of dragon fire from `from` to the ground at `to`, for `seconds`. */
  breath(from: THREE.Vector3, to: { x: number; z: number }, seconds: number, width?: number): void;
}

/** Spawns per second, per burning cell, and pool sizes, by graphics setting. */
const LEVELS = {
  low: { flames: 6, smoke: 0.5, embers: 0.8, ash: 0.6, shimmer: 0.5, pools: [320, 70, 60, 90, 60] },
  medium: { flames: 10, smoke: 1.2, embers: 2.5, ash: 1.6, shimmer: 0.9, pools: [800, 220, 220, 300, 120] },
  high: { flames: 16, smoke: 2, embers: 5, ash: 3, shimmer: 1.4, pools: [1600, 480, 520, 700, 220] },
} as const;

/** How tall each fuel's flames reach (metres). */
const FLAME_HEIGHT: Record<FuelKind, number> = { [FUEL.none]: 0, [FUEL.grass]: 1.1, [FUEL.brush]: 1.8, [FUEL.trees]: 5, [FUEL.structure]: 3 };

interface Burning {
  i: number;
  x: number;
  z: number;
  heat: number;
  fuel: FuelKind;
}

interface Stream {
  from: THREE.Vector3;
  to: { x: number; z: number };
  until: number;
  width: number;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export function WildsFire({
  conn,
  layout,
  scorch,
  api,
  viewDistance,
}: {
  conn: WildsConnection;
  layout: WildsLayout;
  scorch: ScorchMap;
  api: RefObject<FireApi | null>;
  viewDistance: number;
}) {
  const q = useQuality();
  const level = LEVELS[q.level];
  const camera = useThree((s) => s.camera);
  const pools = useMemo(() => {
    const [f, s, e, a, h] = level.pools;
    return {
      flames: new ParticlePool(f, { additive: true, soft: 0.5, flame: true }),
      smoke: new ParticlePool(s, { additive: false, soft: 0.5 }),
      embers: new ParticlePool(e, { additive: true, soft: 0.35, fog: false }),
      ash: new ParticlePool(a, { additive: false, soft: 0.3 }),
      shimmer: new ParticlePool(Math.max(1, h), { additive: true, soft: 0.5 }),
    };
  }, [level]);
  useEffect(() => () => Object.values(pools).forEach((p) => p.dispose()), [pools]);

  const burning = useRef<Burning[]>([]);
  const scorched = useRef<Array<{ x: number; z: number; s: number }>>([]);
  const seen = useRef(new Set<string>());
  const readAt = useRef(0);
  const soundAt = useRef(0);
  const streams = useRef<Stream[]>([]);
  const light = useRef<THREE.PointLight>(null);

  useEffect(() => {
    api.current = {
      breath(from, to, seconds, width = 5) {
        streams.current.push({ from: from.clone(), to: { ...to }, until: performance.now() + seconds * 1000, width });
      },
    };
    return () => {
      api.current = null;
    };
  }, [api]);

  useEffect(() => () => setFireSound(0), []);

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const now = performance.now();
    const cam = camera.position;

    // The grid from the server, a few times a second: the scorch map and the list of fires.
    if (now - readAt.current > 200) {
      readAt.current = now;
      const fire = conn.wild?.fire;
      const nextSeen = new Set<string>();
      const list: Burning[] = [];
      const charred: Array<{ x: number; z: number; s: number }> = [];
      fire?.forEach((c, key) => {
        const i = Number(key);
        nextSeen.add(key);
        setScorchCell(scorch, i, c.heat, c.scorch);
        const { x, z } = fireCellCentre(layout, i);
        if (c.heat > 0) list.push({ i, x, z, heat: c.heat / 255, fuel: (layout.fuel[i] ?? FUEL.grass) as FuelKind });
        else if (c.scorch > 40) charred.push({ x, z, s: c.scorch / 255 });
      });
      // Cells that recovered completely.
      for (const key of seen.current) if (!nextSeen.has(key)) setScorchCell(scorch, Number(key), 0, 0);
      seen.current = nextSeen;
      scorch.texture.needsUpdate = true;
      burning.current = list;
      scorched.current = charred;
    }

    const wind = windAngle(serverNow());
    const sky = activeSky.frame;
    const gust = 0.8 + (sky?.wind ?? 0.3) * 2.2;
    const wx = Math.sin(wind) * gust;
    const wz = Math.cos(wind) * gust;
    const rain = sky?.rain ?? 0;
    const near = viewDistance + 10;

    // New particles from every fire in view.
    let lx = 0;
    let lz = 0;
    let lw = 0;
    let nearest = Infinity;
    for (const b of burning.current) {
      const d = Math.hypot(b.x - cam.x, b.z - cam.z);
      nearest = Math.min(nearest, d);
      if (d > near) continue;
      if (d < 45) {
        lx += b.x * b.heat;
        lz += b.z * b.heat;
        lw += b.heat;
      }
      const h = FLAME_HEIGHT[b.fuel] * (0.5 + b.heat * 0.6);
      const k = dt * (d < 60 ? 1 : 0.4);
      // Flames lick up the whole height of what burns (trees burn into their crowns).
      for (let n = poissonCount(level.flames * b.heat * k); n > 0; n--) spawnFlame(pools.flames, b.x + rnd(-1.8, 1.8), rnd(0, h * (b.fuel === FUEL.trees ? 0.7 : 0.3)), b.z + rnd(-1.8, 1.8), h);
      for (let n = poissonCount(level.smoke * k * (1 + rain)); n > 0; n--) spawnSmoke(pools.smoke, b.x, h * 0.8, b.z, b.fuel === FUEL.trees ? 2.4 : 1.6, rain);
      for (let n = poissonCount(level.embers * b.heat * k); n > 0; n--) spawnEmber(pools.embers, b.x + rnd(-1.5, 1.5), h * rnd(0.3, 0.9), b.z + rnd(-1.5, 1.5));
      for (let n = poissonCount(level.ash * 0.6 * k); n > 0; n--) spawnAsh(pools.ash, b.x + rnd(-2, 2), h * rnd(0.6, 1.4), b.z + rnd(-2, 2));
      // A glow over the fire and the heat shimmering above it.
      for (let n = poissonCount(level.shimmer * b.heat * k); n > 0; n--) spawnShimmer(pools.shimmer, b.x, h * rnd(0.2, 0.9), b.z, h);
    }
    // Ash keeps drifting up off ground that burned, long after the flames die (less as it recovers).
    for (const c of scorched.current) {
      const d = Math.hypot(c.x - cam.x, c.z - cam.z);
      if (d > 50) continue;
      for (let n = poissonCount(level.ash * 0.12 * c.s * dt); n > 0; n--) spawnAsh(pools.ash, c.x + rnd(-2, 2), rnd(0.1, 0.6), c.z + rnd(-2, 2));
      // Freshly burnt ground still smoulders.
      if (c.s > 0.85) for (let n = poissonCount(level.smoke * 0.2 * dt); n > 0; n--) spawnSmoke(pools.smoke, c.x, 0.3, c.z, 1.1, rain);
    }

    // The dragon's breath: a roaring stream of flame from its jaws to the ground.
    streams.current = streams.current.filter((s) => s.until > now);
    for (const s of streams.current) {
      const count = Math.ceil(level.flames * 14 * dt);
      for (let n = 0; n < count; n++) {
        const t = Math.random();
        const x = s.from.x + (s.to.x - s.from.x) * t + rnd(-1, 1) * s.width * t * 0.5;
        const z = s.from.z + (s.to.z - s.from.z) * t + rnd(-1, 1) * s.width * t * 0.5;
        const y = s.from.y * (1 - t) + 0.3;
        pools.flames.spawn({
          x,
          y,
          z,
          vx: (s.to.x - s.from.x) * 0.25,
          vy: -s.from.y * 0.2,
          vz: (s.to.z - s.from.z) * 0.25,
          life: rnd(0.35, 0.7),
          size: 1.2 + t * 2.6,
          grow: 1.6,
          seed: Math.random(),
          r0: 1,
          g0: 0.92,
          b0: 0.55,
          r1: 0.95,
          g1: 0.22,
          b1: 0.04,
          alpha: 0.85,
          age: 0,
        } as Particle);
      }
    }

    // Moving them: flames rise and flicker; smoke climbs and leans downwind; embers swirl; ash floats.
    const t = clock.elapsedTime;
    pools.flames.update(dt, (p, d) => {
      p.vy += 2.4 * d;
      p.vx += (wx * 0.6 + Math.sin(t * 9 + p.seed * 20) * 1.2) * d;
      p.vz += (wz * 0.6 + Math.cos(t * 8 + p.seed * 17) * 1.2) * d;
    }, 1.2);
    pools.smoke.update(dt, (p, d) => {
      p.vy += (0.5 - p.age * 0.03) * d;
      p.vx += wx * 0.7 * d;
      p.vz += wz * 0.7 * d;
    }, 0.25);
    pools.embers.update(dt, (p, d) => {
      p.vy += (1.4 - p.age * 0.5) * d;
      p.vx += (wx * 0.9 + Math.sin(t * 3 + p.seed * 30) * 2.2) * d;
      p.vz += (wz * 0.9 + Math.cos(t * 2.6 + p.seed * 23) * 2.2) * d;
    }, 0.8);
    pools.ash.update(dt, (p, d) => {
      // Light flakes: they sink slowly, swirl on little eddies and ride the wind.
      const swirl = 0.9 + p.seed;
      p.vy += (Math.sin(t * 1.3 + p.seed * 40) * 0.5 - 0.12) * d;
      p.vx += (wx * 0.45 + Math.sin(t * swirl + p.seed * 13) * 0.8) * d;
      p.vz += (wz * 0.45 + Math.cos(t * swirl * 1.2 + p.seed * 7) * 0.8) * d;
      if (p.y < 0.05) {
        p.y = 0.05;
        p.vy = Math.abs(p.vy) * 0.2;
      }
    }, 0.6);
    pools.shimmer.update(dt, (p, d) => {
      p.vy += 0.6 * d;
      p.vx += Math.sin(t * 5 + p.seed * 9) * 0.8 * d;
    }, 0.5);

    // Firelight on everything nearby (strongest at night).
    const l = light.current;
    if (l) {
      if (lw > 0) {
        l.visible = true;
        l.position.set(lx / lw, 3.5, lz / lw);
        const night = sky?.night ?? 0;
        l.intensity = Math.min(1, lw / 4) * (12 + night * 30) * (0.85 + Math.sin(t * 13) * 0.08 + Math.sin(t * 29) * 0.05);
      } else l.visible = false;
    }

    // The crackle of burning ground, louder the closer it is.
    if (now - soundAt.current > 1000) {
      soundAt.current = now;
      setFireSound(Number.isFinite(nearest) ? Math.max(0, 1 - nearest / 30) : 0);
    }
  });

  return (
    <group>
      <primitive object={pools.smoke.mesh} renderOrder={2} />
      <primitive object={pools.ash.mesh} renderOrder={3} />
      <primitive object={pools.shimmer.mesh} renderOrder={4} />
      <primitive object={pools.flames.mesh} renderOrder={5} />
      <primitive object={pools.embers.mesh} renderOrder={6} />
      <pointLight ref={light} color="#FF8A3D" distance={34} decay={1.4} intensity={0} visible={false} />
    </group>
  );
}

/** How many to spawn this frame for an expected `mean` (small means: sometimes one). */
function poissonCount(mean: number): number {
  let n = Math.floor(mean);
  if (Math.random() < mean - n) n++;
  return n;
}

function spawnFlame(pool: ParticlePool, x: number, y: number, z: number, h: number) {
  pool.spawn({
    x,
    y,
    z,
    vx: 0,
    vy: rnd(1.2, 2.2) * (0.6 + h * 0.15),
    vz: 0,
    life: rnd(0.45, 0.95) * (0.7 + h * 0.08),
    size: rnd(1.1, 1.8) * (0.6 + h * 0.18),
    grow: 0.35,
    seed: Math.random(),
    r0: 1,
    g0: rnd(0.75, 0.92),
    b0: 0.35,
    r1: 0.9,
    g1: 0.18,
    b1: 0.03,
    alpha: 0.8,
  });
}

function spawnSmoke(pool: ParticlePool, x: number, y: number, z: number, size: number, rain: number) {
  // Rain turns it to grey-white steam.
  const g = 0.16 + rain * 0.3;
  pool.spawn({
    x: x + rnd(-1, 1),
    y,
    z: z + rnd(-1, 1),
    vx: 0,
    vy: rnd(1.6, 2.6),
    vz: 0,
    life: rnd(6, 10),
    size: size * rnd(0.8, 1.2),
    grow: 3.6,
    seed: Math.random(),
    r0: g,
    g0: g * 0.95,
    b0: g * 0.9,
    r1: 0.36 + rain * 0.2,
    g1: 0.35 + rain * 0.2,
    b1: 0.34 + rain * 0.2,
    alpha: 0.5,
  });
}

function spawnEmber(pool: ParticlePool, x: number, y: number, z: number) {
  pool.spawn({
    x,
    y,
    z,
    vx: rnd(-0.5, 0.5),
    vy: rnd(1.5, 3.5),
    vz: rnd(-0.5, 0.5),
    life: rnd(1.6, 3.6),
    size: rnd(0.08, 0.16),
    grow: 0.6,
    seed: Math.random(),
    r0: 1,
    g0: 0.78,
    b0: 0.3,
    r1: 1,
    g1: 0.25,
    b1: 0.05,
    alpha: 1,
  });
}

function spawnAsh(pool: ParticlePool, x: number, y: number, z: number) {
  const g = rnd(0.55, 0.82);
  pool.spawn({
    x,
    y,
    z,
    vx: rnd(-0.3, 0.3),
    vy: rnd(0.2, 0.8),
    vz: rnd(-0.3, 0.3),
    life: rnd(8, 15),
    size: rnd(0.045, 0.09),
    grow: 0.9,
    seed: Math.random(),
    r0: g,
    g0: g * 0.97,
    b0: g * 0.93,
    r1: g * 0.7,
    g1: g * 0.7,
    b1: g * 0.7,
    alpha: 0.9,
  });
}

function spawnShimmer(pool: ParticlePool, x: number, y: number, z: number, h: number) {
  pool.spawn({
    x: x + rnd(-1, 1),
    y,
    z: z + rnd(-1, 1),
    vx: 0,
    vy: rnd(0.8, 1.4),
    vz: 0,
    life: rnd(1, 1.8),
    size: 2 + h * 0.5,
    grow: 1.5,
    seed: Math.random(),
    r0: 0.5,
    g0: 0.22,
    b0: 0.06,
    r1: 0.12,
    g1: 0.05,
    b1: 0.02,
    alpha: 0.45,
  });
}
