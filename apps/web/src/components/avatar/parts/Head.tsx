"use client";

import { useMemo } from "react";
import { softBoxGeometry, toon } from "../../three/toon";
import { RIG, type PartProps } from "../rig";

/** Per head shape: overall scale applied to head, face and hair together. */
export const HEAD_SCALES: ReadonlyArray<[number, number, number]> = [
  [1, 1, 1], // Round
  [1.02, 0.97, 1], // Soft square
  [0.92, 1.1, 0.95], // Tall oval
  [1.12, 0.92, 1.0], // Wide
];

export function headScale(shape: number): [number, number, number] {
  return HEAD_SCALES[shape] ?? HEAD_SCALES[0]!;
}

/** Extra hair scale so hair clears the corners of the soft-square head. */
export function hairScale(shape: number): number {
  return shape === 1 ? 1.12 : 1;
}

export function HeadPart({ recipe, palette }: PartProps) {
  const skin = toon(palette.skin);
  const squareGeo = useMemo(() => (recipe.hd === 1 ? softBoxGeometry(RIG.headRadius * 1.86, 0.62) : null), [recipe.hd]);
  return (
    <group>
      {squareGeo ? (
        <mesh geometry={squareGeo} material={skin} />
      ) : (
        <mesh material={skin}>
          <sphereGeometry args={[RIG.headRadius, 28, 20]} />
        </mesh>
      )}
      {/* Ears */}
      {[-1, 1].map((side) => (
        <mesh key={side} material={skin} position={[side * RIG.headRadius * 0.97, -0.03, 0]} scale={[0.6, 1, 0.8]}>
          <sphereGeometry args={[0.075, 12, 10]} />
        </mesh>
      ))}
    </group>
  );
}
