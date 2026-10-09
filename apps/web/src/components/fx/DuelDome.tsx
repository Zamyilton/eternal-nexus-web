"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

// A duel's bubble (canon: "a visible combat bubble isolates the fight"): a
// faint violet dome with a brighter rim where it meets the ground and a slow
// shimmer, cheap enough for phones (one half-sphere, one ring, no lights).
// Used in the capital's duel bubbles, around duels in Terra and the wilds,
// and over the ring inside a bubble.

const VOID = new THREE.Color("#A98BFF");

const vertex = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vY;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vView = normalize(cameraPosition - world.xyz);
    vY = position.y;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uOpacity;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vY;
  void main() {
    // Brighter at the edges seen side-on, a band rippling up the dome, and the rim at the ground.
    float edge = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 2.0);
    float band = 0.5 + 0.5 * sin(vY * 6.0 - uTime * 2.0);
    float rim = smoothstep(0.25, 0.0, vY);
    float a = (0.05 + edge * 0.45 + band * 0.05 + rim * 0.35) * uOpacity;
    gl_FragColor = vec4(uColor * (0.8 + edge * 0.6), a);
  }
`;

export function DuelDome({ x, z, r, opacity = 1 }: { x: number; z: number; r: number; opacity?: number }) {
  const mat = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uColor: { value: VOID }, uTime: { value: 0 }, uOpacity: { value: opacity } }), [opacity]);
  useFrame((_, dt) => {
    if (mat.current) mat.current.uniforms.uTime!.value += dt;
  });
  return (
    <group position={[x, 0, z]}>
      <mesh scale={[r, r * 0.75, r]} renderOrder={5}>
        <sphereGeometry args={[1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <shaderMaterial ref={mat} vertexShader={vertex} fragmentShader={fragment} uniforms={uniforms} transparent depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
        <ringGeometry args={[r - 0.12, r + 0.06, 64]} />
        <meshBasicMaterial color={VOID} transparent opacity={0.8 * opacity} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** Up to this many duels' bubbles drawn at once in Terra or the wilds. */
const MAX_DOMES = 3;

interface DuelPairs {
  state: { legends: { forEach(cb: (l: { x: number; z: number; duel?: string; alive: boolean }, id: string) => void): void; get(id: string): { x: number; z: number } | undefined } } | null;
}

/**
 * The bubbles around duels in Terra and the wilds (every Legend there sees
 * them): centred between the two duellists and following them, DUEL.bubbleRadius wide.
 */
export function DuelDomes({ conn, radius }: { conn: DuelPairs; radius: number }) {
  const groups = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    let n = 0;
    conn.state?.legends.forEach((l, id) => {
      if (!l.duel || id > l.duel || n >= MAX_DOMES) return;
      const o = conn.state!.legends.get(l.duel);
      const g = groups.current[n];
      if (!o || !g) return;
      g.visible = true;
      g.position.set((l.x + o.x) / 2, 0, (l.z + o.z) / 2);
      n++;
    });
    for (let i = n; i < MAX_DOMES; i++) if (groups.current[i]) groups.current[i]!.visible = false;
  });
  return (
    <>
      {Array.from({ length: MAX_DOMES }, (_, i) => (
        <group key={i} ref={(g) => void (groups.current[i] = g)} visible={false}>
          <DuelDome x={0} z={0} r={radius} />
        </group>
      ))}
    </>
  );
}
