"use client";

import { useFrame } from "@react-three/fiber";
import { visualTimeScale } from "../fx/look";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { CREATURE_META, type MonsterLook } from "@eternal-nexus/shared";
import { loadGLTF } from "../three/gltf";

// The wilds' creatures: Quaternius Ultimate Monsters and Ultimate Animated
// Animals (public/models/creatures.glb) and the dragon (dragon.glb), built by
// tools/models/build-wilds.mjs. Re-tinted and flat-shaded with the palette
// atlas kept crisp, so they sit with the KayKit capital and Legends. Each
// plays four clips by role: rest, moving, attacking and falling.

export const CREATURES_URL = "/models/creatures.glb";
export const DRAGON_URL = "/models/dragon.glb";
/** A Legend's height in metres (MonsterLook.scale is in Legend heights). */
export const LEGEND_HEIGHT = 1.8;

export type CreatureAnim = "spawn" | "idle" | "walk" | "run" | "attack" | "dead";

const urlOf = (name: string) => (name === "dragon" ? DRAGON_URL : CREATURES_URL);

/** The model file for a creature (shared, cached). */
export function useCreatureModel(name: string): GLTF | null {
  const url = urlOf(name);
  const [gltf, setGltf] = useState<GLTF | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadGLTF(url)
      .then((g) => !cancelled && setGltf(g))
      .catch((e: unknown) => console.warn("creature models:", e));
    return () => {
      cancelled = true;
    };
  }, [url]);
  return gltf;
}

/** Metres per model unit, for a creature `look.scale` Legends tall. */
export function creatureScale(name: string, scale: number) {
  const meta = CREATURE_META[name];
  return meta ? (scale * LEGEND_HEIGHT) / meta.height : scale;
}

interface Built {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: { idle?: THREE.AnimationAction; move?: THREE.AnimationAction; attack?: THREE.AnimationAction; death?: THREE.AnimationAction; hit?: THREE.AnimationAction };
  materials: THREE.MeshLambertMaterial[];
}

/** Its own glow: a faint wash normally, a stronger inner light for heavily tinted (corrupted) creatures. */
const glowBase = (tintMix: number) => (tintMix > 0.6 ? 0.1 : 0.18);

/** Palette atlases are tiny (32 × 32): sampled crisply, never blurred. */
function crisp(map: THREE.Texture | null | undefined) {
  if (!map) return null;
  map.magFilter = THREE.NearestFilter;
  map.minFilter = THREE.NearestFilter;
  map.generateMipmaps = false;
  map.needsUpdate = true;
  return map;
}

/**
 * Recolours a Quaternius material to sit with the KayKit capital: colours
 * lifted towards KayKit's bright palette, re-tinted by luminance (so the
 * model's own shading and details survive), and a soft rim of light.
 */
function kayKitLook(material: THREE.MeshLambertMaterial, tint: string, strength = 0.55): THREE.MeshLambertMaterial {
  const t = new THREE.Color(tint);
  const mix = tint.toUpperCase() === "#FFFFFF" ? 0 : strength;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTint = { value: t };
    shader.uniforms.uTintMix = { value: mix };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uTint;\nuniform float uTintMix;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
vec3 kk = pow( max( diffuseColor.rgb, vec3( 0.0 ) ), vec3( 0.8 ) ) * 1.15;
float kkL = dot( kk, vec3( 0.299, 0.587, 0.114 ) );
diffuseColor.rgb = mix( kk, uTint * ( 0.35 + 1.1 * kkL ), uTintMix );`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
float kkRim = pow( 1.0 - clamp( abs( dot( normal, normalize( vViewPosition ) ) ), 0.0, 1.0 ), 2.5 );
totalEmissiveRadiance += ( diffuseColor.rgb * 0.6 + 0.25 ) * kkRim * 0.35;`,
      );
  };
  material.customProgramCacheKey = () => `kaykit-look:${mix}`;
  return material;
}

function build(gltf: GLTF, name: string, look: Pick<MonsterLook, "tint" | "glow" | "opacity">, fog = true, tintMix = 0.55): Built | null {
  const src = gltf.scene.getObjectByName(name);
  if (!src) return null;
  const root = cloneSkeleton(src);
  root.position.set(0, 0, 0);
  const materials: THREE.MeshLambertMaterial[] = [];
  const cache = new Map<string, THREE.MeshLambertMaterial>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const old = mesh.material as THREE.MeshStandardMaterial;
    let mat = cache.get(old.uuid);
    if (!mat) {
      mat = kayKitLook(
        new THREE.MeshLambertMaterial({
          map: crisp(old.map),
          color: new THREE.Color(old.map ? "#FFFFFF" : old.color),
          emissive: new THREE.Color(look.glow),
          emissiveIntensity: look.glow === "#000000" ? 0 : glowBase(tintMix),
          flatShading: true,
          transparent: look.opacity < 1,
          opacity: look.opacity,
          depthWrite: look.opacity >= 1,
          fog,
        }),
        look.tint,
        tintMix,
      );
      cache.set(old.uuid, mat);
      materials.push(mat);
    }
    mesh.material = mat;
    mesh.castShadow = true;
    // Skinned bounds don't follow the animation.
    mesh.frustumCulled = false;
  });
  const mixer = new THREE.AnimationMixer(root);
  const clips = gltf.animations.filter((a) => a.name.startsWith(`${name}|`));
  const byName = (n: string) => clips.find((c) => c.name === `${name}|${n}`);
  const meta = CREATURE_META[name];
  const roles = meta?.clips ?? [];
  const action = (clip: THREE.AnimationClip | undefined) => (clip ? mixer.clipAction(clip) : undefined);
  const actions: Built["actions"] =
    name === "dragon"
      ? {
          idle: action(byName("Flying_Idle")),
          move: action(byName("Fast_Flying")),
          attack: action(byName("Headbutt")),
          hit: action(byName("HitReact")),
          death: action(byName("Death")),
        }
      : {
          idle: action(byName(roles[0] ?? "Idle")),
          move: action(byName(roles[1] ?? "Walk")),
          attack: action(byName(roles[2] ?? "Attack")),
          death: action(byName(roles[3] ?? "Death")),
        };
  for (const once of [actions.attack, actions.death, actions.hit]) {
    if (!once) continue;
    once.setLoop(THREE.LoopOnce, 1);
    once.clampWhenFinished = true;
  }
  actions.idle?.play();
  return { root, mixer, actions, materials };
}

/**
 * One creature, drawn at its size. `anim` follows the server's monster
 * state; `strikeKey` changes for each strike, `hurtKey` for each hit taken.
 */
export function Creature({
  name,
  look,
  anim,
  strikeKey = 0,
  hurtKey = 0,
  flashAt,
  hover = 0,
  fog = true,
  tintMix = 0.55,
}: {
  name: string;
  look: Pick<MonsterLook, "tint" | "glow" | "opacity" | "scale">;
  anim: CreatureAnim;
  strikeKey?: number;
  hurtKey?: number;
  flashAt?: RefObject<number>;
  /** Extra height (the dragon hovers on its wings). */
  hover?: number;
  /** false: never lost in the fog (the dragon high in the sky, seen from far off). */
  fog?: boolean;
  /** How strongly `look.tint` replaces the model's own colours (0.55; corrupted invaders go further). */
  tintMix?: number;
}) {
  const gltf = useCreatureModel(name);
  const built = useMemo(() => (gltf ? build(gltf, name, look, fog, tintMix) : null), [gltf, name, look, fog, tintMix]);
  const current = useRef<THREE.AnimationAction | undefined>(undefined);
  const holder = useRef<THREE.Group>(null);
  const jolt = useRef(0);
  const glow = useMemo(() => new THREE.Color(look.glow), [look.glow]);
  const white = useMemo(() => new THREE.Color("#FFFFFF"), []);
  const scale = creatureScale(name, look.scale);
  const lift = (CREATURE_META[name]?.lift ?? 0) * scale;

  useEffect(
    () => () => {
      built?.mixer.stopAllAction();
      built?.materials.forEach((m) => m.dispose());
    },
    [built],
  );

  // The looping clip for the state: resting, moving (faster when running), or fallen.
  useEffect(() => {
    if (!built) return;
    const a = built.actions;
    const next = anim === "dead" ? a.death : anim === "walk" || anim === "run" ? (a.move ?? a.idle) : anim === "attack" ? (a.attack ?? a.idle) : a.idle;
    if (!next || next === current.current) return;
    if (anim === "run") next.setEffectiveTimeScale(1.35);
    else next.setEffectiveTimeScale(1);
    next.reset().fadeIn(0.15).play();
    current.current?.fadeOut(0.15);
    current.current = next;
  }, [built, anim]);

  // A strike: the attack clip once, then back.
  useEffect(() => {
    if (!built || !strikeKey || anim === "dead") return;
    const a = built.actions.attack;
    if (!a) return;
    a.reset().setEffectiveTimeScale(1.5).fadeIn(0.05).play();
    const back = current.current && current.current !== a ? current.current : built.actions.idle;
    const t = setTimeout(() => {
      if (current.current !== a) a.fadeOut(0.2);
      back?.play();
    }, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [built, strikeKey]);

  // A hit taken: the dragon has a clip; the others jolt.
  useEffect(() => {
    if (!built || !hurtKey) return;
    jolt.current = 1;
    const h = built.actions.hit;
    if (h && anim !== "dead") h.reset().fadeIn(0.05).play().fadeOut(0.4);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [built, hurtKey]);

  useFrame(({ clock }, rawDt) => {
    if (!built) return;
    const dt = Math.min(rawDt, 0.1);
    // Hit-stop and the slow beat of an epic moment (fx/look.ts).
    built.mixer.update(dt * visualTimeScale());
    const g = holder.current;
    if (g) {
      jolt.current = Math.max(0, jolt.current - dt * 6);
      const j = jolt.current;
      g.scale.set(scale * (1 + j * 0.08), scale * (1 - j * 0.1), scale * (1 + j * 0.08));
      g.position.y = lift + (hover ? hover + Math.sin(clock.elapsedTime * 2.4) * 0.35 : 0);
    }
    // A white flash when struck, fading back to its own glow.
    const k = flashAt ? Math.max(0, 1 - (performance.now() - (flashAt.current ?? 0)) / 140) : 0;
    for (const m of built.materials) {
      m.emissive.copy(glow).lerp(white, k);
      m.emissiveIntensity = (look.glow === "#000000" ? 0 : glowBase(tintMix)) + k * 0.9;
    }
  });

  if (!built) return null;
  return (
    <group ref={holder} scale={scale}>
      <primitive object={built.root} />
    </group>
  );
}
