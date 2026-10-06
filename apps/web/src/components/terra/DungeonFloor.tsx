"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DUNGEON_SCALE, TILE, bandOf, type Arena, type WallSide } from "@eternal-nexus/shared";
import { loadGLTF } from "../three/gltf";
import { wetMaterial, worldUniforms } from "../sky/wind";
import { buildInstances } from "../town/AetheriaTown";
import { architectGlyphs, drawGlyphs } from "./glyphs";

// One floor of the Terra dungeon, built from the KayKit Dungeon pack
// (public/models/dungeon.glb, made by tools/models/build-dungeon.mjs) laid out
// by packages/shared arenas.ts. Repeated pieces are instanced. The wall
// between the camera and the Legend fades out instead of hiding the fight.

export const DUNGEON_URL = "/models/dungeon.glb";

export function useDungeonModels(): GLTF | null {
  const [gltf, setGltf] = useState<GLTF | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let cancelled = false;
    loadGLTF(DUNGEON_URL)
      .then((g) => !cancelled && setGltf(g))
      .catch((e: unknown) => !cancelled && setError(e));
    return () => {
      cancelled = true;
    };
  }, []);
  if (error) throw error instanceof Error ? error : new Error("Couldn't load the dungeon models.");
  return gltf;
}

function packTexture(gltf: GLTF): THREE.Texture | null {
  let map: THREE.Texture | null = null;
  gltf.scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!map && m?.map) map = m.map;
  });
  return map;
}

const SIDES: WallSide[] = ["n", "s", "e", "w"];

export function DungeonFloor({ arena, gltf, exitOpen }: { arena: Arena; gltf: GLTF; exitOpen: boolean }) {
  const camera = useThree((s) => s.camera);
  const built = useMemo(() => {
    const map = packTexture(gltf);
    // Damp stone after rain above: a sheen on the floor (sky/Underground.tsx sets how wet).
    const solid = wetMaterial(new THREE.MeshLambertMaterial({ map, flatShading: true }));
    const group = new THREE.Group();
    group.add(buildInstances(gltf, [...arena.tiles, ...arena.props], solid, DUNGEON_SCALE));
    // Walls by side, each with its own material so the near side can fade.
    const wallMats = {} as Record<WallSide, THREE.MeshLambertMaterial>;
    for (const side of SIDES) {
      const mat = new THREE.MeshLambertMaterial({ map, flatShading: true, transparent: true });
      wallMats[side] = mat;
      group.add(
        buildInstances(
          gltf,
          arena.walls.filter((w) => w.side === side),
          mat,
          DUNGEON_SCALE,
        ),
      );
    }
    return { group, solid, wallMats };
  }, [gltf, arena]);

  useEffect(
    () => () => {
      built.solid.dispose();
      Object.values(built.wallMats).forEach((m) => m.dispose());
      built.group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
    },
    [built],
  );

  useFrame((_, dt) => {
    const { x, z } = camera.position;
    const near: Record<WallSide, boolean> = {
      n: z < -arena.halfD + 0.5,
      s: z > arena.halfD - 0.5,
      e: x > arena.halfW - 0.5,
      w: x < -arena.halfW + 0.5,
    };
    for (const side of SIDES) {
      const m = built.wallMats[side];
      const want = near[side] ? 0.12 : 1;
      m.opacity += (want - m.opacity) * Math.min(1, dt * 10);
      // Opaque walls write depth; faded ones don't, so nothing behind them vanishes.
      m.depthWrite = m.opacity > 0.95;
    }
  });

  const torches = useMemo(() => arena.props.filter((p) => p.model === "torch_mounted"), [arena]);
  const flame = bandOf(arena.floor).theme.torch;

  return (
    <group>
      <primitive object={built.group} />
      <Torches torches={torches} color={flame} />
      {arena.sealedDoor ? <SealedDoor door={arena.sealedDoor} /> : <ExitDoor arena={arena} open={exitOpen} />}
    </group>
  );
}

/* ---------- Torch flames: glowing sprites, no real lights (cheap on phones) ---------- */

let flameTexture: THREE.CanvasTexture | null = null;
/** A white-hot core fading out; the sprite's colour tints it per band (fire, spirit-blue, fel-red…). */
function flameMap() {
  if (flameTexture) return flameTexture;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 36, 2, 32, 32, 30);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.8)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  flameTexture = new THREE.CanvasTexture(c);
  return flameTexture;
}

function Torches({ torches, color }: { torches: Arena["props"]; color: string }) {
  const sprites = useRef<THREE.Sprite[]>([]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    sprites.current.forEach((s, i) => {
      // Draughts (cold air from above) make the flames gutter harder.
      const gust = worldUniforms.uWind.value;
      const k = 0.85 + Math.sin(t * 9 + i * 1.7) * (0.08 + gust * 0.12) + Math.sin(t * 23 + i) * (0.05 + gust * 0.08);
      s.scale.set(0.55 * k, 0.75 * k, 1);
    });
  });
  const material = useMemo(
    () => new THREE.SpriteMaterial({ map: flameMap(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
    [color],
  );
  useEffect(() => () => material.dispose(), [material]);
  return (
    <>
      {torches.map((p, i) => (
        <sprite
          key={i}
          ref={(s) => {
            if (s) sprites.current[i] = s;
          }}
          material={material}
          position={[p.x + Math.sin(p.rotY) * 0.28, (p.y ?? 0) + 0.62, p.z + Math.cos(p.rotY) * 0.28]}
        />
      ))}
    </>
  );
}

/* ---------- The way down: a sealed veil until the floor is cleared ---------- */

function ExitDoor({ arena, open }: { arena: Arena; open: boolean }) {
  const veil = useRef<THREE.MeshBasicMaterial>(null);
  const beam = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (veil.current) veil.current.opacity = open ? 0.55 + Math.sin(t * 3) * 0.12 : 0.85;
    if (beam.current) {
      beam.current.visible = open;
      (beam.current.material as THREE.MeshBasicMaterial).opacity = 0.25 + Math.sin(t * 2.4) * 0.08;
    }
  });
  const w = TILE * 0.62;
  const h = TILE * 0.78;
  return (
    <group position={[arena.exit.x, 0, arena.exit.z]}>
      <mesh position={[0, h / 2, 0.02]}>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial ref={veil} color={open ? "#E8C46A" : "#3A2A66"} transparent depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      {/* A pool of light on the floor in front of the open door. */}
      <mesh ref={beam} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 1]}>
        <circleGeometry args={[1.3, 32]} />
        <meshBasicMaterial color="#E8C46A" transparent opacity={0.3} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </group>
  );
}

/* ---------- Floor 100: the sealed door (canon). It never opens. ---------- */

let doorTexture: THREE.CanvasTexture | null = null;
/** Dark stone with a gold frame and a line of the Architect's script (placeholder glyphs, glyphs.ts). */
function doorMap() {
  if (doorTexture) return doorTexture;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 384;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, c.height);
  grad.addColorStop(0, "#2A2240");
  grad.addColorStop(1, "#141024");
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);
  // Frame and a faint seam down the middle: no handle, no lock, no mechanism (canon).
  g.strokeStyle = "#E8C46A";
  g.lineWidth = 10;
  g.strokeRect(14, 14, c.width - 28, c.height - 14);
  g.strokeStyle = "rgba(232,196,106,0.25)";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(c.width / 2, 40);
  g.lineTo(c.width / 2, c.height);
  g.stroke();
  g.strokeStyle = "#F2D88A";
  g.lineWidth = 6;
  g.shadowColor = "#E8C46A";
  g.shadowBlur = 16;
  drawGlyphs(g, architectGlyphs(7), c.width / 2, c.height * 0.36, 52);
  doorTexture = new THREE.CanvasTexture(c);
  doorTexture.colorSpace = THREE.SRGBColorSpace;
  return doorTexture;
}

function SealedDoor({ door }: { door: NonNullable<Arena["sealedDoor"]> }) {
  const glow = useRef<THREE.MeshBasicMaterial>(null);
  const halo = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (glow.current) glow.current.color.setScalar(0.85 + Math.sin(t * 0.9) * 0.15);
    if (halo.current) halo.current.opacity = 0.18 + Math.sin(t * 0.9) * 0.08;
  });
  return (
    <group position={[door.x, 0, door.z]}>
      {/* The door fills the gap in the north wall, taller than the walls themselves. */}
      <mesh position={[0, door.h / 2, 0.05]}>
        <planeGeometry args={[door.w, door.h]} />
        <meshBasicMaterial ref={glow} map={doorMap()} toneMapped={false} />
      </mesh>
      <mesh position={[0, door.h / 2, -0.25]}>
        <boxGeometry args={[door.w + 0.6, door.h + 0.4, 0.4]} />
        <meshLambertMaterial color="#1A1428" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 1.6]}>
        <circleGeometry args={[door.w * 0.45, 40]} />
        <meshBasicMaterial ref={halo} color="#E8C46A" transparent opacity={0.2} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </group>
  );
}
