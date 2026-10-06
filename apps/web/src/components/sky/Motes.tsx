"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, type RefObject } from "react";
import * as THREE from "three";
import { look } from "../fx/look";

// Dust motes drifting in the air around the Legend. They sparkle when you
// look towards the light (sunbeams through the trees, a lamp at night, a
// shaft from the dungeon's ceiling) and all but vanish with your back to
// it, like dust in a real beam. Thicker in haze and fog, none in heavy rain.

const VERT = /* glsl */ `
uniform vec3 uCenter;
uniform float uTime;
uniform float uSize;
attribute vec4 aSeed;
varying float vTw;
void main() {
  vec3 box = vec3(14.0, 6.0, 14.0);
  vec3 drift = vec3(sin(uTime * 0.13 + aSeed.w * 6.0), cos(uTime * 0.11 + aSeed.x * 5.0) * 0.5 + 0.15, sin(uTime * 0.09 + aSeed.y * 4.0)) * 0.8;
  vec3 local = aSeed.xyz * box + drift * uTime * 0.05;
  vec3 p = uCenter + (fract((local - uCenter) / box) - 0.5) * box;
  p.y = 0.3 + fract(aSeed.y + uTime * 0.004 * (aSeed.w - 0.5)) * box.y;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vTw = 0.6 + 0.4 * sin(uTime * (1.0 + aSeed.w * 2.0) + aSeed.x * 30.0);
  gl_PointSize = uSize * (0.6 + aSeed.w) / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying float vTw;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(uColor, a * uAlpha * vTw);
}`;

const WHITE = new THREE.Color("#FFFFFF");

export function Motes({ count, focus, color = "#FFE6B8" }: { count: number; focus: RefObject<THREE.Object3D | null>; color?: string }) {
  const points = useMemo(() => {
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute("aSeed", new THREE.Float32BufferAttribute(seeds, 4));
    const m = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uCenter: { value: new THREE.Vector3() },
        uTime: { value: 0 },
        uSize: { value: 40 },
        uColor: { value: new THREE.Color(color) },
        uAlpha: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const p = new THREE.Points(g, m);
    p.frustumCulled = false;
    return p;
  }, [count, color]);
  useEffect(
    () => () => {
      points.geometry.dispose();
      (points.material as THREE.Material).dispose();
    },
    [points],
  );
  const fwd = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, clock, size }) => {
    const u = (points.material as THREE.ShaderMaterial).uniforms;
    const at = focus.current?.position ?? camera.position;
    u.uCenter!.value.set(at.x, 0, at.z);
    u.uTime!.value = clock.elapsedTime;
    u.uSize!.value = size.height * 0.028;
    camera.getWorldDirection(fwd);
    // Backlit dust shows; with the light behind you it fades away.
    const toward = look.underground ? 0.7 : THREE.MathUtils.smoothstep(fwd.dot(look.lightDir), -0.3, 0.8);
    u.uAlpha!.value = look.motes * (0.04 + 0.96 * toward * toward) * 0.45;
    (u.uColor!.value as THREE.Color).copy(look.lightColor).lerp(WHITE, 0.3);
    points.visible = u.uAlpha!.value > 0.01;
  });
  return <primitive object={points} />;
}
