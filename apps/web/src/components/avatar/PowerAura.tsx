"use client";

// A Legend's aura: anime-style flame that wraps the body and licks upward,
// a hotter core inside it, embers that rise and fade, and a ground ring that
// breathes. Stronger Legends burn taller, brighter and faster, and past a
// point their pressure sends rings out across the ground. All of it is drawn
// by two small shaders (no textures, nothing allocated per frame) and the
// glow pass makes the bright parts bloom. Cosmetic only: how much is shown
// (`output`) comes from the server (concealed or dampened auras).

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { ClassId } from "@eternal-nexus/shared";
import { quality } from "../fx/quality";

const HUES: Record<string, string> = {
  fire: "#FF783D", ice: "#91DEFF", lightning: "#FFE27A", earth: "#CDA574",
  water: "#3AABFF", wind: "#A4F1C7", light: "#FFF2B3", dark: "#8651C9",
};
const BRANCHES: Record<string, string> = {
  pyromancer: "fire", cryomancer: "ice", electromancer: "lightning", geomancer: "earth",
};
export function auraColorFor(cls: ClassId, branch?: string, affinity?: string): string {
  if (cls === "swordsman" || affinity === "white") return "#F5F5FF";
  if (cls === "merchant" || affinity === "gold") return "#E8C46A";
  return HUES[affinity ?? BRANCHES[branch ?? ""] ?? ""] ?? "#B59AFF";
}

/* ---------- Shaders ---------- */

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
    return v;
  }
`;

/** The flame shell: a tapered tube whose surface burns away into tongues of fire. */
const FLAME_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPower;
  uniform float uSpeed;
  varying vec2 vUv;
  varying float vRim;
  ${NOISE}
  void main() {
    vUv = uv;
    vec3 p = position;
    float h = uv.y;
    float a = uv.x * 6.2831853;
    // Wider at the waist, drawn in towards the top, flickering outward as it rises.
    float flicker = fbm(vec2(a * 1.3, h * 2.6 - uTime * uSpeed * 1.4));
    float r = mix(1.0, 0.45, h * h) * (0.92 + 0.42 * flicker * h);
    p.xz *= r;
    // The whole shell sways a little, like heat rising.
    p.x += sin(uTime * 1.7 + h * 3.0) * 0.05 * h * (0.5 + uPower);
    p.z += cos(uTime * 1.3 + h * 2.4) * 0.05 * h * (0.5 + uPower);
    vec4 world = modelMatrix * vec4(p, 1.0);
    vec3 n = normalize(mat3(modelMatrix) * normal);
    vec3 toCam = normalize(cameraPosition - world.xyz);
    // Brightest where the shell is seen edge-on: the silhouette burns, the middle stays clear.
    vRim = 1.0 - abs(dot(n, toCam));
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FLAME_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uPower;
  uniform float uSpeed;
  uniform float uOpacity;
  uniform float uCore;
  uniform float uCover;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vRim;
  ${NOISE}
  void main() {
    float h = vUv.y;
    // Tongues of flame: noise scrolling upward, eaten away more the higher it goes.
    vec2 q = vec2(vUv.x * 8.0 + sin(h * 3.0 + uTime) * 0.35, h * 2.4 - uTime * uSpeed);
    float n = fbm(q) * 0.8 + fbm(q * 2.3 + 4.1) * 0.3;
    float shape = n - h * (1.0 - uPower * 0.3) + 0.12;
    float body = smoothstep(0.02, 0.22, shape);
    float base = smoothstep(0.0, 0.1, h) * (1.0 - smoothstep(0.82, 1.0, h));
    // The silhouette burns; looking straight through the middle it's almost clear.
    float edge = pow(clamp(vRim, 0.0, 1.0), 2.0);
    float alpha = body * base * (0.03 + edge * 0.97) * uOpacity;
    if (alpha < 0.004) discard;
    // A hot, paler line where the tongue is thickest; brighter auras run hotter (and glow).
    float hot = smoothstep(0.18, 0.5, shape) * (1.0 - h) * uCore;
    vec3 col = uColor * (0.85 + uPower * 0.55) + vec3(hot) * (0.35 + uPower * 0.5);
    // Premultiplied: uCover is how much it hides what's behind (1 solid, 0 pure light).
    // Tips are pure light: covering there turns thin flame into dark smoke.
    gl_FragColor = vec4(col * alpha, alpha * uCover * (1.0 - h * 0.85));
  }
`;

/** Embers: soft round points that rise, drift and fade. */
const EMBER_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPower;
  uniform float uHeight;
  uniform float uSize;
  attribute float aSeed;
  varying float vFade;
  void main() {
    float speed = 0.22 + fract(aSeed * 7.13) * 0.25 + uPower * 0.3;
    float life = fract(aSeed + uTime * speed);
    float a = aSeed * 6.2831853 * 3.0 + uTime * (0.4 + fract(aSeed * 3.7) * 0.6);
    float r = 0.28 + fract(aSeed * 5.3) * 0.32 + life * 0.18;
    vec3 p = vec3(cos(a) * r, 0.1 + life * uHeight, sin(a) * r);
    p.x += sin(uTime * 2.0 + aSeed * 40.0) * 0.06;
    vFade = sin(life * 3.14159) * (0.6 + 0.4 * fract(aSeed * 11.0));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uSize * (0.6 + fract(aSeed * 9.1)) * (300.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

const EMBER_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uPower;
  varying float vFade;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    float a = smoothstep(0.5, 0.0, d) * vFade * uOpacity;
    if (a < 0.01) discard;
    vec3 col = mix(uColor, vec3(1.0), smoothstep(0.22, 0.0, d) * 0.6) * (1.1 + uPower * 0.9);
    gl_FragColor = vec4(col * a, a * 0.3);
  }
`;

/** The ground: a breathing ring, a soft pool of light and (when strong) pressure waves rolling out. */
const GROUND_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uPower;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    vec2 c = vUv - 0.5;
    float d = length(c) * 2.0;
    float pool = smoothstep(0.75, 0.0, d) * 0.16;
    float ringR = 0.62 + sin(uTime * 2.4) * 0.03;
    float ring = smoothstep(0.035, 0.0, abs(d - ringR)) * 0.9;
    // Runes: the ring broken into dashes that turn slowly.
    float ang = atan(c.y, c.x) + uTime * (0.25 + uPower * 0.5);
    float dash = step(0.35, fract(ang * 18.0 / 6.2831853));
    float runes = smoothstep(0.02, 0.0, abs(d - 0.74)) * dash * 0.6;
    // Pressure: rings rolling outward, only for strong auras.
    float wave = 0.0;
    float w = fract(uTime * 0.7);
    wave = smoothstep(0.05, 0.0, abs(d - w)) * (1.0 - w) * smoothstep(0.45, 0.8, uPower);
    float a = (pool + ring + runes + wave) * (1.0 - smoothstep(0.92, 1.0, d)) * uOpacity;
    if (a < 0.004) discard;
    gl_FragColor = vec4(uColor * (0.95 + uPower * 0.8) * a, a * 0.5);
  }
`;

const GROUND_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** Premultiplied: each shader's alpha says how much of the background it hides (0 is pure added light). */
function auraMaterial(vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquation: THREE.AddEquation,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

/** One tube shared by every flame (open, 1 m tall, 1 m radius, uv.y up the side). */
let tube: THREE.CylinderGeometry | null = null;
function flameTube() {
  tube ??= new THREE.CylinderGeometry(1, 1, 1, 28, 10, true).translate(0, 0.5, 0);
  return tube;
}

/**
 * Aura flame on its own (Legends' auras and corrupted invaders use it).
 * `power` 0–1: how tall, bright and fast it burns.
 */
export function AuraFlame({
  color,
  power,
  output = 1,
  radius = 0.5,
  height = 1.9,
  ground = true,
  hot = 1,
}: {
  color: string;
  power: number;
  output?: number;
  radius?: number;
  height?: number;
  ground?: boolean;
  /** How white-hot the thickest flame runs (1 a Legend's aura; lower for a dark, smoky burn). */
  hot?: number;
}) {
  const q = quality();
  const embers = Math.max(6, Math.round(34 * q.burst));
  const layers = q.burst < 0.5 ? 1 : 2;
  const shell = useRef<THREE.Mesh>(null);
  const core = useRef<THREE.Mesh>(null);
  const sparks = useRef<THREE.Points>(null);
  const floor = useRef<THREE.Mesh>(null);

  const uniforms = useMemo(() => {
    const c = new THREE.Color(color);
    const base = () => ({ uTime: { value: 0 }, uPower: { value: power }, uOpacity: { value: 1 }, uColor: { value: c } });
    return {
      shell: { ...base(), uSpeed: { value: 1 }, uCore: { value: 0.5 }, uCover: { value: 0.75 } },
      core: { ...base(), uSpeed: { value: 1.6 }, uCore: { value: 1 }, uCover: { value: 0.15 } },
      embers: { ...base(), uHeight: { value: 2 }, uSize: { value: 0.05 } },
      ground: base(),
    };
    // Colour is set below; power and output are set every frame.
  }, [color]);

  const mats = useMemo(
    () => ({
      shell: auraMaterial(FLAME_VERTEX, FLAME_FRAGMENT, uniforms.shell),
      core: auraMaterial(FLAME_VERTEX, FLAME_FRAGMENT, uniforms.core),
      embers: auraMaterial(EMBER_VERTEX, EMBER_FRAGMENT, uniforms.embers),
      ground: auraMaterial(GROUND_VERTEX, GROUND_FRAGMENT, uniforms.ground),
    }),
    [uniforms],
  );
  const emberGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(embers * 3), 3));
    const seeds = new Float32Array(embers);
    for (let i = 0; i < embers; i++) seeds[i] = (i * 0.6180339) % 1;
    g.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
    return g;
  }, [embers]);
  useEffect(() => () => emberGeo.dispose(), [emberGeo]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);

  // Each aura starts at its own moment, so a crowd doesn't flicker in step.
  const offset = useMemo(() => Math.random() * 100, []);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime + offset;
    const p = Math.max(0, Math.min(1, power));
    const out = Math.max(0, Math.min(1, output));
    const visible = out * (0.25 + p) > 0.02;
    for (const r of [shell, core, sparks, floor]) if (r.current) r.current.visible = visible;
    if (!visible) return;
    const breathe = 0.88 + 0.12 * Math.sin(t * 2.6);
    const set = (u: { uTime: THREE.IUniform; uPower: THREE.IUniform; uOpacity: THREE.IUniform }, opacity: number) => {
      u.uTime.value = t;
      u.uPower.value = p;
      u.uOpacity.value = opacity * out * breathe;
    };
    set(uniforms.shell, 0.45 + p * 0.4);
    uniforms.shell.uSpeed.value = 0.8 + p * 1.1;
    uniforms.shell.uCore.value = 0.5 * hot;
    uniforms.core.uCore.value = hot;
    set(uniforms.core, 0.22 + p * 0.38);
    uniforms.core.uSpeed.value = 1.3 + p * 1.5;
    set(uniforms.embers, 0.55 + p * 0.45);
    uniforms.embers.uHeight.value = height * (0.8 + p * 0.7);
    uniforms.embers.uSize.value = 0.035 + p * 0.03;
    set(uniforms.ground, 0.4 + p * 0.5);
    const tall = height * (0.55 + p * 0.65);
    shell.current?.scale.set(radius * (0.85 + p * 0.35), tall, radius * (0.85 + p * 0.35));
    core.current?.scale.set(radius * 0.62, tall * 0.78, radius * 0.62);
    floor.current?.scale.setScalar(radius * (2.4 + p * 1.2));
  });

  return (
    <group>
      <mesh ref={shell} geometry={flameTube()} material={mats.shell} frustumCulled={false} renderOrder={2} />
      {layers > 1 && <mesh ref={core} geometry={flameTube()} material={mats.core} frustumCulled={false} renderOrder={3} />}
      <points ref={sparks} geometry={emberGeo} material={mats.embers} frustumCulled={false} renderOrder={4} />
      {ground && (
        <mesh ref={floor} material={mats.ground} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]} renderOrder={1}>
          <planeGeometry args={[1, 1]} />
        </mesh>
      )}
    </group>
  );
}

/**
 * A Legend's aura. `strength` (their raw power: Strength + Mana + Intelligence)
 * or `level` sets how strongly it burns; `output` 0–1 is how much of it shows.
 */
export function PowerAura({ color, level, strength, output = 1 }: { color: string; level: number; strength?: number; output?: number }) {
  const force = Math.max(1, strength ?? Math.max(1, level) * 25);
  // A new Legend's aura is a gentle shimmer; a strong one roars (log scale, 0.12–1).
  const power = Math.min(1, Math.max(0.12, (Math.log2(force + 1) - 4) / 6));
  return <AuraFlame color={color} power={power} output={output} />;
}
