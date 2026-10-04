"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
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
  type ClipName,
  type LegendLayout,
  type MeshPart,
  type OneShotName,
  type PartRole,
} from "./legendParts";
import { acquireRecolored, releaseRecolored, type TintGroup } from "./recolor";

// A Legend built from the KayKit Adventurers pack: parts picked by the
// appearance recipe are bound to one shared skeleton (from legend-anims.glb),
// recoloured, and animated with the pack's clips. Terra's monsters use the
// same rig and clips with KayKit Skeletons parts (legendParts monsterLayout).

/** The pack's characters are ~2.4 units tall; this brings them to the scenes' ~1.6. */
export const LEGEND_SCALE = 0.68;

const bone = (name: string) => THREE.PropertyBinding.sanitizeNodeName(name);

interface BuiltLegend {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Partial<Record<ClipName, THREE.AnimationAction>>;
  /** This Legend's own materials (tints and hit flashes change them). */
  materials: THREE.MeshLambertMaterial[];
  dispose: () => void;
}

/** A monster's look on top of the Legend parts: body tint, glow, see-through spirits. */
export interface AvatarTint {
  color: string;
  glow: string;
  opacity: number;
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
  const materials: THREE.MeshLambertMaterial[] = [];
  /** Flat glowing materials (skeleton eyes): not tinted or flashed. */
  const glows: THREE.MeshBasicMaterial[] = [];
  const glowMaterial = () => {
    const m = new THREE.MeshBasicMaterial({ color: layout.colors.dye, toneMapped: false });
    glows.push(m);
    return m;
  };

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
      const srcMat = sm.material as THREE.MeshStandardMaterial;
      // Same bundle + role + tints → same recoloured texture (the hood's dye group changes the tint list).
      const key = `${part.bundle}|${part.role}|${JSON.stringify(groups.map((g) => g.color))}`;
      const material = () => (part.role === "glow" ? glowMaterial() : materialFor(srcMat.map, key, groups));
      if (!sm.isSkinnedMesh) {
        // A rigid piece riding on a bone (a skeleton's helmet): copy it onto the same bone.
        const parentBone = o.parent && bones.get(o.parent.name);
        if (!(o as THREE.Mesh).isMesh || !parentBone) return;
        const piece = (o as THREE.Mesh).clone();
        piece.material = material();
        parentBone.add(piece);
        return;
      }
      const mesh = new THREE.SkinnedMesh(sm.geometry, material());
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
  for (const [name, clipName] of Object.entries(CLIP_NAMES) as Array<[ClipName, string]>) {
    const clip = assets.anims.animations.find((a) => a.name === clipName);
    if (clip) actions[name] = mixer.clipAction(clip);
  }
  // One-shot clips hold their last pose until the next clip takes over.
  for (const once of ["jumpStart", "jumpLand", "attack", "cast", "hit", "dead", "spawn"] as const) {
    actions[once]?.setLoop(THREE.LoopOnce, 1);
    if (actions[once]) actions[once].clampWhenFinished = true;
  }
  // Combat moves play quicker than the pack's relaxed timing.
  actions.attack?.setEffectiveTimeScale(1.8);
  actions.cast?.setEffectiveTimeScale(1.6);
  actions.hit?.setEffectiveTimeScale(1.4);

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
    materials,
    dispose: () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      materials.forEach((m) => m.dispose());
      glows.forEach((m) => m.dispose());
      textureKeys.forEach(releaseRecolored);
    },
  };
}

export interface LegendAvatarProps {
  recipe: AppearanceRecipe;
  classId: ClassId;
  /** Use these parts instead of the recipe's (monsters); keep the same object while the look is unchanged. */
  layout?: LegendLayout;
  animation?: AnimationName;
  position?: [number, number, number];
  rotationY?: number;
  /** Height above the ground, read every frame (jumps); the shadow stays on the ground. */
  liftRef?: RefObject<number>;
  /** Called once the models are loaded and the Legend is on screen. */
  onReady?: () => void;
  /** A combat move to play once; a new `key` plays it again. */
  oneShot?: { name: OneShotName; key: number } | null;
  /** Monster look: tint, glow and opacity over the parts' colours. */
  tint?: AvatarTint;
  /** performance.now() of the last hit taken, for a quick white flash. */
  flashAt?: RefObject<number>;
}

const WHITE = new THREE.Color("#FFFFFF");
const glowColor = new THREE.Color();

export function LegendAvatar({
  recipe,
  classId,
  layout: layoutOverride,
  animation = "idle",
  position,
  rotationY = 0,
  liftRef,
  onReady,
  oneShot,
  tint,
  flashAt,
}: LegendAvatarProps) {
  // Rebuild only when the look actually changes, not when a new recipe object with the same values arrives.
  const lookKey = `${classId}|${JSON.stringify(recipe)}`;
  const recipeLayout = useMemo(() => layoutFor(recipe, classId), [lookKey]);
  const layout = layoutOverride ?? recipeLayout;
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

  // Start or cross-fade the requested animation. "air" plays Jump_Start, then
  // loops Jump_Idle; landing into "idle" plays Jump_Land first.
  const current = useRef<THREE.AnimationAction | null>(null);
  const wasAir = useRef(false);
  /** The looping clip to return to after a one-shot. */
  const baseRef = useRef<THREE.AnimationAction | null>(null);
  const animationRef = useRef(animation);
  animationRef.current = animation;
  useEffect(() => {
    if (!shown) return;
    const { actions, mixer } = shown;
    const fadeTo = (next: THREE.AnimationAction | undefined, time = 0.2) => {
      if (!next) return;
      const prev = current.current;
      if (prev === next) return;
      next.reset().play();
      if (prev && prev.getMixer() === mixer) next.crossFadeFrom(prev, time, false);
      current.current = next;
    };
    const ground = actions[animation === "air" ? "idle" : animation] ?? actions.idle;
    let onFinished: ((e: { action: THREE.AnimationAction }) => void) | null = null;
    baseRef.current = ground ?? null;

    if (animation === "dead" || animation === "spawn") {
      fadeTo(actions[animation], 0.1);
    } else if (animation === "air") {
      fadeTo(actions.jumpStart ?? actions.jumpAir, 0.08);
      onFinished = (e) => {
        if (e.action === actions.jumpStart) fadeTo(actions.jumpAir, 0.1);
      };
    } else if (wasAir.current && animation === "idle" && actions.jumpLand) {
      fadeTo(actions.jumpLand, 0.08);
      onFinished = (e) => {
        if (e.action === actions.jumpLand) fadeTo(ground, 0.2);
      };
    } else {
      fadeTo(ground, wasAir.current ? 0.12 : 0.25);
    }
    wasAir.current = animation === "air";
    if (onFinished) mixer.addEventListener("finished", onFinished);
    return () => {
      if (onFinished) mixer.removeEventListener("finished", onFinished);
    };
  }, [shown, animation]);

  // One-shot combat moves: play over the current state, then ease back into it.
  useEffect(() => {
    if (!shown || !oneShot) return;
    if (animationRef.current === "dead" || animationRef.current === "spawn") return;
    const { actions, mixer } = shown;
    const action = actions[oneShot.name];
    if (!action) return;
    const prev = current.current;
    action.reset().play();
    if (prev && prev !== action) action.crossFadeFrom(prev, 0.06, false);
    current.current = action;
    const onFinished = (e: { action: THREE.AnimationAction }) => {
      if (e.action !== action || current.current !== action) return;
      const back = baseRef.current ?? actions.idle;
      if (!back) return;
      back.reset().play();
      back.crossFadeFrom(action, 0.15, false);
      current.current = back;
    };
    mixer.addEventListener("finished", onFinished);
    return () => mixer.removeEventListener("finished", onFinished);
  }, [shown, oneShot?.key, oneShot?.name]);

  // Monster tint: multiply the parts' colours, glow a little, and fade spirits.
  useEffect(() => {
    if (!shown || !tint) return;
    for (const m of shown.materials) {
      m.color.set(tint.color);
      m.emissive.set(tint.glow);
      m.emissiveIntensity = 0.5;
      m.transparent = tint.opacity < 1;
      m.opacity = tint.opacity;
      m.depthWrite = tint.opacity >= 1;
      m.needsUpdate = true;
    }
  }, [shown, tint?.color, tint?.glow, tint?.opacity]);

  const body = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const flashing = useRef(false);
  useFrame((_, delta) => {
    shown?.mixer.update(Math.min(delta, 0.1));
    if (shown && flashAt) {
      const k = Math.max(0, 1 - (performance.now() - (flashAt.current ?? 0)) / 140);
      if (k > 0 || flashing.current) {
        flashing.current = k > 0;
        glowColor.set(tint?.glow ?? "#000000").lerp(WHITE, k);
        for (const m of shown.materials) {
          m.emissive.copy(glowColor);
          m.emissiveIntensity = tint ? 0.5 + k * 0.9 : k * 0.9;
        }
      }
    }
    if (liftRef && body.current) {
      const y = liftRef.current ?? 0;
      body.current.position.y = y;
      // The shadow stays on the ground and shrinks as the Legend rises.
      shadow.current?.scale.setScalar(Math.max(0.55, 1 - y * 0.35));
    }
  });

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh ref={shadow} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={blobShadowTexture()} transparent depthWrite={false} />
      </mesh>
      <group ref={body}>
        {shown ? <primitive object={shown.root} scale={LEGEND_SCALE} /> : <SummoningGlyph y={0.8} />}
        {/* New parts still downloading: keep the current look and show a small glyph above the head. */}
        {shown && !ready && <SummoningGlyph y={1.95} size={0.16} />}
      </group>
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
