"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { UNDERGROUND_LOOK, type Arena } from "@eternal-nexus/shared";
import { skyAt } from "@/lib/sky";
import { playThunder } from "@/lib/sound";
import { look } from "../fx/look";
import { useQuality } from "../fx/quality";
import { Motes } from "./Motes";
import { activeSky } from "./activeSky";
import { Atmosphere } from "./atmosphere";
import { worldUniforms } from "./wind";

// Terra's dungeon lies under Terra's sky, so its weather arrives as
// atmosphere (packages/shared world/sky.ts UNDERGROUND_LOOK):
//   clear → still air, dust hanging in the light;
//   overcast → cold draughts (dust drifts faster, flames lean);
//   rain → water dripping from above, a damp mist and a wet sheen on the floor;
//   storm → tremors: thunder above shakes the floor and dust down from the ceiling;
//   fog → a low mist crawling across the floor;
//   Harmattan haze → fine golden dust blowing down from the surface.
// Shafts of daylight (moonlight at night) fall through cracks overhead, and
// how far a Legend can see closes in with the atmosphere.

const DRIP_VERT = /* glsl */ `
uniform float uTime;
attribute vec4 aSeed;
varying float vA;
void main() {
  float period = 1.4 + aSeed.w * 1.6;
  float t = fract(uTime / period + aSeed.z);
  float y = 7.0 * (1.0 - t * t);
  vec3 p = vec3(position.x + aSeed.x, y + position.y * 0.35, position.z + aSeed.y);
  vA = smoothstep(0.0, 0.1, t) * smoothstep(1.0, 0.92, t);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const DRIP_FRAG = /* glsl */ `
uniform float uAlpha;
varying float vA;
void main() { gl_FragColor = vec4(0.75, 0.85, 0.95, vA * uAlpha); }`;

const MIST_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAlpha;
uniform vec3 uColor;
varying vec2 vUv;
varying vec3 vWorld;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 p = vWorld.xz * 0.18;
  float n = noise(p + vec2(uTime * 0.05, uTime * 0.03)) * 0.6 + noise(p * 2.3 - vec2(uTime * 0.07, 0.0)) * 0.4;
  float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x) * smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
  gl_FragColor = vec4(uColor, smoothstep(0.25, 0.85, n) * edge * uAlpha);
}`;

const MIST_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const BEAM_VERT = /* glsl */ `
varying float vH;
varying vec3 vN;
varying vec3 vV;
void main() {
  vH = position.y;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const BEAM_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uTime;
varying float vH;
varying vec3 vN;
varying vec3 vV;
void main() {
  // Brightest at the core of the shaft (facing the camera), fading towards the floor and the edges.
  float core = pow(abs(dot(vN, vV)), 1.6);
  float fall = smoothstep(-0.5, 0.4, vH);
  float shimmer = 0.85 + 0.15 * sin(uTime * 1.7 + vH * 3.0);
  gl_FragColor = vec4(uColor, core * fall * uAlpha * shimmer);
}`;

const MOONLIGHT = new THREE.Color("#9FB4FF");

/** Places light shafts and drips on the arena floor (seeded by the floor, so everyone sees the same cracks). */
function spots(arena: Arena, n: number, seed: number) {
  let s = (arena.floor * 7919 + seed) % 2147483647 || 1;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  return Array.from({ length: n }, () => ({
    x: (rand() * 2 - 1) * arena.halfW * 0.75,
    z: (rand() * 2 - 1) * arena.halfD * 0.75,
    r: rand(),
  }));
}

export function Underground({
  arena,
  focus,
  shake,
  fogNear,
  fogFar,
}: {
  arena: Arena;
  focus: RefObject<THREE.Object3D | null>;
  shake: RefObject<number>;
  /** The band's own fog distances (the atmosphere can only close them in). */
  fogNear: number;
  fogFar: number;
}) {
  const q = useQuality();
  const scene = useThree((s) => s.scene);
  const atmosphere = useMemo(() => new Atmosphere(), []);
  const tremorAt = useRef(8);

  useEffect(() => {
    activeSky.frame = atmosphere.f;
    activeSky.zone = "terra";
    look.underground = true;
    // Thunder above: muffled by the rock, with the floor shaking a beat later.
    atmosphere.onThunder = (delay, loudness) => playThunder(delay + 0.3, loudness * 0.6);
    return () => {
      atmosphere.onThunder = null;
      if (activeSky.frame === atmosphere.f) activeSky.frame = null;
      look.underground = false;
    };
  }, [atmosphere]);

  /* Light shafts through cracks overhead. */
  const beams = useMemo(() => {
    const n = q.level === "low" ? 1 : q.level === "medium" ? 2 : 3;
    const material = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      uniforms: { uColor: { value: new THREE.Color("#FFE2B0") }, uAlpha: { value: 0.2 }, uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const geometry = new THREE.CylinderGeometry(0.5, 1.4, 9, 16, 1, true).translate(0, 4.5, 0);
    const group = new THREE.Group();
    for (const s of spots(arena, n, 11)) {
      const m = new THREE.Mesh(geometry, material);
      m.position.set(s.x, 0, s.z);
      m.rotation.z = (s.r - 0.5) * 0.35;
      m.rotation.x = (s.r - 0.5) * 0.2;
      group.add(m);
    }
    return { group, material, geometry };
  }, [arena, q.level]);

  /* Drips (rain above), splashing down from the dark. */
  const drips = useMemo(() => {
    const count = q.level === "low" ? 24 : q.level === "medium" ? 70 : 140;
    const g = new THREE.BoxGeometry(0.025, 0.4, 0.025);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      seeds[i * 4] = (Math.random() * 2 - 1) * arena.halfW;
      seeds[i * 4 + 1] = (Math.random() * 2 - 1) * arena.halfD;
      seeds[i * 4 + 2] = Math.random();
      seeds[i * 4 + 3] = Math.random();
    }
    g.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 4));
    const m = new THREE.ShaderMaterial({
      vertexShader: DRIP_VERT,
      fragmentShader: DRIP_FRAG,
      uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 } },
      transparent: true,
      depthWrite: false,
    });
    const mesh = new THREE.InstancedMesh(g, m, count);
    mesh.frustumCulled = false;
    return mesh;
  }, [arena, q.level]);

  /* A low mist across the floor (fog above; damp after rain). */
  const mist = useMemo(() => {
    const m = new THREE.ShaderMaterial({
      vertexShader: MIST_VERT,
      fragmentShader: MIST_FRAG,
      uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 }, uColor: { value: new THREE.Color("#B9C2D6") } },
      transparent: true,
      depthWrite: false,
    });
    const group = new THREE.Group();
    for (const [y, s] of [
      [0.25, 1],
      [0.6, 0.85],
    ] as const) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(arena.halfW * 2.4 * s, arena.halfD * 2.4 * s), m);
      plane.rotation.x = -Math.PI / 2;
      plane.position.y = y;
      plane.renderOrder = 3;
      group.add(plane);
    }
    return { group, m };
  }, [arena]);

  useEffect(
    () => () => {
      beams.geometry.dispose();
      beams.material.dispose();
      drips.geometry.dispose();
      (drips.material as THREE.Material).dispose();
      drips.dispose();
      mist.m.dispose();
      mist.group.children.forEach((c) => (c as THREE.Mesh).geometry.dispose());
    },
    [beams, drips, mist],
  );

  useFrame(({ clock }, dt) => {
    const now = skyAt("terra");
    atmosphere.update(Math.min(dt, 0.1), now);
    const f = atmosphere.f;
    const kind = now.kind;
    const under = UNDERGROUND_LOOK;
    const k = now.look.k;
    const vis = under[now.weather.from].visibility + (under[now.weather.to].visibility - under[now.weather.from].visibility) * k;
    const haze = under[now.weather.from].haze + (under[now.weather.to].haze - under[now.weather.from].haze) * k;
    const t = clock.elapsedTime;

    // How far a Legend can see: the band's own gloom, closed in further by the atmosphere.
    const fog = scene.fog as THREE.Fog | null;
    if (fog) {
      fog.far = Math.min(fogFar, vis);
      fog.near = Math.min(fogNear, fog.far * 0.4);
    }

    // Wind below: draughts in overcast, gusts with storms; damp after rain.
    worldUniforms.uWindTime.value = t;
    worldUniforms.uWind.value = 0.15 + 0.4 * f.wind;
    worldUniforms.uWet.value = Math.min(0.7, f.wet);

    // Shafts: daylight, golden at dawn and dusk, moonlight at night, dimmed by cloud; flashing with lightning.
    const sunUp = f.sunDir.y > -0.02;
    const shaft = beams.material.uniforms;
    (shaft.uColor!.value as THREE.Color).copy(sunUp ? f.lightColor : MOONLIGHT);
    shaft.uAlpha!.value =
      (sunUp ? 0.14 + 0.08 * f.golden : 0.06 * (0.4 + f.moonLight)) * (1 - 0.6 * f.cloud) * (0.7 + haze * 0.9) + f.flash * 0.25;
    shaft.uTime!.value = t;

    // Drips: rain or storm above.
    const wetAbove = kind === "rain" || kind === "storm" ? f.rain : 0;
    (drips.material as THREE.ShaderMaterial).uniforms.uTime!.value = t;
    (drips.material as THREE.ShaderMaterial).uniforms.uAlpha!.value = 0.55 * wetAbove;
    drips.visible = wetAbove > 0.05;

    // Mist: thick with fog above, a little after rain.
    const mistK = kind === "fog" ? 0.55 : kind === "rain" || kind === "storm" ? 0.22 : kind === "haze" ? 0.18 : 0.06;
    mist.m.uniforms.uTime!.value = t;
    mist.m.uniforms.uAlpha!.value = mistK * (0.6 + 0.4 * Math.min(1, k + 0.5));
    (mist.m.uniforms.uColor!.value as THREE.Color).set(kind === "haze" ? "#C9A46A" : "#B9C2D6").multiplyScalar(0.55 + 0.45 * f.daylight);
    mist.group.visible = mistK > 0.05;

    // Tremors: in a storm, the floor shakes now and then (gently: never enough to spoil aim).
    if (kind === "storm") {
      tremorAt.current -= dt;
      if (tremorAt.current <= 0) {
        tremorAt.current = 9 + Math.random() * 12;
        if (shake.current !== null) shake.current = Math.min(30, (shake.current ?? 0) + 1.6);
        playThunder(0.05, 0.45);
      }
    }

    // The dust and the dungeon's light read this.
    look.motes = (kind === "haze" ? 1 : kind === "clear" || kind === "overcast" ? 0.65 : 0.4) * (0.6 + haze);
    look.lightColor.copy(sunUp ? f.lightColor : MOONLIGHT);
    look.flash = f.flash * 0.35;
    look.night = f.night * 0.6;
  });

  return (
    <>
      <primitive object={beams.group} />
      <primitive object={drips} />
      <primitive object={mist.group} />
      {q.motes > 0 && <Motes count={Math.round(q.motes * 0.8)} focus={focus} />}
    </>
  );
}
