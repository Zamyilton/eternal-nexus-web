"use client";

// Growth effects on a Legend: the small glowing stats panel they hold up while
// checking their stats (others see it but can't read it), the level-up light,
// and the soft halo a Rare-or-better weapon carries.

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { MagicCircle } from "../fx/MagicCircle";
import { quality } from "../fx/quality";

const GOLD = "#E8C46A";
const HEAL = "#7CF2B0";

/* ---------- A soft round glow (weapon halos, the orb) ---------- */

let glowTex: THREE.CanvasTexture | null = null;
export function glowTexture(): THREE.CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.45)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

/** An additive sprite glow in `color` (size in the parent's units). */
export function glowSprite(color: string, size: number): THREE.Sprite {
  const sp = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture(),
      color,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  sp.scale.setScalar(size);
  return sp;
}

/* ---------- The stats panel held in the hand ---------- */

/**
 * A little floating panel: ten rows of bars and "text" that is only light, so
 * nobody can read anyone's numbers from it. Drawn once per colour.
 */
const panelTextures = new Map<string, THREE.CanvasTexture>();
function panelTexture(edge: string): THREE.CanvasTexture {
  const known = panelTextures.get(edge);
  if (known) return known;
  const W = 192;
  const H = 256;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(20,14,40,0.78)";
  g.beginPath();
  g.roundRect(6, 6, W - 12, H - 12, 14);
  g.fill();
  g.strokeStyle = edge;
  g.lineWidth = 4;
  g.stroke();
  // A title bar, then ten stat rows: a blurred label and a bar of some length.
  g.fillStyle = edge;
  g.globalAlpha = 0.85;
  g.fillRect(24, 22, W - 48, 10);
  g.filter = "blur(2px)";
  for (let i = 0; i < 10; i++) {
    const y = 50 + i * 19;
    g.globalAlpha = 0.55;
    g.fillStyle = "#EDE6D6";
    g.fillRect(24, y, 34 + ((i * 37) % 23), 6);
    g.globalAlpha = 0.9;
    g.fillStyle = i % 3 === 0 ? "#A98BFF" : edge;
    g.fillRect(84, y, 30 + ((i * 53) % 60), 6);
  }
  g.filter = "none";
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  panelTextures.set(edge, tex);
  return tex;
}

/** In the Legend's own space: above their left hand, which the "presentStats" stance holds out (moves.ts). */
const HAND: [number, number, number] = [0.4, 0.92, 0.46];

export function StatsHologram({ shared }: { shared: boolean }) {
  const edge = shared ? HEAL : GOLD;
  const group = useRef<THREE.Group>(null);
  const card = useRef<THREE.Mesh>(null);
  const born = useRef(performance.now());
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: panelTexture(edge),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    [edge],
  );
  const beam = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: edge,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [edge],
  );
  const q = useMemo(() => new THREE.Quaternion(), []);
  useFrame(({ camera, clock }) => {
    const t = clock.elapsedTime;
    const grow = Math.min(1, (performance.now() - born.current) / 250);
    if (group.current) group.current.position.set(HAND[0], HAND[1] + 0.02 * Math.sin(t * 2.2), HAND[2]);
    if (card.current && card.current.parent) {
      // Face the camera (a billboard), whatever way the Legend turns.
      card.current.parent.getWorldQuaternion(q).invert().multiply(camera.quaternion);
      card.current.quaternion.copy(q);
      card.current.scale.setScalar(grow);
    }
    material.opacity = (0.85 + 0.15 * Math.sin(t * 3)) * grow;
  });
  return (
    <group ref={group} position={HAND}>
      {/* The light rising from the palm. */}
      <mesh position={[0, 0.08, 0]} material={beam}>
        <coneGeometry args={[0.05, 0.16, 12, 1, true]} />
      </mesh>
      <mesh ref={card} position={[0, 0.27, 0]} material={material}>
        <planeGeometry args={[0.3, 0.4]} />
      </mesh>
      <sprite position={[0, 0.27, 0]} scale={[0.5, 0.5, 1]}>
        <spriteMaterial
          map={glowTexture()}
          color={edge}
          transparent
          opacity={0.16}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </sprite>
    </group>
  );
}

/* ---------- The level-up moment ---------- */

const AURA_SECONDS = 2.4;
const LEVEL_CIRCLE = { color: GOLD, accent: "#FFF3D6", points: 8, step: 3, runes: 24, spin: 2.5 };
/** A new Martial Arts rank: longer, wider, in the Nexus's violet with gold runes. */
const RANK_SECONDS = 4.5;
const VOID = "#A98BFF";
const RANK_CIRCLE = { color: VOID, accent: GOLD, points: 10, step: 3, runes: 36, spin: 1.6 };

/**
 * A Legend's path (subclass and branch) shows as a faint ring of its colour
 * turning at their feet. Off at the lowest graphics setting.
 */
export function PathAura({ color, output = 1 }: { color: string; output?: number }) {
  const ring = useRef<THREE.Mesh>(null);
  const on = quality().burst > 0.3;
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [color],
  );
  useFrame(({ clock }) => {
    const r = ring.current;
    if (!r) return;
    r.rotation.z = clock.elapsedTime * 0.6;
    material.opacity = (0.22 + Math.sin(clock.elapsedTime * 2) * 0.08) * Math.max(0, Math.min(1, output));
  });
  if (!on) return null;
  return (
    <mesh ref={ring} position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]} material={material}>
      <ringGeometry args={[0.46, 0.52, 40, 1, 0, Math.PI * 1.6]} />
    </mesh>
  );
}

/**
 * A column of golden light, a circle drawing itself underfoot and motes rising
 * (seen by everyone nearby). A rank presented by a trainer uses the same
 * moment, larger, longer and in the rank's colours (`rank`).
 */
export function LevelUpAura({ at, rank = false }: { at: number; rank?: boolean }) {
  const column = useRef<THREE.Mesh>(null);
  const motes = useRef<THREE.Points>(null);
  const form = useRef(0);
  const fade = useRef(0);
  const count = Math.round((rank ? 90 : 40) * quality().burst);
  const seconds = rank ? RANK_SECONDS : AURA_SECONDS;
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(Math.max(8, count) * 3);
    for (let i = 0; i < pos.length / 3; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.2 + Math.random() * 0.55;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = Math.random() * 0.4;
      pos[i * 3 + 2] = Math.sin(a) * r;
    }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    return g;
  }, [count]);
  const columnMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: rank ? VOID : GOLD,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    [rank],
  );
  const moteMat = useMemo(
    () =>
      new THREE.PointsMaterial({
        color: "#FFF3D6",
        size: 0.07,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );
  useFrame(() => {
    const t = (performance.now() - at) / 1000;
    const live = t >= 0 && t < seconds;
    const k = live ? Math.min(1, t / 0.25) * Math.min(1, (seconds - t) / 0.8) : 0;
    form.current = live ? Math.min(1, t / 0.6) : 0;
    fade.current = k;
    columnMat.opacity = 0.45 * k;
    moteMat.opacity = k;
    if (column.current) {
      column.current.visible = live;
      const grow = rank ? 1.5 : 1;
      column.current.scale.set((1 + t * 0.15) * grow, (0.4 + Math.min(1, t / 0.4) * 1.2) * grow, (1 + t * 0.15) * grow);
    }
    if (motes.current) {
      motes.current.visible = live;
      motes.current.position.y = t * 1.1;
      motes.current.rotation.y = t * 1.5;
    }
  });
  return (
    <group>
      <mesh ref={column} position={[0, 1.2, 0]} material={columnMat} visible={false}>
        <cylinderGeometry args={[0.55, 0.75, 2.4, 24, 1, true]} />
      </mesh>
      <points ref={motes} geometry={geometry} material={moteMat} visible={false} />
      <MagicCircle style={rank ? RANK_CIRCLE : LEVEL_CIRCLE} size={rank ? 3.6 : 2.4} position={[0, 0.03, 0]} form={form} opacity={fade} />
    </group>
  );
}
