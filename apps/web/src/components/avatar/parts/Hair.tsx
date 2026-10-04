"use client";

import * as THREE from "three";
import { toon } from "../../three/toon";
import { RIG, type PartProps } from "../rig";

// Index matches HAIR_STYLES in the shared package:
// 0 Crop, 1 Spiky, 2 Long, 3 Bun, 4 Mohawk, 5 Swept, 6 Twin tails, 7 Shaved.

const R = RIG.headRadius;
const UP = new THREE.Vector3(0, 1, 0);

/** Top cap + back cap: the base every full style sits on. */
function Cap({
  mat,
  radius = R * 1.07,
  front = 1.12,
  back = 2.05,
}: {
  mat: THREE.Material;
  radius?: number;
  front?: number;
  back?: number;
}) {
  return (
    <group>
      <mesh material={mat}>
        <sphereGeometry args={[radius, 28, 12, 0, Math.PI * 2, 0, front]} />
      </mesh>
      <mesh material={mat}>
        <sphereGeometry args={[radius * 0.995, 24, 14, Math.PI, Math.PI, 0, back]} />
      </mesh>
    </group>
  );
}

/** A cone pointing along the outward normal at spherical angles (theta from top, phi around). */
function Spike({
  mat,
  theta,
  phi,
  length = 0.26,
  radius = 0.09,
  flat = 1,
}: {
  mat: THREE.Material;
  theta: number;
  phi: number;
  length?: number;
  radius?: number;
  flat?: number;
}) {
  const n = new THREE.Vector3(Math.sin(theta) * Math.sin(phi), Math.cos(theta), Math.sin(theta) * Math.cos(phi));
  const q = new THREE.Quaternion().setFromUnitVectors(UP, n);
  const p = n.clone().multiplyScalar(R);
  return (
    <group position={p} quaternion={q}>
      <mesh material={mat} position={[0, length * 0.42, 0]} scale={[flat, 1, 1]}>
        <coneGeometry args={[radius, length, 8]} />
      </mesh>
    </group>
  );
}

export function HairPart({ recipe, palette }: PartProps) {
  const mat = toon(palette.hair);
  const dark = toon(palette.hairDark);

  switch (recipe.hs) {
    case 1: // Spiky
      return (
        <group>
          <Cap mat={mat} />
          {[
            [0.15, 0],
            [0.55, 0.4],
            [0.55, -0.4],
            [0.6, Math.PI],
            [0.75, 0.6 * Math.PI],
            [0.75, -0.6 * Math.PI],
            [0.95, 0.85 * Math.PI],
            [0.95, -0.85 * Math.PI],
            [0.85, 0.12],
          ].map(([theta, phi], i) => (
            <Spike key={i} mat={i % 2 ? mat : dark} theta={theta!} phi={phi!} />
          ))}
        </group>
      );
    case 2: // Long
      return (
        <group>
          <Cap mat={mat} />
          <mesh material={mat} position={[0, -0.28, -0.2]} scale={[1, 1.4, 0.5]}>
            <sphereGeometry args={[R * 0.95, 20, 14]} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} material={dark} position={[s * R * 0.9, -0.2, 0.08]} rotation={[0, 0, s * 0.08]}>
              <capsuleGeometry args={[0.07, 0.32, 4, 10]} />
            </mesh>
          ))}
          <Fringe mat={mat} />
        </group>
      );
    case 3: // Bun
      return (
        <group>
          <Cap mat={mat} />
          <mesh material={dark} position={[0, R * 0.85, -R * 0.55]}>
            <sphereGeometry args={[0.17, 16, 12]} />
          </mesh>
          <Fringe mat={mat} />
        </group>
      );
    case 4: // Mohawk
      return (
        <group>
          {[-0.75, -0.35, 0.05, 0.45, 0.85, 1.25].map((t, i) => (
            <Spike key={i} mat={i % 2 ? mat : dark} theta={Math.abs(t)} phi={t < 0 ? 0 : Math.PI} length={0.24} radius={0.1} flat={0.35} />
          ))}
        </group>
      );
    case 5: // Swept
      return (
        <group>
          <Cap mat={mat} />
          <mesh material={mat} position={[0.1, R * 0.72, R * 0.55]} rotation={[0.35, 0, -0.45]} scale={[1.7, 0.5, 0.95]}>
            <sphereGeometry args={[0.2, 18, 12]} />
          </mesh>
        </group>
      );
    case 6: // Twin tails
      return (
        <group>
          <Cap mat={mat} />
          {[-1, 1].map((s) => (
            <group key={s} position={[s * R * 0.95, 0.12, -0.08]}>
              <mesh material={toon(palette.outfit)}>
                <sphereGeometry args={[0.06, 10, 8]} />
              </mesh>
              <mesh material={mat} position={[s * 0.09, -0.24, -0.02]} rotation={[0, 0, s * 0.3]}>
                <capsuleGeometry args={[0.1, 0.3, 4, 12]} />
              </mesh>
            </group>
          ))}
          <Fringe mat={mat} />
        </group>
      );
    case 7: // Shaved
      return <Cap mat={dark} radius={R * 1.012} front={1.08} back={1.95} />;
    default: // Crop
      return (
        <group>
          <Cap mat={mat} />
          <Fringe mat={mat} />
        </group>
      );
  }
}

/** Short bangs across the forehead. */
function Fringe({ mat }: { mat: THREE.Material }) {
  return (
    <group>
      {[-0.18, 0, 0.18].map((x, i) => (
        <mesh key={i} material={mat} position={[x, R * 0.62, R * 0.72]} rotation={[0.9, 0, -x * 1.2]} scale={[1, 0.55, 1]}>
          <sphereGeometry args={[0.13, 14, 10]} />
        </mesh>
      ))}
    </group>
  );
}
