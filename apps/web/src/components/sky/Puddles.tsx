"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { HEX_W, hexDistance, worldToHex, type TownLayout } from "@eternal-nexus/shared";
import type { AtmosphereFrame } from "./atmosphere";

// Puddles on the capital's roads: they gather as the ground soaks and dry
// away after the rain. Each mirrors the sky's colour (brighter at a glancing
// angle), catches a glint of the sun, moon or lamps, and ripples while the
// rain falls.

const VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
varying float vSeed;
void main() {
  vUv = uv;
  // Each puddle's instance matrix places it; its seed rides in the matrix's spare corner.
  vSeed = instanceMatrix[0][3];
  // The plane lies in x/y; laid flat with -y as z so it faces up (and isn't culled as a back face).
  vec4 p = vec4(instanceMatrix[3].x + position.x, 0.035, instanceMatrix[3].z - position.y * 0.62, 1.0);
  vWorld = p.xyz;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

const FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uLight;
uniform vec3 uLightDir;
uniform float uWet;
uniform float uRain;
uniform float uTime;
uniform vec3 uCam;
varying vec2 vUv;
varying vec3 vWorld;
varying float vSeed;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec2 c = vUv - 0.5;
  // A soft, lumpy edge; puddles shrink from the edge as they dry.
  float wob = 0.06 * sin(atan(c.y, c.x) * 3.0 + vSeed * 20.0) + 0.04 * sin(atan(c.y, c.x) * 5.0 + vSeed * 7.0);
  float r = length(c) * 2.0 + wob;
  float size = 0.35 + 0.65 * uWet;
  float body = 1.0 - smoothstep(size - 0.18, size, r);
  if (body <= 0.0) discard;
  vec3 V = normalize(uCam - vWorld);
  float fres = pow(1.0 - max(V.y, 0.0), 3.0);
  vec3 sky = mix(uZenith, uHorizon, 0.35 + 0.65 * fres);
  // Ripples while it rains.
  float rip = 0.0;
  for (int i = 0; i < 3; i++) {
    vec2 cell = floor(vUv * 3.0) + float(i) * 7.3 + vSeed * 11.0;
    float t = fract(uTime * 1.3 + hash(cell));
    vec2 o = vec2(hash(cell + 1.3), hash(cell + 2.7)) - 0.5;
    float d = length(fract(vUv * 3.0) - 0.5 - o * 0.5);
    rip += smoothstep(0.03, 0.0, abs(d - t * 0.45)) * (1.0 - t);
  }
  vec3 Hh = normalize(uLightDir + V);
  float glint = pow(max(Hh.y, 0.0), 220.0) * 2.5;
  // Darker in the middle (depth), the sky's colour towards the rim and at glancing angles.
  float deep = 1.0 - smoothstep(0.0, size, r);
  vec3 col = sky * (0.55 + 0.25 * fres - 0.15 * deep) + uLight * glint + vec3(0.6, 0.7, 0.8) * rip * uRain * 0.25;
  gl_FragColor = vec4(col, body * (0.32 + 0.38 * fres) * min(1.0, uWet * 1.6));
}`;

export function Puddles({ layout, frame }: { layout: TownLayout; frame: AtmosphereFrame }) {
  const mesh = useMemo(() => {
    // Two or three puddles on each road tile inside the town, off-centre, sizes varied.
    const spots: number[] = [];
    let seed = 17;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (const t of layout.tiles) {
      if (!t.model.startsWith("hex_road")) continue;
      if (hexDistance(worldToHex(t.x, t.z)) > 5) continue;
      const n = 1 + Math.floor(rand() * 2);
      for (let i = 0; i < n; i++) {
        const a = rand() * Math.PI * 2;
        const d = rand() * HEX_W * 0.16;
        spots.push(t.x + Math.cos(a) * d, t.z + Math.sin(a) * d, rand());
      }
    }
    const count = spots.length / 3;
    const g = new THREE.PlaneGeometry(2.4, 2.4);
    const m = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uLight: { value: new THREE.Color() },
        uLightDir: { value: new THREE.Vector3() },
        uWet: { value: 0 },
        uRain: { value: 0 },
        uTime: { value: 0 },
        uCam: { value: new THREE.Vector3() },
      },
      transparent: true,
      depthWrite: false,
    });
    // An instanced mesh draws them all at once; the shader places each from its matrix.
    const mesh = new THREE.InstancedMesh(g, m, count);
    const at = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      at.makeTranslation(spots[i * 3]!, 0, spots[i * 3 + 1]!);
      at.elements[3] = spots[i * 3 + 2]!;
      mesh.setMatrixAt(i, at);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    return mesh;
  }, [layout]);
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    },
    [mesh],
  );
  useFrame(({ camera, clock }) => {
    const wet = frame.wet;
    mesh.visible = wet > 0.02;
    if (!mesh.visible) return;
    const u = (mesh.material as THREE.ShaderMaterial).uniforms;
    u.uZenith!.value.copy(frame.zenith);
    u.uHorizon!.value.copy(frame.horizon);
    u.uLight!.value.copy(frame.lightColor).multiplyScalar(Math.min(1.5, frame.lightIntensity));
    u.uLightDir!.value.copy(frame.lightDir);
    u.uWet!.value = wet;
    u.uRain!.value = frame.rain;
    u.uTime!.value = clock.elapsedTime;
    u.uCam!.value.copy(camera.position);
  });
  return <primitive object={mesh} />;
}
