"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef, type ComponentType } from "react";
import type * as THREE from "three";
import type { AppearanceRecipe, ClassId, WeaponKind } from "@eternal-nexus/shared";
import { blobShadowTexture } from "../three/toon";
import { useSceneTime } from "../three/useSceneTime";
import { FacePart } from "./parts/Face";
import { HairPart } from "./parts/Hair";
import { HeadPart } from "./parts/Head";
import { ArmPart, LegsPart, TorsoPart } from "./parts/Outfit";
import { WeaponPart } from "./parts/Weapon";
import { buildOf, hairScale, headScale, resolvePalette, RIG, weaponFor, type PartProps, type WeaponPartProps } from "./rig";

/**
 * Part registry. Every slot is a plain component, so a procedural part can be
 * replaced by one that loads a GLB (e.g. modelled in Blender) without touching
 * the rest of the avatar:
 *
 *   import { useLoader } from "@react-three/fiber";
 *   import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
 *   function GlbHair({ recipe }: PartProps) {
 *     const gltf = useLoader(GLTFLoader, `/models/hair-${recipe.hs}.glb`);
 *     return <primitive object={gltf.scene.clone()} />;
 *   }
 *   AVATAR_PARTS.hair = GlbHair;
 *
 * Model GLB parts facing +Z, origin at the part's anchor (see RIG in rig.ts).
 */
export const AVATAR_PARTS: {
  head: ComponentType<PartProps>;
  face: ComponentType<PartProps>;
  hair: ComponentType<PartProps>;
  torso: ComponentType<PartProps>;
  legs: ComponentType<PartProps>;
  arm: ComponentType<PartProps>;
  weapon: ComponentType<WeaponPartProps>;
} = {
  head: HeadPart,
  face: FacePart,
  hair: HairPart,
  torso: TorsoPart,
  legs: LegsPart,
  arm: ArmPart,
  weapon: WeaponPart,
};

/** Arm and weapon pose per weapon kind: [arm rotation x, arm rotation z], weapon rotation, weapon offset. */
const POSES: Record<WeaponKind, { arm: [number, number]; weaponRot: [number, number, number]; weaponPos: [number, number, number] }> = {
  sword: { arm: [-0.55, -0.18], weaponRot: [1.45, 0, 0.12], weaponPos: [0, -RIG.armLength + 0.02, 0.02] },
  staff: { arm: [-0.12, -0.38], weaponRot: [0.12, 0, 0.38], weaponPos: [0, -RIG.armLength + 0.02, 0] },
  gadget: { arm: [-1.0, -0.1], weaponRot: [1.0, 0, 0.1], weaponPos: [0, -RIG.armLength + 0.02, 0] },
};

export interface AvatarProps {
  recipe: AppearanceRecipe;
  classId: ClassId;
  /** Idle breathing/sway animation. */
  animate?: boolean;
  position?: [number, number, number];
  rotationY?: number;
}

export function Avatar({ recipe, classId, animate = true, position, rotationY = 0 }: AvatarProps) {
  const palette = useMemo(() => resolvePalette(recipe), [recipe]);
  const build = buildOf(recipe);
  const weapon = weaponFor(classId);
  const pose = POSES[weapon];
  const props: PartProps = { recipe, palette, build };
  const P = AVATAR_PARTS;

  const bodyRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const phase = useMemo(() => Math.random() * Math.PI * 2, []);

  const time = useSceneTime();
  useFrame(() => {
    if (!animate) return;
    const t = time.current + phase;
    const breathe = Math.sin(t * 2.1);
    if (bodyRef.current) bodyRef.current.position.y = breathe * 0.012;
    if (headRef.current) {
      headRef.current.rotation.z = Math.sin(t * 0.9) * 0.035;
      headRef.current.rotation.x = Math.sin(t * 0.7) * 0.025;
    }
    if (leftArmRef.current) leftArmRef.current.rotation.x = 0.05 + breathe * 0.05;
    if (rightArmRef.current) rightArmRef.current.rotation.x = pose.arm[0] + breathe * 0.03;
  });

  const shoulderX = RIG.torsoRadius * build.sx + 0.035;

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Blob shadow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
        <planeGeometry args={[0.95 * build.sx, 0.95 * build.sx]} />
        <meshBasicMaterial map={blobShadowTexture()} transparent depthWrite={false} />
      </mesh>

      <P.legs {...props} />
      <group ref={bodyRef}>
        <P.torso {...props} />

        <group ref={leftArmRef} position={[shoulderX, RIG.shoulderY, 0]} rotation={[0.05, 0, 0.2]}>
          <P.arm {...props} />
        </group>
        <group ref={rightArmRef} position={[-shoulderX, RIG.shoulderY, 0]} rotation={[pose.arm[0], 0, pose.arm[1]]}>
          <P.arm {...props} />
          <group position={pose.weaponPos} rotation={pose.weaponRot}>
            <P.weapon kind={weapon} />
          </group>
        </group>

        <group ref={headRef} position={[0, RIG.headY, 0]}>
          <group scale={headScale(recipe.hd)}>
            <P.head {...props} />
            <P.face {...props} />
            <group scale={hairScale(recipe.hd)}>
              <P.hair {...props} />
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}
