"use client";

// Secondary motion for every Legend (the player, other Legends, Denizens):
// the body leans into speed and banks into turns, squashes on landing and
// stretches as it leaves the ground, and kicks up dust when running, stopping
// hard or landing. Worked out from how the avatar actually moves on screen,
// so it needs nothing from the server and looks the same for everyone.

import { createPortal, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { quality } from "../fx/quality";

/* ---------- Lean, bank, squash ---------- */

export interface MotionState {
  has: boolean;
  px: number;
  pz: number;
  yaw: number;
  /** Smoothed speed forward / sideways (m/s) and forward acceleration (m/s²). */
  fwd: number;
  acc: number;
  yawRate: number;
  lean: number;
  bank: number;
  /** Squash-and-stretch spring: 0 at rest, + squashed, − stretched. */
  squash: number;
  squashV: number;
  wasAir: boolean;
  fall: number;
  lastLift: number;
  dustAt: number;
}

export const newMotion = (): MotionState => ({
  has: false, px: 0, pz: 0, yaw: 0, fwd: 0, acc: 0, yawRate: 0, lean: 0, bank: 0,
  squash: 0, squashV: 0, wasAir: false, fall: 0, lastLift: 0, dustAt: 0,
});

const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler(0, 0, 0, "YXZ");

/** Lean forward this much per m/s of speed, and per m/s² of acceleration (radians). */
const LEAN_SPEED = 0.022;
const LEAN_ACCEL = 0.012;
const MAX_LEAN = 0.2;
const BANK = 0.028;
const MAX_BANK = 0.16;

export interface DustApi {
  puff: (x: number, z: number, count: number, spread: number, up: number) => void;
}

/**
 * Moves `lean` (a group wrapping the body, pivoting at the feet) for this frame.
 * `root` is the avatar's outermost group (its world position is the feet).
 */
export function stepMotion(
  m: MotionState,
  root: THREE.Object3D,
  lean: THREE.Object3D,
  lift: number,
  dt: number,
  calm: boolean,
  dust: DustApi | null,
) {
  root.getWorldPosition(tmpPos);
  root.getWorldQuaternion(tmpQuat);
  tmpEuler.setFromQuaternion(tmpQuat, "YXZ");
  const yaw = tmpEuler.y;
  if (!m.has || dt <= 0) {
    m.has = true;
    m.px = tmpPos.x;
    m.pz = tmpPos.z;
    m.yaw = yaw;
    m.lastLift = lift;
    return;
  }
  let dx = tmpPos.x - m.px, dz = tmpPos.z - m.pz;
  // A teleport (respawn, entering a floor) is not movement.
  if (dx * dx + dz * dz > 9) dx = dz = 0;
  m.px = tmpPos.x;
  m.pz = tmpPos.z;
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const fwdNow = calm ? 0 : (dx * sin + dz * cos) / dt;
  let dyaw = yaw - m.yaw;
  dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
  m.yaw = yaw;
  // Smoothed, so network jitter on other Legends doesn't make them twitch.
  const k = 1 - Math.exp(-dt * 10);
  const prevFwd = m.fwd;
  m.fwd += (fwdNow - m.fwd) * k;
  m.acc += ((m.fwd - prevFwd) / dt - m.acc) * (1 - Math.exp(-dt * 6));
  m.yawRate += ((calm ? 0 : dyaw / dt) - m.yawRate) * k;

  const air = lift > 0.02;
  const wantLean = THREE.MathUtils.clamp(m.fwd * LEAN_SPEED + m.acc * LEAN_ACCEL, -MAX_LEAN * 0.6, MAX_LEAN) * (air ? 0.4 : 1);
  const wantBank = THREE.MathUtils.clamp(-m.yawRate * Math.abs(m.fwd) * BANK, -MAX_BANK, MAX_BANK) * (air ? 0.3 : 1);
  const s = 1 - Math.exp(-dt * 9);
  m.lean += (wantLean - m.lean) * s;
  m.bank += (wantBank - m.bank) * s;

  // Squash and stretch: stretch while rising fast, a squash on landing proportional to the fall.
  const vy = (lift - m.lastLift) / dt;
  m.lastLift = lift;
  if (air) {
    m.fall = Math.min(m.fall, vy);
    m.squash += (THREE.MathUtils.clamp(-vy * 0.012, -0.08, 0.04) - m.squash) * s;
  } else if (m.wasAir) {
    const hit = Math.min(1, -m.fall / 9);
    m.squash = Math.max(m.squash, 0.06 + hit * 0.14);
    if (dust && hit > 0.15) dust.puff(tmpPos.x, tmpPos.z, Math.round(4 + hit * 8), 0.35, 0.5);
    m.fall = 0;
  }
  m.wasAir = air;
  // A damped spring back to rest (a little overshoot reads as weight).
  const accel = -m.squash * 260 - m.squashV * 18;
  m.squashV += accel * dt;
  m.squash += m.squashV * dt;
  if (!air && Math.abs(m.squash) < 1e-4 && Math.abs(m.squashV) < 1e-3) m.squash = m.squashV = 0;

  lean.rotation.set(m.lean, 0, m.bank);
  const sy = 1 - m.squash;
  const sxz = 1 + m.squash * 0.55;
  lean.scale.set(sxz, sy, sxz);

  // Dust from running feet, and a burst on a hard stop or a sharp turn at speed.
  if (dust && !air && !calm) {
    const now = performance.now();
    const speed = Math.abs(m.fwd);
    if (speed > 4.2 && now - m.dustAt > 110) {
      m.dustAt = now;
      dust.puff(tmpPos.x - sin * 0.25, tmpPos.z - cos * 0.25, 1, 0.12, 0.25);
    } else if ((m.acc < -14 || Math.abs(m.yawRate * speed) > 30) && now - m.dustAt > 250) {
      m.dustAt = now;
      dust.puff(tmpPos.x + sin * 0.2, tmpPos.z + cos * 0.2, 3, 0.25, 0.3);
    }
  }
}

/* ---------- Dust ---------- */

const DUST_VERTEX = /* glsl */ `
  attribute float aLife;
  attribute float aSize;
  varying float vLife;
  void main() {
    vLife = aLife;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    // Puffs grow as they fade.
    gl_PointSize = aSize * (1.0 + (1.0 - aLife) * 1.6) * (300.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;
const DUST_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying float vLife;
  void main() {
    if (vLife <= 0.0) discard;
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.1, d) * vLife * vLife * 0.55;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
  }
`;

const DUST_MAX = 28;
const DUST_LIFE = 0.75;

/**
 * A small pool of dust puffs in world space (drawn in the scene, not on the
 * Legend, so puffs stay where they were kicked up). Off on Low graphics.
 */
export function Dust({ api, color = "#D9C7A0" }: { api: RefObject<DustApi | null>; color?: string }) {
  const scene = useThree((s) => s.scene);
  const points = useRef<THREE.Points>(null);
  const state = useMemo(() => ({ vx: new Float32Array(DUST_MAX * 3), age: new Float32Array(DUST_MAX).fill(DUST_LIFE), next: 0, alive: 0 }), []);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(DUST_MAX * 3), 3));
    g.setAttribute("aLife", new THREE.BufferAttribute(new Float32Array(DUST_MAX), 1));
    const sizes = new Float32Array(DUST_MAX);
    for (let i = 0; i < DUST_MAX; i++) sizes[i] = 0.12 + ((i * 0.618) % 1) * 0.1;
    g.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    return g;
  }, []);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: DUST_VERTEX,
        fragmentShader: DUST_FRAGMENT,
        uniforms: { uColor: { value: new THREE.Color(color) } },
        transparent: true,
        depthWrite: false,
      }),
    [color],
  );
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => mat.dispose(), [mat]);

  useEffect(() => {
    api.current = {
      puff: (x, z, count, spread, up) => {
        if (!quality().dust) return;
        const pos = geo.getAttribute("position") as THREE.BufferAttribute;
        for (let n = 0; n < count; n++) {
          const i = state.next;
          state.next = (state.next + 1) % DUST_MAX;
          const a = Math.random() * Math.PI * 2;
          const r = spread * (0.4 + Math.random() * 0.6);
          pos.setXYZ(i, x + Math.cos(a) * r * 0.4, 0.06, z + Math.sin(a) * r * 0.4);
          state.vx[i * 3] = Math.cos(a) * r * 2.2;
          state.vx[i * 3 + 1] = up * (0.5 + Math.random() * 0.7);
          state.vx[i * 3 + 2] = Math.sin(a) * r * 2.2;
          state.age[i] = 0;
        }
        state.alive = DUST_LIFE;
        if (points.current) points.current.visible = true;
      },
    };
    return () => {
      api.current = null;
    };
  }, [api, geo, state]);

  useFrame((_, rawDt) => {
    const p = points.current;
    if (!p || !p.visible) return;
    const dt = Math.min(rawDt, 0.1);
    state.alive -= dt;
    if (state.alive <= 0) {
      p.visible = false;
      return;
    }
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const life = geo.getAttribute("aLife") as THREE.BufferAttribute;
    const drag = Math.exp(-dt * 4);
    for (let i = 0; i < DUST_MAX; i++) {
      const age = (state.age[i] = Math.min(DUST_LIFE, state.age[i]! + dt));
      life.setX(i, 1 - age / DUST_LIFE);
      if (age >= DUST_LIFE) continue;
      state.vx[i * 3]! *= drag;
      state.vx[i * 3 + 1]! *= drag;
      state.vx[i * 3 + 2]! *= drag;
      pos.setXYZ(i, pos.getX(i) + state.vx[i * 3]! * dt, pos.getY(i) + state.vx[i * 3 + 1]! * dt, pos.getZ(i) + state.vx[i * 3 + 2]! * dt);
    }
    pos.needsUpdate = true;
    life.needsUpdate = true;
  });

  return createPortal(<points ref={points} geometry={geo} material={mat} frustumCulled={false} visible={false} renderOrder={1} />, scene);
}
