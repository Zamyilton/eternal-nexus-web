"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { visualTimeScale } from "./look";
import { TransientCircles, type CircleSpawn, type CirclesApi } from "./MagicCircle";
import { quality } from "./quality";

// The scene's effects layer: sparks and embers (one point cloud), expanding
// shockwave rings, bright flashes, and short-lived magic circles. Everything
// is pooled and drawn in a handful of draw calls; the graphics quality setting
// caps how many particles live at once and how big each burst is.

export interface BurstSpec {
  at: THREE.Vector3 | { x: number; y: number; z: number };
  color: string;
  /** Second colour, particles pick between the two. */
  color2?: string;
  count: number;
  /** Metres per second. */
  speed: number;
  /** Seconds (each particle varies ±40%). */
  life?: number;
  size?: number;
  /** Downward pull (m/s²); negative floats up like embers. */
  gravity?: number;
  /** 0 = all directions, 1 = mostly upward. */
  up?: number;
  /** Throw mostly along this direction (with `spread` radians around it). */
  dir?: THREE.Vector3;
  spread?: number;
  /** Slows down over time (0 none, 3 strong). */
  drag?: number;
}

export interface RingSpec {
  at: THREE.Vector3 | { x: number; y: number; z: number };
  color: string;
  /** Final radius (m). */
  radius: number;
  life?: number;
  /** Facing; default flat on the ground. */
  facing?: THREE.Quaternion;
  width?: number;
}

export interface FlashSpec {
  at: THREE.Vector3 | { x: number; y: number; z: number };
  color: string;
  size: number;
  life?: number;
}

export interface FxApi {
  burst: (b: BurstSpec) => void;
  ring: (r: RingSpec) => void;
  flash: (f: FlashSpec) => void;
  circle: (c: CircleSpawn) => void;
  /** A single trail particle (projectile trails). */
  mote: (x: number, y: number, z: number, color: string, size: number, life: number, vx?: number, vy?: number, vz?: number) => void;
}

const MAX_PARTICLES = 1200;

/* ---------- Soft round sprite shader ---------- */

const pointVertex = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
varying float vAlpha;
varying vec3 vColor;
uniform float uScale;
void main() {
  vAlpha = aAlpha;
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}
`;
const pointFragment = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float d = dot(c, c);
  if (d > 1.0) discard;
  float core = exp(-d * 6.0);
  float glow = (1.0 - d) * 0.35;
  vec3 col = mix(vColor, vec3(1.0), core * 0.6);
  gl_FragColor = vec4(col * (core + glow) * vAlpha, (core + glow) * vAlpha);
}
`;

/* ---------- Ring and flash textures ---------- */

let flashTex: THREE.Texture | null = null;
function flashTexture() {
  if (flashTex) return flashTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,255,255,0.55)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  // A four-point glint.
  g.globalCompositeOperation = "lighter";
  const glint = g.createLinearGradient(0, 64, 128, 64);
  glint.addColorStop(0, "rgba(255,255,255,0)");
  glint.addColorStop(0.5, "rgba(255,255,255,0.6)");
  glint.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = glint;
  g.fillRect(0, 61, 128, 6);
  g.save();
  g.translate(64, 64);
  g.rotate(Math.PI / 2);
  g.translate(-64, -64);
  g.fillRect(0, 61, 128, 6);
  g.restore();
  flashTex = new THREE.CanvasTexture(c);
  return flashTex;
}

const ringVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const ringFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uWidth;
varying vec2 vUv;
void main() {
  float r = length(vUv * 2.0 - 1.0);
  float d = abs(r - (1.0 - uWidth));
  float a = (1.0 - smoothstep(0.0, uWidth, d)) + exp(-d * 18.0) * 0.4;
  a *= step(r, 1.0);
  gl_FragColor = vec4(uColor * a * uAlpha, a * uAlpha);
}
`;

interface RingLive {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  born: number;
  life: number;
  radius: number;
}
interface FlashLive {
  sprite: THREE.Sprite;
  born: number;
  life: number;
  size: number;
}

const FLAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const PLANE = new THREE.PlaneGeometry(1, 1);
const tmpColor = new THREE.Color();
const tmpColor2 = new THREE.Color();
const tmpDir = new THREE.Vector3();

export function FxLayer({ api }: { api: RefObject<FxApi | null> }) {
  const circles = useRef<CirclesApi | null>(null);
  const group = useRef<THREE.Group>(null);

  // Particles: plain arrays, written into the geometry each frame.
  const sim = useMemo(() => {
    const n = MAX_PARTICLES;
    return {
      pos: new Float32Array(n * 3),
      vel: new Float32Array(n * 3),
      col: new Float32Array(n * 3),
      size: new Float32Array(n),
      alpha: new Float32Array(n),
      baseSize: new Float32Array(n),
      age: new Float32Array(n),
      life: new Float32Array(n),
      grav: new Float32Array(n),
      drag: new Float32Array(n),
      next: 0,
      alive: 0,
    };
  }, []);
  const points = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(sim.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aColor", new THREE.BufferAttribute(sim.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sim.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(sim.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 300 } },
      vertexShader: pointVertex,
      fragmentShader: pointFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const p = new THREE.Points(geo, mat);
    p.frustumCulled = false;
    p.renderOrder = 6;
    return p;
  }, [sim]);
  const rings = useMemo<RingLive[]>(() => [], []);
  const flashes = useMemo<FlashLive[]>(() => [], []);

  useEffect(() => {
    const spawnParticle = (
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number,
      color: THREE.Color,
      size: number,
      life: number,
      grav: number,
      drag: number,
    ) => {
      const cap = Math.min(MAX_PARTICLES, quality().particles);
      const i = sim.next % cap;
      sim.next = (i + 1) % cap;
      sim.pos[i * 3] = x;
      sim.pos[i * 3 + 1] = y;
      sim.pos[i * 3 + 2] = z;
      sim.vel[i * 3] = vx;
      sim.vel[i * 3 + 1] = vy;
      sim.vel[i * 3 + 2] = vz;
      sim.col[i * 3] = color.r;
      sim.col[i * 3 + 1] = color.g;
      sim.col[i * 3 + 2] = color.b;
      sim.baseSize[i] = size;
      sim.age[i] = 0;
      sim.life[i] = life;
      sim.grav[i] = grav;
      sim.drag[i] = drag;
    };

    api.current = {
      burst: (b) => {
        const q = quality();
        const count = Math.max(1, Math.round(b.count * q.burst));
        tmpColor.set(b.color);
        tmpColor2.set(b.color2 ?? b.color);
        const life = b.life ?? 0.6;
        for (let k = 0; k < count; k++) {
          let dx: number;
          let dy: number;
          let dz: number;
          if (b.dir) {
            // Within a cone around `dir`.
            const s = b.spread ?? 0.6;
            tmpDir.copy(b.dir).normalize();
            dx = tmpDir.x + (Math.random() - 0.5) * 2 * s;
            dy = tmpDir.y + (Math.random() - 0.5) * 2 * s;
            dz = tmpDir.z + (Math.random() - 0.5) * 2 * s;
          } else {
            dx = Math.random() * 2 - 1;
            dy = Math.random() * 2 - 1 + (b.up ?? 0.3) * 1.5;
            dz = Math.random() * 2 - 1;
          }
          const len = Math.hypot(dx, dy, dz) || 1;
          const sp = b.speed * (0.45 + Math.random() * 0.75);
          spawnParticle(
            b.at.x,
            b.at.y,
            b.at.z,
            (dx / len) * sp,
            (dy / len) * sp,
            (dz / len) * sp,
            Math.random() < 0.5 ? tmpColor : tmpColor2,
            (b.size ?? 0.18) * (0.6 + Math.random() * 0.8),
            life * (0.6 + Math.random() * 0.8),
            b.gravity ?? 6,
            b.drag ?? 1.5,
          );
        }
      },
      mote: (x, y, z, color, size, life, vx = 0, vy = 0, vz = 0) => {
        tmpColor.set(color);
        spawnParticle(x, y, z, vx, vy, vz, tmpColor, size, life, -0.6, 2);
      },
      ring: (r) => {
        if (!quality().shockwaves) return;
        const g = group.current;
        if (!g) return;
        let live = rings.find((l) => !l.mesh.visible);
        if (!live) {
          if (rings.length >= 12) live = rings.reduce((o, l) => (l.born < o.born ? l : o));
          else {
            const mat = new THREE.ShaderMaterial({
              uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 1 }, uWidth: { value: 0.08 } },
              vertexShader: ringVertex,
              fragmentShader: ringFragment,
              transparent: true,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
              side: THREE.DoubleSide,
            });
            const mesh = new THREE.Mesh(PLANE, mat);
            mesh.renderOrder = 5;
            mesh.frustumCulled = false;
            g.add(mesh);
            live = { mesh, mat, born: 0, life: 0, radius: 1 };
            rings.push(live);
          }
        }
        live.mat.uniforms.uColor!.value.set(r.color);
        live.mat.uniforms.uWidth!.value = r.width ?? 0.08;
        live.mesh.position.set(r.at.x, r.at.y, r.at.z);
        live.mesh.quaternion.copy(r.facing ?? FLAT);
        live.born = performance.now();
        live.life = r.life ?? 0.45;
        live.radius = r.radius;
        live.mesh.visible = true;
      },
      flash: (f) => {
        const g = group.current;
        if (!g) return;
        let live = flashes.find((l) => !l.sprite.visible);
        if (!live) {
          if (flashes.length >= 10) live = flashes.reduce((o, l) => (l.born < o.born ? l : o));
          else {
            const sprite = new THREE.Sprite(
              new THREE.SpriteMaterial({ map: flashTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
            );
            sprite.renderOrder = 7;
            g.add(sprite);
            live = { sprite, born: 0, life: 0, size: 1 };
            flashes.push(live);
          }
        }
        (live.sprite.material as THREE.SpriteMaterial).color.set(f.color);
        live.sprite.position.set(f.at.x, f.at.y, f.at.z);
        live.born = performance.now();
        live.life = f.life ?? 0.18;
        live.size = f.size;
        live.sprite.visible = true;
      },
      circle: (c) => circles.current?.spawn(c),
    };
    return () => {
      api.current = null;
    };
  }, [api, sim, rings, flashes]);

  useEffect(
    () => () => {
      points.geometry.dispose();
      (points.material as THREE.Material).dispose();
      rings.forEach((r) => r.mat.dispose());
      flashes.forEach((f) => f.sprite.material.dispose());
    },
    [points, rings, flashes],
  );

  useFrame(({ size, viewport }, rawDt) => {
    // Effects slow for a beat in an epic moment (on this screen only).
    const dt = Math.min(rawDt, 0.05) * visualTimeScale();
    // Sprite size in pixels for a 1 m particle at 1 m away.
    (points.material as THREE.ShaderMaterial).uniforms.uScale!.value = (size.height * viewport.dpr) / 1.6;
    const cap = Math.min(MAX_PARTICLES, quality().particles);
    let alive = 0;
    for (let i = 0; i < cap; i++) {
      const life = sim.life[i]!;
      if (life <= 0) {
        sim.alpha[i] = 0;
        sim.size[i] = 0;
        continue;
      }
      const age = (sim.age[i]! += dt);
      if (age >= life) {
        sim.life[i] = 0;
        sim.alpha[i] = 0;
        sim.size[i] = 0;
        continue;
      }
      alive++;
      const k = age / life;
      const drag = Math.max(0, 1 - sim.drag[i]! * dt);
      sim.vel[i * 3]! *= drag;
      sim.vel[i * 3 + 1] = sim.vel[i * 3 + 1]! * drag - sim.grav[i]! * dt;
      sim.vel[i * 3 + 2]! *= drag;
      sim.pos[i * 3]! += sim.vel[i * 3]! * dt;
      sim.pos[i * 3 + 1]! += sim.vel[i * 3 + 1]! * dt;
      sim.pos[i * 3 + 2]! += sim.vel[i * 3 + 2]! * dt;
      // Pop in, then shrink and fade.
      sim.alpha[i] = Math.min(1, k * 12) * (1 - k * k);
      sim.size[i] = sim.baseSize[i]! * (1 - k * 0.6);
    }
    for (let i = cap; i < MAX_PARTICLES; i++) {
      sim.alpha[i] = 0;
      sim.size[i] = 0;
    }
    // Nothing alive now or last frame: nothing to send to the GPU.
    const geo = points.geometry;
    if (alive > 0 || sim.alive > 0) {
      for (const name of ["position", "aColor", "aSize", "aAlpha"]) (geo.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
    }
    sim.alive = alive;
    geo.setDrawRange(0, cap);

    const now = performance.now();
    for (const r of rings) {
      if (!r.mesh.visible) continue;
      const k = (now - r.born) / 1000 / r.life;
      if (k >= 1) {
        r.mesh.visible = false;
        continue;
      }
      const e = 1 - (1 - k) ** 3;
      r.mesh.scale.setScalar(Math.max(0.01, r.radius * 2 * (0.15 + 0.85 * e)));
      r.mat.uniforms.uAlpha!.value = (1 - k) * (1 - k);
    }
    for (const f of flashes) {
      if (!f.sprite.visible) continue;
      const k = (now - f.born) / 1000 / f.life;
      if (k >= 1) {
        f.sprite.visible = false;
        continue;
      }
      f.sprite.scale.setScalar(f.size * (0.6 + k * 0.8));
      f.sprite.material.opacity = 1 - k;
    }
  });

  return (
    <group ref={group}>
      <primitive object={points} />
      <TransientCircles api={circles} />
    </group>
  );
}
