"use client";

import { toon } from "../../three/toon";
import { RIG, type PartProps } from "../rig";

// Outfit index matches OUTFITS in the shared package:
// 0 Tunic, 1 Robe, 2 Long coat, 3 Vest & sash.
// The outfit dresses the body: torso, sleeves, legs. Body build scales it.

const TORSO_Z = 0.82;

export function TorsoPart({ recipe, palette, build }: PartProps) {
  const sx = build.sx;
  const r = RIG.torsoRadius;
  const isVest = recipe.of === 3;
  const body = toon(isVest ? palette.shirt : palette.outfit);
  const trim = toon(palette.outfitTrim);
  const dark = toon(palette.outfitDark);
  const belt = toon("#4A3426");

  return (
    <group position={[0, RIG.torsoY, 0]}>
      <mesh material={body} scale={[sx, 1, TORSO_Z]}>
        <sphereGeometry args={[r, 22, 16]} />
      </mesh>
      {/* Neck / collar */}
      <mesh material={toon(palette.skin)} position={[0, r * 0.95, 0]}>
        <cylinderGeometry args={[0.07, 0.08, 0.08, 12]} />
      </mesh>

      {recipe.of === 0 && (
        <>
          <mesh material={belt} position={[0, -0.1, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[sx * 0.97, TORSO_Z * 0.98, 1]}>
            <torusGeometry args={[r * 0.95, 0.028, 6, 24]} />
          </mesh>
          <mesh material={trim} position={[0, -0.1, r * TORSO_Z * 0.95]}>
            <boxGeometry args={[0.07, 0.06, 0.03]} />
          </mesh>
          <mesh material={dark} position={[0, r * 0.82, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.09, 0.025, 6, 16]} />
          </mesh>
        </>
      )}

      {recipe.of === 1 && (
        <>
          <mesh material={body} position={[0, -0.33, 0]} scale={[sx, 1, TORSO_Z * 1.05]}>
            <cylinderGeometry args={[r * 0.88, r * 1.25, 0.42, 20]} />
          </mesh>
          <mesh material={trim} position={[0, -0.535, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[sx, TORSO_Z * 1.05, 1]}>
            <torusGeometry args={[r * 1.25, 0.018, 6, 28]} />
          </mesh>
          <mesh material={trim} position={[0, -0.08, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[sx * 0.98, TORSO_Z, 1]}>
            <torusGeometry args={[r * 0.97, 0.03, 6, 24]} />
          </mesh>
        </>
      )}

      {recipe.of === 2 && (
        <>
          {/* Coat tails: open at the front */}
          <mesh material={toon(palette.outfit, undefined, 1, true)} position={[0, -0.26, 0]} scale={[sx, 1, TORSO_Z * 1.05]}>
            <cylinderGeometry args={[r * 0.95, r * 1.22, 0.36, 20, 1, true, Math.PI * 0.18, Math.PI * 1.64]} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} material={dark} position={[s * 0.07, 0.07, r * TORSO_Z * 0.92]} rotation={[-0.3, 0, s * 0.35]}>
              <boxGeometry args={[0.06, 0.22, 0.02]} />
            </mesh>
          ))}
          {[0.02, -0.06, -0.14].map((y) => (
            <mesh key={y} material={trim} position={[0, y, r * TORSO_Z * 0.98]}>
              <sphereGeometry args={[0.02, 8, 6]} />
            </mesh>
          ))}
        </>
      )}

      {isVest && (
        <>
          <mesh material={toon(palette.outfit, undefined, 1, true)} scale={[sx * 1.04, 1.02, TORSO_Z * 1.06]}>
            <sphereGeometry args={[r, 22, 16, Math.PI / 2 + 0.38, Math.PI * 2 - 0.76, 0.3, 1.95]} />
          </mesh>
          <mesh material={toon(palette.outfitDark)} rotation={[Math.PI / 2, 0.55, 0]} scale={[sx * 1.02, TORSO_Z * 1.12, 1]}>
            <torusGeometry args={[r * 1.0, 0.03, 6, 24]} />
          </mesh>
          <mesh material={belt} position={[0, -0.12, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[sx * 0.96, TORSO_Z * 0.97, 1]}>
            <torusGeometry args={[r * 0.93, 0.025, 6, 24]} />
          </mesh>
        </>
      )}
    </group>
  );
}

export function LegsPart({ recipe, palette, build }: PartProps) {
  const pants = toon(recipe.of === 1 ? palette.outfitDark : palette.pants);
  const boots = toon(palette.boots);
  const t = build.limb;
  return (
    <group>
      {[-1, 1].map((s) => (
        <group key={s} position={[s * RIG.legX * build.sx, 0, 0]}>
          <mesh material={pants} position={[0, 0.21, 0]}>
            <capsuleGeometry args={[0.085 * t, 0.16, 4, 10]} />
          </mesh>
          <mesh material={boots} position={[0, 0.055, 0.03]} scale={[1, 0.62, 1.35]}>
            <sphereGeometry args={[0.1 * t, 14, 10]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** One arm, modelled hanging down from the shoulder pivot (origin). */
export function ArmPart({ recipe, palette, build }: PartProps) {
  const sleeve = toon(recipe.of === 3 ? palette.shirt : palette.outfitDark);
  const skin = toon(palette.skin);
  const t = build.limb;
  return (
    <group>
      <mesh material={sleeve} position={[0, -0.13, 0]}>
        <capsuleGeometry args={[0.072 * t, 0.17, 4, 10]} />
      </mesh>
      <mesh material={skin} position={[0, -RIG.armLength + 0.02, 0]}>
        <sphereGeometry args={[0.075 * t, 12, 10]} />
      </mesh>
    </group>
  );
}
