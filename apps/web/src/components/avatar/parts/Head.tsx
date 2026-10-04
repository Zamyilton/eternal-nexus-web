"use client";

import { useMemo } from "react";
import { softBoxGeometry, toon } from "../../three/toon";
import { RIG, type PartProps } from "../rig";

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
