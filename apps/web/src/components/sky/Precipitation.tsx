"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { AtmosphereFrame } from "./atmosphere";

// Rain: falling streaks slanted by the wind, in a box that travels with the
// camera (drops stay put in the world as the camera moves; the box wraps),
// and splash rings blooming on the ground. Everything moves on the GPU; the
// CPU only sets a few numbers a frame. How much rain shows is the weather's
// rain amount times the graphics setting's budget.

const BOX = 24;
const HEIGHT = 20;
/** A number as a GLSL float literal. */
const glf = (n: number) => n.toFixed(2);

const RAIN_VERT = /* glsl */ `
uniform vec3 uCam;
uniform float uTime;
uniform vec2 uWind;
attribute vec3 aSeed;
attribute float aEnd;
varying float vFade;
void main() {
  float speed = 17.0 + 6.0 * aSeed.z;
  float y = mod(aSeed.y * ${glf(HEIGHT)} - uTime * speed, ${glf(HEIGHT)});
  // Drops keep their place in the world; the box wraps around the camera.
  float x = uCam.x + (fract(aSeed.x - uCam.x / ${glf(2 * BOX)}) - 0.5) * ${glf(2 * BOX)};
  float z = uCam.z + (fract(aSeed.z * 1.37 - uCam.z / ${glf(2 * BOX)}) - 0.5) * ${glf(2 * BOX)};
  vec3 slant = normalize(vec3(uWind.x * 0.55, -1.0, uWind.y * 0.55));
  vec3 p = vec3(x, y, z) - slant * y * 0.0;
  p.xz += uWind * 0.55 * (${glf(HEIGHT)} - y) * 0.15;
  // The top of each streak trails behind its bottom.
  p -= slant * aEnd * (0.55 + 0.35 * aSeed.y);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vFade = (1.0 - smoothstep(${glf(BOX * 0.55)}, ${glf(BOX)}, length(p.xz - uCam.xz))) * smoothstep(0.0, 1.5, y);
  gl_Position = projectionMatrix * mv;
}`;

const RAIN_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying float vFade;
void main() {
  gl_FragColor = vec4(uColor, uAlpha * vFade);
}`;

const SPLASH_VERT = /* glsl */ `
uniform vec3 uCam;
uniform float uTime;
attribute vec4 aSeed;
varying vec2 vUv;
varying float vLife;
float hash(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  float period = 0.55 + aSeed.w * 0.35;
  float t = uTime / period + aSeed.z;
  float cycle = floor(t);
  vLife = fract(t);
  // A new spot every cycle, near the camera.
  float hx = hash(aSeed.x * 91.7 + cycle * 13.1);
  float hz = hash(aSeed.y * 57.3 + cycle * 7.7);
  float x = uCam.x + (hx - 0.5) * ${glf(1.6 * BOX)};
  float z = uCam.z + (hz - 0.5) * ${glf(1.6 * BOX)};
  float r = 0.04 + 0.15 * vLife;
  vUv = uv;
  vec3 p = vec3(x + position.x * r, 0.03, z - position.y * r);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const SPLASH_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec2 vUv;
varying float vLife;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float ring = smoothstep(0.62, 0.86, d) * (1.0 - smoothstep(0.86, 1.0, d));
  gl_FragColor = vec4(uColor, ring * uAlpha * (1.0 - vLife));
}`;

export function Rain({ frame, count, ground = true }: { frame: AtmosphereFrame; count: number; ground?: boolean }) {
  const rain = useMemo(() => {
    const seeds = new Float32Array(count * 2 * 3);
    const ends = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const s = [Math.random(), Math.random(), Math.random()];
      for (let e = 0; e < 2; e++) {
        seeds.set(s, (i * 2 + e) * 3);
        ends[i * 2 + e] = e;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(count * 2 * 3), 3));
    g.setAttribute("aSeed", new THREE.Float32BufferAttribute(seeds, 3));
    g.setAttribute("aEnd", new THREE.Float32BufferAttribute(ends, 1));
    g.setDrawRange(0, 0);
    const m = new THREE.ShaderMaterial({
      vertexShader: RAIN_VERT,
      fragmentShader: RAIN_FRAG,
      uniforms: {
        uCam: { value: new THREE.Vector3() },
        uTime: { value: 0 },
        uWind: { value: new THREE.Vector2() },
        uColor: { value: new THREE.Color("#C9D6E6") },
        uAlpha: { value: 0.4 },
      },
      transparent: true,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(g, m);
    lines.frustumCulled = false;
    lines.renderOrder = 5;
    return lines;
  }, [count]);

  const splashCount = Math.round(count * 0.12);
  const splashes = useMemo(() => {
    const g = new THREE.PlaneGeometry(2, 2);
    const seeds = new Float32Array(Math.max(1, splashCount) * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    g.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 4));
    const m = new THREE.ShaderMaterial({
      vertexShader: SPLASH_VERT,
      fragmentShader: SPLASH_FRAG,
      uniforms: {
        uCam: { value: new THREE.Vector3() },
        uTime: { value: 0 },
        uColor: { value: new THREE.Color("#DCE6F2") },
        uAlpha: { value: 0.5 },
      },
      transparent: true,
      depthWrite: false,
    });
    const mesh = new THREE.InstancedMesh(g, m, Math.max(1, splashCount));
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    return mesh;
  }, [splashCount]);

  useEffect(
    () => () => {
      rain.geometry.dispose();
      (rain.material as THREE.Material).dispose();
      splashes.geometry.dispose();
      (splashes.material as THREE.Material).dispose();
      splashes.dispose();
    },
    [rain, splashes],
  );

  useFrame(({ camera, clock }) => {
    const amount = frame.rain;
    const drops = Math.floor(count * amount);
    rain.geometry.setDrawRange(0, drops * 2);
    rain.visible = drops > 0;
    const u = (rain.material as THREE.ShaderMaterial).uniforms;
    u.uCam!.value.copy(camera.position);
    u.uTime!.value = clock.elapsedTime;
    u.uWind!.value.copy(frame.windDir).multiplyScalar(frame.wind * 1.6);
    // Pale by day, dim blue at night, white in a lightning flash.
    (u.uColor!.value as THREE.Color).setRGB(0.78, 0.83, 0.9).multiplyScalar(0.35 + 0.65 * frame.daylight + frame.night * 0.1 + frame.flash);
    u.uAlpha!.value = 0.22 + 0.25 * amount;

    const s = (splashes.material as THREE.ShaderMaterial).uniforms;
    splashes.count = ground ? Math.floor(splashCount * amount) : 0;
    splashes.visible = ground && amount > 0.05;
    s.uCam!.value.copy(camera.position);
    s.uTime!.value = clock.elapsedTime;
    (s.uColor!.value as THREE.Color).setRGB(0.86, 0.9, 0.95).multiplyScalar(0.4 + 0.6 * frame.daylight + frame.flash);
    s.uAlpha!.value = 0.18 + 0.17 * amount;
  });

  return (
    <>
      <primitive object={rain} />
      <primitive object={splashes} />
    </>
  );
}
