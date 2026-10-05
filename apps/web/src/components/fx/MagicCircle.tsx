"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { architectGlyphs, type Glyph } from "../terra/glyphs";
import { quality } from "./quality";

// Magic circles in the Architect rune style: concentric rings, a tick-marked
// rim, a rotating band of the Architect's glyphs (the same placeholder script
// as the sealed door, terra/glyphs.ts), a star polygram turning the other way,
// an inner counter-rotating band and a glowing core. One quad, one shader:
// light enough for phones. Each layer draws itself around the circle as the
// circle forms (`form` 0 → 1), so a cast visibly builds its circle.

export interface CircleStyle {
  /** Lines and rings. */
  color: string;
  /** Runes and the core (defaults to `color`). */
  accent?: string;
  /** Star points (3–8) and how many to skip between joined points (a {7/3} star: points 7, step 3). */
  points?: number;
  step?: number;
  /** Glyphs around the band. */
  runes?: number;
  /** Turns per… roughly a revolution every 20 s at 1; negative turns the other way. */
  spin?: number;
}

/* ---------- The rune band texture (drawn once per glyph count) ---------- */

const runeTextures = new Map<number, THREE.CanvasTexture>();

function runeTexture(count: number): THREE.CanvasTexture {
  let tex = runeTextures.get(count);
  if (tex) return tex;
  const W = 1024;
  const H = 96;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d")!;
  const glyphs: Glyph[] = architectGlyphs(count);
  const cell = W / count;
  const size = H * 0.62;
  const w = size * 0.62;
  g.strokeStyle = "#fff";
  g.lineCap = "round";
  g.lineJoin = "round";
  g.lineWidth = H * 0.075;
  glyphs.forEach((glyph, i) => {
    const x0 = i * cell + (cell - w) / 2;
    const y0 = (H - size) / 2;
    g.beginPath();
    for (const [x1, y1, x2, y2] of glyph) {
      g.moveTo(x0 + x1 * w, y0 + y1 * size);
      g.lineTo(x0 + x2 * w, y0 + y2 * size);
    }
    g.stroke();
    // A dot between glyphs, like the separators carved on the door.
    g.beginPath();
    g.arc((i + 1) * cell, H / 2, H * 0.05, 0, Math.PI * 2);
    g.fillStyle = "#fff";
    g.fill();
  });
  tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  runeTextures.set(count, tex);
  return tex;
}

/* ---------- The shader ---------- */

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform float uForm;
uniform float uOpacity;
uniform float uSpin;
uniform float uDetail;
uniform float uPoints;
uniform float uStep;
uniform vec3 uColor;
uniform vec3 uAccent;
uniform sampler2D uRunes;
varying vec2 vUv;

#define TAU 6.28318530718

float line(float d, float w) { return 1.0 - smoothstep(w * 0.5, w, d); }
float ring(float r, float c, float w) { return line(abs(r - c), w); }
float glow(float d, float k) { return exp(-d * k); }

float segment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

// Visible once the drawing has swept past this angle (0..1 around the circle).
float sweep(float an, float delay) {
  float f = clamp((uForm - delay) / 0.6, 0.0, 1.0) * 1.02;
  return 1.0 - smoothstep(f - 0.025, f, an);
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float an = fract(a / TAU + 0.25);
  float t = uTime * uSpin;

  float lines = 0.0;
  float runes = 0.0;
  float halo = 0.0;

  // Rim: a double ring and a tick band between them.
  float rim = ring(r, 0.975, 0.016) + ring(r, 0.915, 0.009);
  float ta = fract(an + t * 0.01) * 96.0;
  float tick = line(min(fract(ta), 1.0 - fract(ta)), 0.08) * step(0.925, r) * step(r, 0.965);
  float bigTick = line(min(fract(ta / 8.0), 1.0 - fract(ta / 8.0)), 0.012) * step(0.895, r) * step(r, 0.975);
  lines += (rim + (tick + bigTick) * step(0.5, uDetail)) * sweep(an, 0.0);
  halo += glow(abs(r - 0.975), 60.0) * sweep(an, 0.0);

  // Rune band, turning slowly.
  float band = step(0.705, r) * step(r, 0.885);
  float u = fract(an - t * 0.05);
  float v = (r - 0.705) / 0.18;
  runes += texture2D(uRunes, vec2(u, v)).a * band * sweep(an, 0.12);
  lines += (ring(r, 0.70, 0.010) + ring(r, 0.89, 0.008)) * sweep(an, 0.1);

  // Star polygram and its polygon, turning the other way.
  if (uDetail > 0.5) {
    float rot = -t * 0.08 + 0.25 * TAU;
    float star = 1e3;
    float poly = 1e3;
    for (int i = 0; i < 8; i++) {
      if (float(i) >= uPoints) break;
      float a0 = rot + TAU * float(i) / uPoints;
      float a1 = rot + TAU * mod(float(i) + uStep, uPoints) / uPoints;
      float a2 = rot + TAU * mod(float(i) + 1.0, uPoints) / uPoints;
      vec2 v0 = vec2(cos(a0), sin(a0)) * 0.69;
      star = min(star, segment(p, v0, vec2(cos(a1), sin(a1)) * 0.69));
      poly = min(poly, segment(p, v0 * 0.66, vec2(cos(a2), sin(a2)) * 0.69 * 0.66));
      // Small circles on each point.
      lines += ring(length(p - v0 * 1.12), 0.045, 0.012) * sweep(an, 0.3);
    }
    lines += (line(star, 0.012) + line(poly, 0.009) * 0.8) * sweep(an, 0.25);
    halo += glow(star, 45.0) * 0.6 * sweep(an, 0.25);
  }

  // Inner ring, and on high a second rune band turning against the first.
  lines += ring(r, 0.44, 0.010) * sweep(an, 0.35);
  if (uDetail > 1.5) {
    float band2 = step(0.30, r) * step(r, 0.42);
    float u2 = fract(an * 0.5 + t * 0.09);
    runes += texture2D(uRunes, vec2(u2, (r - 0.30) / 0.12)).a * band2 * 0.85 * sweep(an, 0.45);
    lines += ring(r, 0.295, 0.008) * sweep(an, 0.45);
  }

  // Core: a small circle and a cross of light.
  float core = ring(r, 0.13, 0.014) + line(abs(p.x), 0.008) * step(r, 0.13) + line(abs(p.y), 0.008) * step(r, 0.13);
  lines += core * smoothstep(0.55, 0.8, uForm);
  halo += glow(r, 9.0) * 0.55 * smoothstep(0.4, 1.0, uForm);

  // A faint wash of light inside the rim, brightest as the circle completes.
  float wash = (1.0 - smoothstep(0.2, 0.98, r)) * 0.10 * sweep(an, 0.0) + smoothstep(0.85, 0.99, uForm) * (1.0 - uForm) * 4.0 * (1.0 - r);

  // A shimmer running round the circle.
  float shimmer = 0.75 + 0.25 * sin(an * TAU * 3.0 - uTime * 3.0);
  vec3 col = uColor * (lines * shimmer * 1.25 + halo * 0.8 * step(0.5, uDetail) + wash) + uAccent * runes * 1.4;
  float strength = clamp(lines + runes + halo * 0.5 + wash, 0.0, 1.0);
  gl_FragColor = vec4(col * uOpacity, strength * uOpacity);
}
`;

export interface CircleUniforms {
  uTime: { value: number };
  uForm: { value: number };
  uOpacity: { value: number };
  uSpin: { value: number };
  uDetail: { value: number };
  uPoints: { value: number };
  uStep: { value: number };
  uColor: { value: THREE.Color };
  uAccent: { value: THREE.Color };
  uRunes: { value: THREE.Texture };
}

export function circleMaterial(style: CircleStyle): THREE.ShaderMaterial & { uniforms: CircleUniforms } {
  const uniforms: CircleUniforms = {
    uTime: { value: 0 },
    uForm: { value: 1 },
    uOpacity: { value: 1 },
    uSpin: { value: style.spin ?? 1 },
    uDetail: { value: quality().circleDetail },
    uPoints: { value: style.points ?? 6 },
    uStep: { value: style.step ?? 2 },
    uColor: { value: new THREE.Color(style.color) },
    uAccent: { value: new THREE.Color(style.accent ?? style.color) },
    uRunes: { value: runeTexture(style.runes ?? 24) },
  };
  return new THREE.ShaderMaterial({
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
  }) as THREE.ShaderMaterial & { uniforms: CircleUniforms };
}

/** Re-styles a circle's material (colours, star, glyphs) without making a new one. */
export function restyle(m: THREE.ShaderMaterial & { uniforms: CircleUniforms }, style: CircleStyle) {
  m.uniforms.uColor.value.set(style.color);
  m.uniforms.uAccent.value.set(style.accent ?? style.color);
  m.uniforms.uPoints.value = style.points ?? 6;
  m.uniforms.uStep.value = style.step ?? 2;
  m.uniforms.uSpin.value = style.spin ?? 1;
  m.uniforms.uRunes.value = runeTexture(style.runes ?? 24);
}

const PLANE = new THREE.PlaneGeometry(1, 1);
const easeOut = (k: number) => 1 - (1 - k) ** 3;

/**
 * A lasting magic circle (the Portal Gate's, a Denizen's practice circle,
 * a trap). `form` and `opacity` can be numbers or refs read every frame.
 * Lies flat on the ground unless `upright`.
 */
export function MagicCircle({
  style,
  size,
  position,
  rotation,
  upright = false,
  form = 1,
  opacity = 1,
  renderOrder = 2,
}: {
  style: CircleStyle;
  size: number;
  position?: [number, number, number];
  rotation?: [number, number, number];
  upright?: boolean;
  form?: number | RefObject<number>;
  opacity?: number | RefObject<number>;
  renderOrder?: number;
}) {
  const key = `${style.color}|${style.accent}|${style.points}|${style.step}|${style.runes}|${style.spin}`;
  const material = useMemo(() => circleMaterial(style), [key]);
  useEffect(() => () => material.dispose(), [material]);
  const mesh = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const u = material.uniforms;
    const f = typeof form === "number" ? form : (form.current ?? 0);
    const o = typeof opacity === "number" ? opacity : (opacity.current ?? 0);
    u.uTime.value = clock.elapsedTime;
    u.uForm.value = f;
    u.uOpacity.value = o;
    u.uDetail.value = quality().circleDetail;
    if (mesh.current) {
      mesh.current.visible = o > 0.005 && f > 0.005;
      mesh.current.scale.setScalar(size * (0.55 + 0.45 * easeOut(Math.min(1, f))));
    }
  });
  return (
    <group position={position} rotation={rotation}>
      <mesh
        ref={mesh}
        geometry={PLANE}
        material={material}
        rotation={upright ? [0, 0, 0] : [-Math.PI / 2, 0, 0]}
        renderOrder={renderOrder}
      />
    </group>
  );
}

/* ---------- Short-lived circles (casts, traps going off, monsters rising) ---------- */

export interface CircleSpawn {
  style: CircleStyle;
  size: number;
  /** World position, or a function read every frame (follows a staff or a Legend). */
  at: THREE.Vector3 | (() => THREE.Vector3 | null);
  /** Facing (world quaternion); default flat on the ground. */
  facing?: THREE.Quaternion | (() => THREE.Quaternion | null);
  /** Seconds to form, to hold, and to fade. */
  formIn?: number;
  hold?: number;
  fadeOut?: number;
  /** Extra spin of the whole circle (radians per second). */
  turn?: number;
}

export interface CirclesApi {
  spawn: (c: CircleSpawn) => void;
}

interface Live {
  spec: CircleSpawn;
  born: number;
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial & { uniforms: CircleUniforms };
  roll: number;
}

const FLAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const qRoll = new THREE.Quaternion();
const Z = new THREE.Vector3(0, 0, 1);

/** A pool of short-lived circles; scenes keep one and spawn into it. */
export function TransientCircles({ api, max = 10 }: { api: RefObject<CirclesApi | null>; max?: number }) {
  const group = useRef<THREE.Group>(null);
  const pool = useMemo<Live[]>(() => [], []);
  useEffect(() => {
    api.current = {
      spawn: (spec) => {
        const g = group.current;
        if (!g) return;
        let live = pool.find((l) => !l.mesh.visible);
        if (!live) {
          if (pool.length >= max) live = pool.reduce((o, l) => (l.born < o.born ? l : o));
          else {
            const material = circleMaterial(spec.style);
            const mesh = new THREE.Mesh(PLANE, material);
            mesh.renderOrder = 3;
            mesh.frustumCulled = false;
            g.add(mesh);
            live = { spec, born: 0, mesh, material, roll: 0 };
            pool.push(live);
          }
        }
        restyle(live.material, spec.style);
        live.spec = spec;
        live.born = performance.now();
        live.roll = Math.random() * Math.PI * 2;
        live.mesh.visible = true;
      },
    };
    return () => {
      api.current = null;
    };
  }, [api, pool, max]);
  useEffect(
    () => () => {
      pool.forEach((l) => l.material.dispose());
    },
    [pool],
  );
  useFrame(({ clock }, dt) => {
    const now = performance.now();
    const detail = quality().circleDetail;
    for (const l of pool) {
      if (!l.mesh.visible) continue;
      const { spec } = l;
      const formIn = spec.formIn ?? 0.25;
      const hold = spec.hold ?? 0.3;
      const fadeOut = spec.fadeOut ?? 0.35;
      const age = (now - l.born) / 1000;
      if (age > formIn + hold + fadeOut) {
        l.mesh.visible = false;
        continue;
      }
      const at = typeof spec.at === "function" ? spec.at() : spec.at;
      const facing = typeof spec.facing === "function" ? spec.facing() : spec.facing;
      if (!at) {
        l.mesh.visible = false;
        continue;
      }
      l.roll += (spec.turn ?? 0.6) * dt;
      l.mesh.position.copy(at);
      l.mesh.quaternion.copy(facing ?? FLAT).multiply(qRoll.setFromAxisAngle(Z, l.roll));
      const f = Math.min(1, age / formIn);
      const fade = age < formIn + hold ? 1 : 1 - (age - formIn - hold) / fadeOut;
      l.mesh.scale.setScalar(spec.size * (0.55 + 0.45 * easeOut(f)) * (1 + (1 - fade) * 0.15));
      const u = l.material.uniforms;
      u.uTime.value = clock.elapsedTime;
      u.uForm.value = f;
      u.uOpacity.value = Math.max(0, fade);
      u.uDetail.value = detail;
    }
  });
  return <group ref={group} />;
}
