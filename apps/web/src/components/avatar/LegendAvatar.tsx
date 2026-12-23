"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { worldUniforms } from "../sky/wind";
import { visualTimeScale } from "../fx/look";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import { SKIN_TONES, type AppearanceRecipe, type ClassId, type GearLookRecipe, type PanelState } from "@eternal-nexus/shared";
import { disposeExtra, makeBow, makeElfEars } from "./npcExtras";
import { LevelUpAura, PathAura, StatsHologram, glowSprite } from "./GrowthFx";
import { PowerAura, auraColorFor } from "./PowerAura";
import { Dust, newMotion, stepMotion, type DustApi } from "./bodyMotion";
import { blobShadowTexture } from "../three/toon";
import { useExtraAnims, useLegendAssets, type LegendAssets } from "./legendAssets";
import {
  CLIP_NAMES,
  POSTURES,
  isPosture,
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
  type PostureName,
} from "./legendParts";
import {
  MOVES,
  POSE_BONES,
  STANCES,
  addPose,
  emptyPose,
  playableMove,
  sampleMove,
  type BoneName,
  type SampledPose,
  type StanceName,
} from "./moves";
import { acquireRecolored, releaseRecolored, type TintGroup } from "./recolor";

// A Legend built from the KayKit Adventurers pack: parts picked by the
// appearance recipe are bound to one shared skeleton (from legend-anims.glb),
// recoloured, and animated with the pack's clips. Terra's monsters use the
// same rig and clips with KayKit Skeletons parts (legendParts monsterLayout).
// Moves and stances (moves.ts: sword swings, casts, dodges, Denizens' habits)
// are layered over the clips as small rotations of the bones each frame.

/** The pack's characters are ~2.4 units tall; this brings them to the scenes' ~1.6. */
/** How long into the reach (interact clip at 1.65x) the hand meets the holster, ms. */
const SHEATH_REACH_MS = 330;

export const LEGEND_SCALE = 0.68;

const bone = (name: string) => THREE.PropertyBinding.sanitizeNodeName(name);

/**
 * Wind on a cape: its lower edge lifts back and ripples sideways, more the
 * stronger the wind (sky/wind.ts). Done in the vertex shader before skinning,
 * so it follows every pose and costs the CPU nothing.
 */
function capeInWind(material: THREE.MeshLambertMaterial, geometry: THREE.BufferGeometry) {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const top = box.max.y.toFixed(4);
  const height = Math.max(1e-4, box.max.y - box.min.y).toFixed(4);
  const depth = Math.max(1e-4, box.max.y - box.min.y).toFixed(4);
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.uWindTime = worldUniforms.uWindTime;
    shader.uniforms.uWind = worldUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uWindTime;\nuniform float uWind;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
float capeK = clamp((${top} - transformed.y) / ${height}, 0.0, 1.0);
capeK *= capeK;
float capeWave = sin(uWindTime * (3.0 + 4.0 * uWind) + transformed.y * 9.0 + transformed.x * 4.0);
transformed.z -= capeK * ${depth} * (0.06 + 0.22 * uWind) * (0.8 + 0.2 * capeWave);
transformed.x += capeK * ${depth} * 0.05 * uWind * capeWave;`,
      );
  };
  material.customProgramCacheKey = () => `legend-rim:cape:${top}:${height}`;
}

/**
 * A soft rim of light around a Legend's silhouette, so they read against
 * grass, stone and a dark dungeon alike (the creatures have one too).
 */
function legendRim(material: THREE.MeshLambertMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
float legendRim = pow( 1.0 - clamp( abs( dot( normal, normalize( vViewPosition ) ) ), 0.0, 1.0 ), 3.0 );
totalEmissiveRadiance += ( diffuseColor.rgb * 0.5 + vec3( 0.32, 0.29, 0.24 ) ) * legendRim * 0.3;`,
    );
  };
  material.customProgramCacheKey = () => "legend-rim";
}

interface BuiltLegend {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Partial<Record<ClipName, THREE.AnimationAction>>;
  weaponHand: THREE.Object3D | null;
  weaponHolster: THREE.Object3D | null;
  /** The bones moves can turn, by name. */
  poseBones: Map<BoneName, THREE.Object3D>;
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

function buildLegend(assets: LegendAssets, layout: LegendLayout, classId: ClassId): BuiltLegend {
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

  /** Weapon materials: kept out of `materials` so hit flashes and tints don't wash out a rarity glow. */
  const gearMaterials: THREE.MeshLambertMaterial[] = [];
  const materialFor = (map: THREE.Texture | null, key: string, groups: TintGroup[], list = materials) => {
    const tex = map ? acquireRecolored(map, key, groups) : null;
    if (map) textureKeys.push(key);
    const m = new THREE.MeshLambertMaterial({ map: tex });
    legendRim(m);
    list.push(m);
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
        piece.castShadow = true;
        parentBone.add(piece);
        return;
      }
      const mat = material();
      // Capes stream back and ripple in the wind (and a little more in a gale).
      if (/_Cape$/.test(sm.name) && mat instanceof THREE.MeshLambertMaterial) capeInWind(mat, sm.geometry);
      const mesh = new THREE.SkinnedMesh(sm.geometry, mat);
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
      // The sun and moon cast the Legend's shadow (on Medium and High graphics).
      mesh.castShadow = true;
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
  for (const once of ONCE_CLIPS) {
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
  const glowSprites: THREE.Sprite[] = [];
  let weaponHand: THREE.Object3D | null = null;
  let weaponHolster: THREE.Object3D | null = null;
  /** Pieces made from simple shapes (npcExtras.ts), freed with the Legend. */
  const procItems: THREE.Object3D[] = [];
  for (const [index, g] of layout.gear.entries()) {
    const src = g.procedural ? null : assets.bundles[g.bundle]?.scene.getObjectByName(bone(g.node));
    const slot = bones.get(bone(g.slot));
    if ((!src && !g.procedural) || !slot) continue;
    // Keep the node's own transform: mesh quantization stores the dequantization offset/scale there.
    const item = src ? src.clone() : makeBow();
    if (!src) procItems.push(item);
    item.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !src) return;
      m.castShadow = true;
      const mat = materialFor(
        (m.material as THREE.MeshStandardMaterial).map,
        `${g.bundle}|gear`,
        [],
        index === 0 ? gearMaterials : materials,
      );
      // Rare and better weapons glow softly in their rarity's colour.
      if (index === 0 && layout.weaponGlow) {
        mat.emissive.set(layout.weaponGlow);
        mat.emissiveIntensity = 0.35;
      }
      m.material = mat;
    });
    if (index === 0 && layout.weaponGlow) {
      const halo = glowSprite(layout.weaponGlow, 1.6);
      halo.position.set(0, 0.6, 0);
      item.add(halo);
      glowSprites.push(halo);
    }
    if (index === 0 && layout.weaponOrb) {
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 16, 12),
        new THREE.MeshBasicMaterial({ color: "#E9DCFF", toneMapped: false }),
      );
      orb.position.set(0, 1.55, 0);
      orb.add(glowSprite(layout.weaponGlow ?? "#A98BFF", 1.1));
      item.add(orb);
    }
    const holder = new THREE.Object3D();
    holder.name = layout.floatGrimoire && g.node.startsWith("spellbook_") ? "nexus-floating-grimoire" : `${g.node}_holder`;
    if (holder.name === "nexus-floating-grimoire") {
      // The open grimoire is a separate focus floating just above the waist,
      // pages facing the caster rather than the audience. In character-local
      // space +Z points in front and a half turn presents pages towards -Z.
      holder.position.set(0.06, 1.04, 0.76);
      holder.rotation.set(-0.42, Math.PI, 0.04);
      const halo = glowSprite(layout.aura ?? "#A98BFF", 1.12);
      halo.position.set(0, 0.14, 0);
      holder.add(halo);
      glowSprites.push(halo);
      holder.add(item);
      root.add(holder);
      continue;
    }
    const wanted = new THREE.Quaternion().setFromEuler(new THREE.Euler(...g.pose));
    holder.quaternion.copy(slot.getWorldQuaternion(slotWorld).invert().multiply(wanted));
    item.position.y += g.lift ?? 0;
    holder.add(item);
    slot.add(holder);
    if (index === 0) {
      weaponHand = holder;
      // This is a real second copy of the same model, using its existing materials.
      // Merchant gadgets ride in a holster. Swords and Mage staffs aren't worn
      // when put away: they're called into the hand and dismissed (owner's request).
      if (classId === "merchant") {
        const sheath = new THREE.Group();
        sheath.name = "holstered-weapon";
        sheath.position.set(0.53, 0.77, -0.15);
        sheath.rotation.set(0.20, 0, -0.72);
        const prop = item.clone(true);
        sheath.add(prop);
        root.add(sheath);
        weaponHolster = sheath;
      }
    }
  }
  actions.idle?.stop();

  const poseBones = new Map<BoneName, THREE.Object3D>();
  for (const name of POSE_BONES) {
    const b = bones.get(bone(name));
    if (b) poseBones.set(name, b);
  }

  return {
    root,
    mixer,
    actions,
    weaponHand,
    weaponHolster,
    poseBones,
    materials,
    dispose: () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      materials.forEach((m) => m.dispose());
      gearMaterials.forEach((m) => m.dispose());
      glows.forEach((m) => m.dispose());
      glowSprites.forEach((sp) => sp.material.dispose());
      textureKeys.forEach(releaseRecolored);
      procItems.forEach(disposeExtra);
    },
  };
}

/** Clips played once (they hold their last pose until something else takes over); the rest loop. */
const ONCE_CLIPS = new Set<ClipName>([
  "jumpStart",
  "jumpLand",
  "attack",
  "cast",
  "hit",
  "hitB",
  "blockHit",
  "dead",
  "deadB",
  "deadC",
  "spawn",
  "interact",
  "pickUp",
  "idleB",
  "idleC",
  "dodgeForward",
  "dodgeBack",
  "dodgeLeft",
  "dodgeRight",
  "wave",
  "cheer",
  "taunt",
  "kick",
  "sitFloorDown",
  "sitFloorUp",
  "sitChairDown",
  "sitChairUp",
  "lieDown",
  "lieUp",
]);

/** Adds the extra clips (emotes, postures, Denizens at work) to a built Legend once they've arrived. */
function addExtraClips(built: BuiltLegend, clips: THREE.AnimationClip[]) {
  for (const [name, clipName] of Object.entries(CLIP_NAMES) as Array<[ClipName, string]>) {
    if (built.actions[name]) continue;
    const clip = clips.find((a) => a.name === clipName);
    if (!clip) continue;
    const action = built.mixer.clipAction(clip);
    if (ONCE_CLIPS.has(name)) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    built.actions[name] = action;
  }
}

/** Without the extra clips (still loading), a posture borrows a core clip that looks close enough. */
const POSTURE_STANDIN: Record<PostureName, ClipName> = {
  sitFloor: "crouch",
  sitChair: "idle",
  lie: "deadB",
  pushUps: "crouch",
  sitUps: "crouch",
  hammering: "idle",
  working: "idle",
};

/** Standing still this long (seconds, a random span) brings an idle variation: a look around, a stretch. */
const FIDGET_AFTER: [number, number] = [7, 16];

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
  /** A move to play once (moves.ts); a new `key` plays it again. */
  oneShot?: { name: OneShotName; key: number } | null;
  /** A stance to hold (guarding, a monster's wind-up, a Denizen's habit), blended in and out. */
  stance?: StanceName | null;
  /** No weapon in hand. */
  unarmed?: boolean;
  /** A Denizen's own weapon instead of the class's (Seraphina's bow, Tyrian's daggers). */
  ownWeapon?: "bow" | "daggers";
  /** Pointed elven ears (Seraphina). */
  elf?: boolean;
  /** Server-owned combat draw flag. A callback reads live network state without a React re-render. */
  weaponDrawn?: boolean | (() => boolean);
  /** Which fall to play when dead (monsters vary; C is the skeletons' collapse). */
  deathStyle?: "A" | "B" | "C";
  /** Idle variations now and then while standing still (on by default). */
  fidget?: boolean;
  /** Receives the right hand's weapon slot (where a staff or crossbow is), for effects. */
  handRef?: RefObject<THREE.Object3D | null>;
  /** Monster look: tint, glow and opacity over the parts' colours. */
  tint?: AvatarTint;
  /** performance.now() of the last hit taken, for a quick white flash. */
  flashAt?: RefObject<number>;
  /** Equipped gear's look (weapon, headgear, armour), over the recipe and class. */
  gear?: GearLookRecipe;
  /** Checking stats: 1 or 2 holds out a hand with a small glowing panel (2: shared, glows green). */
  statsPanel?: PanelState;
  /** performance.now() of a level-up: a pillar of light and a cheer. */
  levelUpAt?: number;
  /** performance.now() of a rank presented by a trainer: a larger, violet pillar and circle. */
  rankUpAt?: number;
  /** True stats locally, estimated by level for remote Legends until publicly synced. */
  auraStrength?: number;
  auraLevel?: number;
  auraAffinity?: string;
  /** Public server output, 0 when concealed. */
  auraOutput?: number;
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
  stance = null,
  unarmed = false,
  ownWeapon,
  elf = false,
  weaponDrawn = true,
  deathStyle = "A",
  fidget = true,
  handRef,
  gear,
  statsPanel = 0,
  levelUpAt = 0,
  rankUpAt = 0,
  auraStrength,
  auraLevel = 1,
  auraAffinity,
  auraOutput = 1,
}: LegendAvatarProps) {
  // Rebuild only when the look actually changes, not when a new recipe object with the same values arrives.
  const lookKey = `${classId}|${unarmed}|${ownWeapon ?? ""}|${JSON.stringify(recipe)}|${JSON.stringify(gear ?? {})}`;
  const recipeLayout = useMemo(() => layoutFor(recipe, classId, unarmed, gear, ownWeapon), [lookKey]);
  const layout = layoutOverride ?? recipeLayout;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const assets = useLegendAssets(layout.bundles);
  const ready = assets !== null && layout.bundles.every((b) => assets.bundles[b]);

  // Keep showing the previous Legend while new parts download.
  const lastBuilt = useRef<BuiltLegend | null>(null);
  const built = useMemo(() => (ready ? buildLegend(assets, layout, classId) : null), [ready, assets, layout, classId]);
  const shown = built ?? lastBuilt.current;
  // The extra clips (emotes, sitting, lying down, working) join once they've downloaded.
  const extra = useExtraAnims();
  const extraReady = Boolean(shown && extra);
  if (shown && extra && !shown.actions.wave) addExtraClips(shown, extra.animations);

  useEffect(() => {
    if (!built) return;
    if (handRef) handRef.current = built.root.getObjectByName(bone("handslot.r")) ?? null;
    const previous = lastBuilt.current;
    lastBuilt.current = built;
    if (previous && previous !== built) previous.dispose();
    onReadyRef.current?.();
  }, [built]);

  // Elven ears (npcExtras.ts; the longbow is built with the rest of the gear).
  const skinHex = SKIN_TONES[recipe.sk]?.hex ?? SKIN_TONES[0]!.hex;
  useEffect(() => {
    if (!shown) return;
    const added: THREE.Object3D[] = [];
    if (elf) {
      const head = shown.root.getObjectByName(bone("head"));
      if (head) {
        const ears = makeElfEars(skinHex);
        head.add(ears);
        added.push(ears);
      }
    }
    return () => added.forEach(disposeExtra);
  }, [shown, elf, skinHex]);

  useEffect(
    () => () => {
      lastBuilt.current?.dispose();
      lastBuilt.current = null;
    },
    [],
  );

  // Start or cross-fade the requested animation. "air" plays Jump_Start, then
  // loops Jump_Idle; landing into "idle" plays Jump_Land first. A posture
  // (sitting, lying down…) plays its way down, then holds; leaving it plays
  // its way up first.
  const current = useRef<THREE.AnimationAction | null>(null);
  const wasAir = useRef(false);
  const prevAnimation = useRef<AnimationName | null>(null);
  /** The looping clip to return to after a one-shot. */
  const baseRef = useRef<THREE.AnimationAction | null>(null);
  const animationRef = useRef(animation);
  animationRef.current = animation;
  /** When the current state began (idle variations wait for a while of standing still). */
  const idleSince = useRef(performance.now());
  useEffect(() => {
    if (!shown) return;
    const { actions, mixer } = shown;
    const fadeTo = (next: THREE.AnimationAction | undefined, time = 0.2, speed = 1) => {
      if (!next) return;
      const prev = current.current;
      if (prev === next) return;
      next.reset().setEffectiveTimeScale(speed).play();
      if (prev && prev.getMixer() === mixer) next.crossFadeFrom(prev, time, false);
      current.current = next;
    };
    /** The looping clip for a state (postures: their hold, or a stand-in until the extra clips arrive). */
    const loopFor = (a: AnimationName): THREE.AnimationAction | undefined => {
      if (isPosture(a)) return actions[POSTURES[a].loop] ?? actions[POSTURE_STANDIN[a]] ?? actions.idle;
      if (a === "air") return actions.idle;
      if (a === "crouch") return actions.crouch ?? actions.idle;
      if (a === "sneak") return actions.sneak ?? actions.walk;
      return actions[a as ClipName] ?? actions.idle;
    };
    const ground = loopFor(animation);
    let onFinished: ((e: { action: THREE.AnimationAction }) => void) | null = null;
    baseRef.current = ground ?? null;
    const before = prevAnimation.current;
    const first = before === null;
    prevAnimation.current = animation;
    idleSince.current = performance.now();

    if (animation === "dead") {
      fadeTo((deathStyle === "B" && actions.deadB) || (deathStyle === "C" && actions.deadC) || actions.dead, 0.1);
    } else if (animation === "spawn") {
      fadeTo(actions[animation], 0.1);
    } else if (animation === "air") {
      fadeTo(actions.jumpStart ?? actions.jumpAir, 0.08);
      onFinished = (e) => {
        if (e.action === actions.jumpStart) fadeTo(actions.jumpAir, 0.1);
      };
    } else if (isPosture(animation)) {
      // Into a posture: its way down (unless we're only now seeing someone already in it), then the hold.
      const down = !first && before !== animation ? POSTURES[animation].down : undefined;
      const way = down && actions[down];
      if (way) {
        fadeTo(way, 0.18);
        onFinished = (e) => {
          if (e.action === way) fadeTo(ground, 0.15);
        };
      } else fadeTo(ground, first ? 0 : 0.3);
    } else if (before === "dead" && POSTURES.lie.up && actions[POSTURES.lie.up]) {
      // Back up after falling (a Revival Charm): the get-up from lying down.
      const up = actions[POSTURES.lie.up]!;
      fadeTo(up, 0.15, POSTURES.lie.upSpeed ?? 1);
      onFinished = (e) => {
        if (e.action === up) fadeTo(ground, 0.2);
      };
    } else if (before && isPosture(before) && POSTURES[before].up && actions[POSTURES[before].up!]) {
      // Out of a posture: back on the feet first.
      const up = actions[POSTURES[before].up!]!;
      fadeTo(up, 0.12, POSTURES[before].upSpeed ?? 1);
      onFinished = (e) => {
        if (e.action === up) fadeTo(ground, 0.2);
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

  // The extra clips arrived while holding a posture's stand-in: swap in the real hold.
  useEffect(() => {
    if (!shown || !extraReady || !isPosture(animationRef.current)) return;
    const loop = shown.actions[POSTURES[animationRef.current].loop];
    const prev = current.current;
    if (!loop || prev === loop) return;
    loop.reset().play();
    if (prev) loop.crossFadeFrom(prev, 0.3, false);
    current.current = loop;
    baseRef.current = loop;
  }, [shown, extraReady]);

  /** Plays a clip once over the current state, then eases back into it. Returns a cleanup. */
  const playOver = (action: THREE.AnimationAction, speed: number, fade = 0.06) => {
    if (!shown) return () => {};
    const { actions, mixer } = shown;
    action.setEffectiveTimeScale(speed);
    const prev = current.current;
    action.reset().play();
    if (prev && prev !== action) action.crossFadeFrom(prev, fade, false);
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
  };
  const fidgetCleanup = useRef<(() => void) | null>(null);
  const nextFidget = useRef(FIDGET_AFTER[0] + Math.random() * (FIDGET_AFTER[1] - FIDGET_AFTER[0]));

  // Moves: the keyframed pose starts now; a move with a pack clip plays it over
  // the current state, then eases back into it. A move whose clip hasn't
  // downloaded yet plays its simpler stand-in.
  const move = useRef<{ name: OneShotName; start: number } | null>(null);
  useEffect(() => {
    if (!shown || !oneShot) return;
    if (animationRef.current === "dead" || animationRef.current === "spawn") return;
    const name = playableMove(oneShot.name, (c) => Boolean(shown.actions[c]));
    const def = MOVES[name];
    if (!def) return;
    move.current = { name, start: performance.now() };
    idleSince.current = performance.now();
    if (!def.clip) return;
    const action = shown.actions[def.clip];
    if (!action) return;
    return playOver(action, def.clipSpeed ?? 1);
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
  const outer = useRef<THREE.Group>(null);
  const leanGroup = useRef<THREE.Group>(null);
  const motion = useRef(newMotion());
  const dustApi = useRef<DustApi | null>(null);
  const poseGroup = useRef<THREE.Group>(null);
  const flipPivot = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const flashing = useRef(false);
  const lastDrawn = useRef<boolean | null>(null);
  const sheathClipCleanup = useRef<(() => void) | null>(null);
  /** While reaching for the hip or back, the weapon swaps places at this moment (ms). */
  const swapAt = useRef(0);
  useEffect(() => () => sheathClipCleanup.current?.(), []);
  const [staffGlint, setStaffGlint] = useState(0);
  // Checking stats wins over idle habits, but not over fighting stances.
  const stanceRef = useRef(stance);
  stanceRef.current = stance ?? (statsPanel ? "presentStats" : null);
  // The level-up cheer plays once per level-up.
  const cheered = useRef(0);
  useEffect(() => {
    if (!levelUpAt || levelUpAt === cheered.current || performance.now() - levelUpAt > 1500) return;
    cheered.current = levelUpAt;
    if (animationRef.current === "dead" || !shown) return;
    const name = playableMove("cheer", (c) => Boolean(shown.actions[c]));
    move.current = { name, start: performance.now() };
    const clip = MOVES[name].clip;
    const action = clip && shown.actions[clip];
    if (action) return playOver(action, MOVES[name].clipSpeed ?? 1);
  }, [levelUpAt]);
  const stanceState = useRef<{ name: StanceName | null; w: number }>({ name: null, w: 0 });
  const posed = useRef<PoseScratch | null>(null);
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    if (shown) {
      const scratch = (posed.current ??= poseScratch());
      restorePose(scratch);
      // Slowed for a beat in an epic moment: only how it looks here, never where anyone is.
      shown.mixer.update(dt * visualTimeScale());
      const dead = animationRef.current === "dead" || animationRef.current === "spawn";
      // Standing about: now and then a look around or a stretch (never mid-move or in a stance).
      if (fidget && animationRef.current === "idle" && !move.current && !stanceRef.current && current.current === baseRef.current) {
        if ((performance.now() - idleSince.current) / 1000 > nextFidget.current) {
          const clip = Math.random() < 0.6 ? shown.actions.idleB : shown.actions.idleC;
          fidgetCleanup.current?.();
          if (clip) fidgetCleanup.current = playOver(clip, 1, 0.4);
          idleSince.current = performance.now() + (clip?.getClip().duration ?? 0) * 1000;
          nextFidget.current = FIDGET_AFTER[0] + Math.random() * (FIDGET_AFTER[1] - FIDGET_AFTER[0]);
        }
      }
      // Stances blend in and out over ~0.2 s; a new stance replaces the old once it has faded.
      const st = stanceState.current;
      const want = dead ? null : stanceRef.current;
      if (want && st.name !== want && st.w < 0.05) st.name = want;
      st.w = Math.max(0, Math.min(1, st.w + (want && st.name === want ? dt : -dt) * 5));
      if (st.w === 0 && !want) st.name = null;
      const pose = scratch.pose;
      pose.bones.clear();
      pose.lunge = pose.lift = pose.turn = pose.flip = 0;
      let moveEnv = 0;
      const m = move.current;
      // Walking off ends an emote at once (its clip fades out with the change of animation).
      const walking = animationRef.current !== "idle" && animationRef.current !== "crouch" && !isPosture(animationRef.current);
      if (m && walking && MOVES[m.name].stopOnMove) move.current = null;
      if (m && !dead && move.current) {
        const def = MOVES[m.name];
        const t = (performance.now() - m.start) / 1000;
        if (t >= def.duration) move.current = null;
        else {
          sampleMove(def, t, pose);
          moveEnv = Math.min(1, t / 0.06, (def.duration - t) / 0.12);
        }
      }
      if (st.name && st.w > 0) addPose(pose, STANCES[st.name], st.w * (1 - moveEnv));
      // On some devices the extra sitting GLB loads after the user taps Sit
      // (or Safari fails to fetch it). Crouching as a stand-in leaves a Legend
      // upright ON the couch. Give the shared skeleton a real seated profile
      // until Sit_Chair_Idle arrives, with thighs forward and knees bent.
      if (animationRef.current === "sitChair" && !shown.actions.sitChair) {
        pose.bones.set("upperleg.l", [-1.42, 0, 0]);
        pose.bones.set("upperleg.r", [-1.42, 0, 0]);
        pose.bones.set("lowerleg.l", [1.60, 0, 0]);
        pose.bones.set("lowerleg.r", [1.60, 0, 0]);
        pose.bones.set("spine", [0.09, 0, 0]);
        pose.bones.set("upperarm.l", [0.19, 0, 0.12]);
        pose.bones.set("upperarm.r", [0.19, 0, -0.12]);
        pose.lift -= 0.30;
      }
      applyPose(shown, pose, scratch);
      poseGroup.current?.position.set(0, pose.lift, pose.lunge);
      if (poseGroup.current) poseGroup.current.rotation.y = pose.turn;
      if (flipPivot.current) flipPivot.current.rotation.x = pose.flip;
    }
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
    if (shown) {
      const drawn = typeof weaponDrawn === "function" ? weaponDrawn() : weaponDrawn;
      const now = performance.now();
      // Drawing a staff or sword calls it into the hand; putting it away leaves a brief glint.
      if (lastDrawn.current !== null && lastDrawn.current !== drawn) {
        if (classId === "mage" || classId === "swordsman") {
          setStaffGlint(now);
          swapAt.current = 0;
        } else if (animationRef.current === "idle" && !move.current && shown.actions.interact) {
          // Reach to the hip/back on stow or draw; the blade changes hands when the
          // hand gets there, not before. An actual combat move takes priority.
          sheathClipCleanup.current?.();
          sheathClipCleanup.current = playOver(shown.actions.interact, 1.65, 0.12);
          swapAt.current = now + SHEATH_REACH_MS;
        } else swapAt.current = 0;
      }
      lastDrawn.current = drawn;
      // Mid-reach the weapon keeps its old place; drawing in a fight is instant.
      const showDrawn = now < swapAt.current ? !drawn : drawn;
      if (shown.weaponHand) shown.weaponHand.visible = showDrawn;
      if (shown.weaponHolster) shown.weaponHolster.visible = !showDrawn;
      const book = shown.root.getObjectByName("nexus-floating-grimoire");
      if (book) {
        const t = performance.now() / 1000;
        book.position.y = 1.04 + Math.sin(t * 1.6) * 0.055;
        book.rotation.y = Math.PI + Math.sin(t * 0.65) * 0.055;
        book.rotation.z = 0.04 + Math.sin(t * 1.2) * 0.025;
      }
    }
    if (liftRef && body.current) {
      const y = liftRef.current ?? 0;
      body.current.position.y = y;
      // The shadow stays on the ground and shrinks as the Legend rises.
      shadow.current?.scale.setScalar(Math.max(0.55, 1 - y * 0.35));
    }
    // Lean into speed and turns, squash on landing, dust underfoot (not while seated, lying or fallen).
    if (outer.current && leanGroup.current) {
      const a = animationRef.current;
      const calm = a === "dead" || isPosture(a) || Boolean(layoutOverride);
      stepMotion(motion.current, outer.current, leanGroup.current, liftRef?.current ?? 0, Math.min(delta, 0.1), calm, dustApi.current);
    }
  });

  return (
    <group ref={outer} position={position} rotation={[0, rotationY, 0]}>
      <mesh ref={shadow} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={blobShadowTexture()} transparent depthWrite={false} />
      </mesh>
      <group ref={body}>
        <group ref={leanGroup}>
        <group ref={poseGroup}>
          <group ref={flipPivot} position={[0, FLIP_PIVOT, 0]}>
            <group position={[0, -FLIP_PIVOT, 0]}>
              {shown ? <primitive object={shown.root} scale={LEGEND_SCALE} /> : <SummoningGlyph y={0.8} />}
            </group>
          </group>
        </group>
        </group>
        {/* New parts still downloading: keep the current look and show a small glyph above the head. */}
        {shown && !ready && <SummoningGlyph y={1.95} size={0.16} />}
        {statsPanel > 0 && <StatsHologram shared={statsPanel === 2} />}
      </group>
      {levelUpAt > 0 && <LevelUpAura at={levelUpAt} />}
      {rankUpAt > 0 && <LevelUpAura at={rankUpAt} rank />}
      {(classId === "mage" || classId === "swordsman") && staffGlint > 0 && (
        <StaffSheathGlint at={staffGlint} color={classId === "mage" ? "#AB83FF" : "#E8C46A"} light={classId === "mage" ? "#B29AFF" : "#FFE2A0"} />
      )}
      {!layoutOverride && <Dust api={dustApi} />}
      {layout.aura && auraOutput > 0 && <PathAura color={layout.aura} output={auraOutput} />}
      {!layoutOverride && !unarmed && (
        <PowerAura color={auraColorFor(classId, gear?.br, auraAffinity)} level={auraLevel} strength={auraStrength} output={auraOutput} />
      )}
    </group>
  );
}

/** A brief flash when a Mage's staff or a Swordsman's blade is called or dismissed (violet for staffs, steel-gold for swords). */
function StaffSheathGlint({ at, color = "#AB83FF", light = "#B29AFF" }: { at: number; color?: string; light?: string }) {
  const glow = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!glow.current) return;
    const left = Math.max(0, 1 - (performance.now() - at) / 420);
    glow.current.visible = left > 0;
    glow.current.scale.setScalar(0.2 + (1 - left) * 0.6);
  });
  return <group ref={glow} position={[0.32, 1.0, 0.24]}>
    <mesh rotation={[-Math.PI/2, 0, 0]}>
      <torusGeometry args={[0.38, 0.035, 6, 22]} />
      <meshBasicMaterial color={color} transparent opacity={0.75} depthWrite={false} />
    </mesh>
    <pointLight color={light} intensity={1} distance={2} />
  </group>;
}

/* ---------- Moves over the clips ---------- */

/** A somersault turns around the middle of the body. */
const FLIP_PIVOT = 0.55;

interface PoseScratch {
  pose: SampledPose;
  /** Bones changed last frame and their quaternions before the change. */
  saved: Array<[THREE.Object3D, THREE.Quaternion]>;
  used: number;
  model: Map<THREE.Object3D, THREE.Quaternion>;
  accum: Map<THREE.Object3D, THREE.Quaternion>;
}

function poseScratch(): PoseScratch {
  return { pose: emptyPose(), saved: [], used: 0, model: new Map(), accum: new Map() };
}

/** Puts back what the last frame changed, so bones the clip doesn't animate don't drift. */
function restorePose(s: PoseScratch) {
  for (let i = 0; i < s.used; i++) {
    const [bone, q] = s.saved[i]!;
    bone.quaternion.copy(q);
  }
  s.used = 0;
}

const euler = new THREE.Euler(0, 0, 0, "YXZ");
const qR = new THREE.Quaternion();
const qA = new THREE.Quaternion();
const qP = new THREE.Quaternion();
const qT = new THREE.Quaternion();
const IDENTITY = new THREE.Quaternion();
const quatPool: THREE.Quaternion[] = [];

/** The bone's rotation in the character's own space (the rig root's frame). */
function modelQuat(bone: THREE.Object3D, root: THREE.Object3D, cache: Map<THREE.Object3D, THREE.Quaternion>, out: THREE.Quaternion) {
  const known = cache.get(bone);
  if (known) return out.copy(known);
  out.identity();
  const chain: THREE.Object3D[] = [];
  for (let o: THREE.Object3D | null = bone; o && o !== root; o = o.parent) chain.push(o);
  for (let i = chain.length - 1; i >= 0; i--) out.multiply(chain[i]!.quaternion);
  return out;
}

/**
 * Turns each bone by its pose offset in the character's space, carried along
 * by its parents' offsets (an arm raised "forward" stays forward of a turned
 * chest).
 */
function applyPose(built: BuiltLegend, pose: SampledPose, s: PoseScratch) {
  if (pose.bones.size === 0) return;
  s.model.clear();
  s.accum.clear();
  let pool = 0;
  const take = () => (quatPool[pool] ??= new THREE.Quaternion()) && quatPool[pool++]!;
  for (const name of POSE_BONES) {
    const bone = built.poseBones.get(name);
    if (!bone) continue;
    const parent = bone.parent;
    const accumParent = (parent && s.accum.get(parent)) || IDENTITY;
    const r = pose.bones.get(name);
    modelQuat(parent ?? bone, built.root, s.model, qP);
    if (r) {
      // Remember the clip's value for restorePose.
      const slot = (s.saved[s.used] ??= [bone, new THREE.Quaternion()]);
      slot[0] = bone;
      slot[1].copy(bone.quaternion);
      s.used++;
      qR.setFromEuler(euler.set(r[0], r[1], r[2]));
      // In the parent's carried frame: A·R·A⁻¹, then into the parent's local space: P⁻¹·(…)·P.
      qA.copy(accumParent).multiply(qR).multiply(qT.copy(accumParent).invert());
      qT.copy(qP).invert().multiply(qA).multiply(qP);
      bone.quaternion.premultiply(qT);
      s.accum.set(bone, take().copy(accumParent).multiply(qR));
    } else if (accumParent !== IDENTITY) {
      s.accum.set(bone, accumParent);
    }
    s.model.set(bone, take().copy(qP).multiply(bone.quaternion));
  }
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
