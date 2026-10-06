"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import type { AtmosphereFrame } from "./atmosphere";

// The sky over the capital: a dome drawn behind everything (it writes no
// depth, so the light shafts see it as open sky). Colours run from the
// horizon to the zenith for the time of day; the sun is a bright disc with a
// glow and a golden band along the horizon at dawn and dusk; at night stars
// come out (twinkling, hidden by cloud) and the moon shows its phase; cloud
// drifts with the wind and greys the sky in overcast weather and storms.

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform vec3 zenith;
uniform vec3 mid;
uniform vec3 horizon;
uniform vec3 sunDir;
uniform vec3 moonDir;
uniform float daylight;
uniform float golden;
uniform float night;
uniform float cloud;
uniform float storm;
uniform float moonLight;
uniform float moonPhase;
uniform float time;
uniform float flash;
uniform vec2 windDir;
uniform float stars;
varying vec3 vDir;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(vec3(i, 1.0));
  float b = hash(vec3(i + vec2(1.0, 0.0), 1.0));
  float c = hash(vec3(i + vec2(0.0, 1.0), 1.0));
  float d = hash(vec3(i + vec2(1.0, 1.0), 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  // The capital's original sky by day: horizon to a middle band just above it, then up to the zenith.
  vec3 col = h > 0.2 ? mix(mid, zenith, min(1.0, (h - 0.2) / 0.6)) : mix(horizon, mid, clamp((h + 0.05) / 0.25, 0.0, 1.0));
  // Below the horizon: the haze of the far land.
  col = mix(col, horizon * 0.55, smoothstep(0.0, -0.3, h));

  float sunUp = smoothstep(-0.25, 0.04, sunDir.y);
  float sd = max(dot(d, sunDir), 0.0);
  vec3 warm = vec3(1.0, 0.62, 0.32);
  vec3 white = vec3(1.0, 0.96, 0.88);
  vec3 glowCol = mix(warm, white, daylight * (1.0 - golden));
  float clear = 1.0 - cloud * 0.8;
  col += glowCol * (pow(sd, 6.0) * 0.28 + pow(sd, 48.0) * 0.55) * clear * sunUp;
  // Dawn and dusk: a golden band low along the horizon on the sun's side.
  vec2 flatD = normalize(d.xz + 1e-5);
  vec2 flatS = normalize(sunDir.xz + 1e-5);
  float side = pow(max(dot(flatD, flatS), 0.0), 2.5);
  col += warm * golden * side * smoothstep(0.42, -0.02, h) * 0.55 * clear;
  // The sun's disc.
  float disc = smoothstep(0.99935, 0.99965, sd);
  col = mix(col, white * 4.0, disc * (1.0 - cloud * 0.9) * smoothstep(-0.03, 0.02, sunDir.y) * step(-0.01, h));

  // Clouds: drifting with the wind, thicker and greyer as cover grows.
  if (h > -0.05) {
    vec2 uv = d.xz / (h + 0.18) * 1.6 + windDir * time * 0.012;
    float n = fbm(uv);
    // Clear skies keep the original look (the pack's own clouds only); cloud builds as cover grows.
    float cover = smoothstep(1.0 - cloud * 0.95, 1.12 - cloud * 0.6, n + cloud * 0.25) * smoothstep(0.2, 0.45, cloud);
    vec3 lit = mix(vec3(0.2, 0.23, 0.32), vec3(1.0), daylight);
    lit = mix(lit, warm * 1.1, golden * 0.6);
    lit = mix(lit, vec3(0.35, 0.38, 0.44) * (0.3 + 0.7 * daylight), storm);
    // Edges catch the sun.
    lit += glowCol * pow(sd, 8.0) * 0.5 * sunUp;
    col = mix(col, lit * (0.75 + 0.35 * n), cover * smoothstep(-0.05, 0.12, h) * 0.9);
  }

  // Stars: night only, behind the cloud, twinkling.
  if (night * stars > 0.01 && h > 0.0) {
    vec3 p = d * 260.0;
    vec3 cell = floor(p);
    float r = hash(cell);
    vec3 f = fract(p) - 0.5;
    float star = step(0.972, r) * smoothstep(0.18, 0.0, length(f));
    float tw = 0.55 + 0.45 * sin(time * (1.5 + r * 4.0) + r * 40.0);
    vec3 tint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.92, 0.8), hash(cell + 7.0));
    col += tint * star * tw * 1.6 * night * stars * (1.0 - cloud) * smoothstep(0.0, 0.2, h);
  }

  // The moon, with its phase lit from the side.
  float md = dot(d, moonDir);
  if (md > 0.998 && moonDir.y > -0.05) {
    vec3 right = normalize(cross(moonDir, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, moonDir);
    vec3 off = d - moonDir * md;
    vec2 q = vec2(dot(off, right), dot(off, up)) / 0.045;
    float r2 = dot(q, q);
    if (r2 < 1.0) {
      vec3 n = vec3(q, sqrt(1.0 - r2));
      float a = moonPhase * 6.2831853;
      vec3 L = vec3(sin(a), 0.0, -cos(a));
      float lit = smoothstep(-0.08, 0.08, dot(n, L));
      float spots = 0.85 + 0.15 * noise(q * 3.0 + 4.0);
      vec3 moonCol = vec3(0.92, 0.91, 0.86) * spots * (0.06 + 1.6 * lit);
      col = mix(col, moonCol, smoothstep(1.0, 0.92, r2) * (1.0 - cloud * 0.85));
    }
  }
  // The moon's halo.
  col += vec3(0.55, 0.65, 0.9) * pow(max(md, 0.0), 300.0) * 0.6 * night * moonLight * (1.0 - cloud * 0.6) * step(-0.05, moonDir.y);

  col += flash * vec3(0.7, 0.75, 0.9) * smoothstep(-0.1, 0.4, h);
  gl_FragColor = vec4(col, 1.0);
}`;

export function SkyDome({ frame, time }: { frame: AtmosphereFrame; time: { current: number } }) {
  const mesh = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: {
          zenith: { value: new THREE.Color() },
          mid: { value: new THREE.Color() },
          horizon: { value: new THREE.Color() },
          sunDir: { value: new THREE.Vector3() },
          moonDir: { value: new THREE.Vector3() },
          daylight: { value: 1 },
          golden: { value: 0 },
          night: { value: 0 },
          cloud: { value: 0 },
          storm: { value: 0 },
          moonLight: { value: 0 },
          moonPhase: { value: 0 },
          time: { value: 0 },
          flash: { value: 0 },
          windDir: { value: new THREE.Vector2(1, 0) },
          stars: { value: 1 },
        },
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        fog: false,
      }),
    [],
  );
  useFrame(({ camera }) => {
    const u = material.uniforms;
    u.zenith!.value.copy(frame.zenith);
    u.mid!.value.copy(frame.mid);
    u.horizon!.value.copy(frame.horizon);
    u.sunDir!.value.copy(frame.sunDir);
    u.moonDir!.value.copy(frame.moonDir);
    u.daylight!.value = frame.daylight;
    u.golden!.value = frame.golden;
    u.night!.value = frame.night;
    u.cloud!.value = frame.cloud;
    u.storm!.value = frame.storm;
    u.moonLight!.value = frame.moonLight;
    u.moonPhase!.value = frame.moonPhase;
    u.time!.value = time.current;
    u.flash!.value = frame.flash;
    u.windDir!.value.copy(frame.windDir);
    // The dome follows the camera, so it's always "at infinity".
    mesh.current?.position.copy(camera.position);
  });
  return (
    <mesh ref={mesh} material={material} renderOrder={-1000} frustumCulled={false}>
      <sphereGeometry args={[400, 32, 20]} />
    </mesh>
  );
}
