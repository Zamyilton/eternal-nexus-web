"use client";

import * as THREE from "three";

// The scene's light and mood for this frame: where the sun (or moon) is and
// its colour, how much dust hangs in the air, lightning, night, and any epic
// moment playing (a boss falling, a level-up). The sky and weather write it
// every frame; the dust, the camera, the dungeon's light and the 2D views
// read it. A plain mutable object: no React re-renders.

export type MomentKind = "levelup" | "bossKill" | "arrival";

export interface Moment {
  kind: MomentKind;
  /** performance.now() it began. */
  at: number;
  /** Length in ms. */
  ms: number;
}

export interface Look {
  /** Direction towards the main light (sun by day, moon by night), world space, normalised. */
  lightDir: THREE.Vector3;
  /** The main light's colour (dust catches it). */
  lightColor: THREE.Color;
  /** How bright the dust motes are (0 hidden). */
  motes: number;
  /** Lightning: 0–1. */
  flash: number;
  /** 0 day … 1 deep night. */
  night: number;
  /** The epic moment playing, if any. */
  moment: Moment | null;
  /** Underground (Terra): no sky. */
  underground: boolean;
}

export const look: Look = {
  lightDir: new THREE.Vector3(-0.45, 0.75, 0.38).normalize(),
  lightColor: new THREE.Color("#FFE2B0"),
  motes: 0.6,
  flash: 0,
  night: 0,
  moment: null,
  underground: false,
};

const MOMENT_MS: Record<MomentKind, number> = { levelup: 1600, bossKill: 2400, arrival: 2600 };

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Plays an epic moment on this screen only: the camera pushes in, effects and
 * animations slow for a beat, and letterbox bars slide in. Purely visual: the
 * game itself (the server, everyone else) never slows.
 */
export function cinematicMoment(kind: MomentKind) {
  if (reducedMotion()) return;
  look.moment = { kind, at: performance.now(), ms: MOMENT_MS[kind] };
}

/** 0 → 1 → 0 over the moment (quick in, held, slow out); 0 when none is playing. */
export function momentEnvelope(now = performance.now()): number {
  const m = look.moment;
  if (!m) return 0;
  const t = (now - m.at) / m.ms;
  if (t >= 1) {
    look.moment = null;
    return 0;
  }
  if (t < 0) return 0;
  const rise = Math.min(1, t / 0.12);
  const fall = Math.min(1, (1 - t) / 0.45);
  const k = Math.min(rise, fall);
  return k * k * (3 - 2 * k);
}

/**
 * How fast this screen's effects and animations play: below 1 for the slow
 * beat of an epic moment. Positions still follow the server in real time.
 */
export function visualTimeScale(now = performance.now()): number {
  // Hit-stop: a blow this Legend landed or took freezes the animation for a few frames (shared dungeon/hitFeel.ts).
  const stop = now < hitStopUntil ? 0.04 : 1;
  const m = look.moment;
  if (!m || m.kind === "arrival") return stop;
  return stop * (1 - 0.65 * momentEnvelope(now));
}

let hitStopUntil = 0;

/** Freezes this screen's animations and effects for `ms` (the server says how long, from how hard the blow was). */
export function hitStop(ms: number, now = performance.now()) {
  if (ms > 0) hitStopUntil = Math.max(hitStopUntil, now + Math.min(ms, 140));
}
