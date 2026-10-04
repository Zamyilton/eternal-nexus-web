"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { AppearanceRecipe, ClassId } from "@eternal-nexus/shared";
import { blobShadowTexture } from "../three/toon";
import { useLegendAssets, type LegendAssets } from "./legendAssets";
import {
  CLIP_NAMES,
  DYE_CELLS,
  HAIR_CELL,
  layoutFor,
  SKIN_CELL,
  type AnimationName,
  type LegendLayout,
  type MeshPart,
  type PartRole,
} from "./legendParts";
import { acquireRecolored, releaseRecolored, type TintGroup } from "./recolor";

// A Legend built from the KayKit Adventurers pack: parts picked by the
// appearance recipe are bound to one shared skeleton (from legend-anims.glb),
// recoloured, and animated with the pack's clips.

/** The pack's characters are ~2.4 units tall; this brings them to the scenes' ~1.6. */
export const LEGEND_SCALE = 0.68;

const bone = (name: string) => THREE.PropertyBinding.sanitizeNodeName(name);

interface BuiltLegend {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Partial<Record<AnimationName, THREE.AnimationAction>>;
  dispose: () => void;
}

function tintGroups(role: PartRole, part: MeshPart, layout: LegendLayout): TintGroup[] {
  const { skin, hair, dye } = layout.colors;
  const dyeCells = DYE_CELLS[part.bundle];
  switch (role) {
    case "head":
      return [
        { cells: [SKIN_CELL], color: skin },
        { cells: [HAIR_CELL], color: hair },
        ...(layout.dyeHead ? [{ cells: dyeCells, color: dye }] : []),
      ];
    case "outfit":
      return [
        { cells: [SKIN_CELL], color: skin },
        { cells: dyeCells, color: dye },
      ];
    case "hat":
      return [{ cells: dyeCells, color: dye }];
    default:
      return [];
  }
}

function buildLegend(assets: LegendAssets, layout: LegendLayout): BuiltLegend {
  const root = cloneSkeleton(assets.anims.scene);
  const bones = new Map<string, THREE.Object3D>();
  root.traverse((o) => bones.set(o.name, o));
  const rig = bones.get("Rig_Medium") ?? root;
  const textureKeys: string[] = [];
  const materials: THREE.Material[] = [];

  const materialFor = (map: THREE.Texture | null, key: string, groups: TintGroup[]) => {
    const tex = map ? acquireRecolored(map, key, groups) : null;
    if (map) textureKeys.push(key);
    const m = new THREE.MeshLambertMaterial({ map: tex });
    materials.push(m);
    return m;
  };

  for (const part of layout.parts) {
    const gltf = assets.bundles[part.bundle];
    const src = gltf?.scene.getObjectByName(bone(part.mesh));
    if (!src) continue;
    const groups = tintGroups(part.role, part, layout);
    src.traverse((o) => {
      const sm = o as THREE.SkinnedMesh;
      if (!sm.isSkinnedMesh) return;
      const srcMat = sm.material as THREE.MeshStandardMaterial;
      // Same bundle + role + tints → same recoloured texture (the hood's dye group changes the tint list).
      const key = `${part.bundle}|${part.role}|${JSON.stringify(groups.map((g) => g.color))}`;
      const mesh = new THREE.SkinnedMesh(sm.geometry, materialFor(srcMat.map, key, groups));
      mesh.name = sm.name;
      mesh.position.copy(sm.position);
      mesh.quaternion.copy(sm.quaternion);
      mesh.scale.copy(sm.scale);
      const skeleton = new THREE.Skeleton(
        sm.skeleton.bones.map((b) => (bones.get(b.name) ?? b) as THREE.Bone),
        sm.skeleton.boneInverses,
      );
      mesh.bind(skeleton, sm.bindMatrix);
      // Skinned bounds don't follow the animation; never cull the Legend.
      mesh.frustumCulled = false;
      rig.add(mesh);
    });
  }

  // Head shape and build: scale the chest for the body, and the head (undoing the chest's width).
  const [bx, by, bz] = layout.buildScale;
  const [hx, hy, hz] = layout.headScale;
  bones.get("chest")?.scale.set(bx, by, bz);
  bones.get("head")?.scale.set(hx / bx, hy / by, hz / bz);

  const mixer = new THREE.AnimationMixer(root);
  const actions: BuiltLegend["actions"] = {};
  for (const [name, clipName] of Object.entries(CLIP_NAMES) as Array<[AnimationName, string]>) {
    const clip = assets.anims.animations.find((a) => a.name === clipName);
    if (clip) actions[name] = mixer.clipAction(clip);
  }

  // Weapons: pose the rig in its idle stance once, then attach each weapon so it
  // sits as described by `pose`; the attachment then follows the hand.
  actions.idle?.play();
  mixer.update(0);
  root.updateMatrixWorld(true);
  const slotWorld = new THREE.Quaternion();
  for (const g of layout.gear) {
    const src = assets.bundles[g.bundle]?.scene.getObjectByName(bone(g.node));
    const slot = bones.get(bone(g.slot));
    if (!src || !slot) continue;
    // Keep the node's own transform: mesh quantization stores the dequantization offset/scale there.
    const item = src.clone();
    item.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.material = materialFor((m.material as THREE.MeshStandardMaterial).map, `${g.bundle}|gear`, []);
    });
    const holder = new THREE.Object3D();
    holder.name = `${g.node}_holder`;
    const wanted = new THREE.Quaternion().setFromEuler(new THREE.Euler(...g.pose));
    holder.quaternion.copy(slot.getWorldQuaternion(slotWorld).invert().multiply(wanted));
    item.position.y += g.lift ?? 0;
    holder.add(item);
    slot.add(holder);
  }
  actions.idle?.stop();

  return {
    root,
    mixer,
    actions,
    dispose: () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      materials.forEach((m) => m.dispose());
      textureKeys.forEach(releaseRecolored);
    },
  };
}

export interface LegendAvatarProps {
  recipe: AppearanceRecipe;
  classId: ClassId;
  animation?: AnimationName;
  position?: [number, number, number];
  rotationY?: number;
  /** Called once the models are loaded and the Legend is on screen. */
  onReady?: () => void;
}

export function LegendAvatar({ recipe, classId, animation = "idle", position, rotationY = 0, onReady }: LegendAvatarProps) {
  // Rebuild only when the look actually changes, not when a new recipe object with the same values arrives.
  const lookKey = `${classId}|${JSON.stringify(recipe)}`;
  const layout = useMemo(() => layoutFor(recipe, classId), [lookKey]);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const assets = useLegendAssets(layout.bundles);
  const ready = assets !== null && layout.bundles.every((b) => assets.bundles[b]);

  // Keep showing the previous Legend while new parts download.
  const lastBuilt = useRef<BuiltLegend | null>(null);
  const built = useMemo(() => (ready ? buildLegend(assets, layout) : null), [ready, assets, layout]);
  const shown = built ?? lastBuilt.current;

  useEffect(() => {
    if (!built) return;
    const previous = lastBuilt.current;
    lastBuilt.current = built;
    if (previous && previous !== built) previous.dispose();
    onReadyRef.current?.();
  }, [built]);

  useEffect(
    () => () => {
      lastBuilt.current?.dispose();
      lastBuilt.current = null;
    },
    [],
  );

  // Start or cross-fade the requested animation.
  const current = useRef<THREE.AnimationAction | null>(null);
  useEffect(() => {
    if (!shown) return;
    const next = shown.actions[animation] ?? shown.actions.idle;
    if (!next) return;
    const prev = current.current;
    if (prev && prev !== next && prev.getMixer() === shown.mixer) {
      next.reset().fadeIn(0.25).play();
      prev.fadeOut(0.25);
    } else {
      next.reset().play();
    }
    current.current = next;
  }, [shown, animation]);

  useFrame((_, delta) => shown?.mixer.update(Math.min(delta, 0.1)));

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={blobShadowTexture()} transparent depthWrite={false} />
      </mesh>
      {shown ? <primitive object={shown.root} scale={LEGEND_SCALE} /> : <SummoningGlyph y={0.8} />}
      {/* New parts still downloading: keep the current look and show a small glyph above the head. */}
      {shown && !ready && <SummoningGlyph y={1.95} size={0.16} />}
    </group>
  );
}

/** Shown in the scene while the models download for the first time. */
function SummoningGlyph({ y, size = 0.35 }: { y: number; size?: number }) {
  const ring = useRef<THREE.Mesh>(null);
  useFrame((_, delta) => {
    if (ring.current) ring.current.rotation.z += delta * 1.5;
  });
  return (
    <mesh ref={ring} position={[0, y, 0]}>
      <torusGeometry args={[size, size * 0.07, 8, 48, Math.PI * 1.5]} />
      <meshBasicMaterial color="#A98BFF" />
    </mesh>
  );
}
