"use client";

import { flat, toon } from "../../three/toon";
import type { WeaponPartProps } from "../rig";

// Weapons are held in the right hand. The origin is the grip point; +Y is
// "up the weapon". The class decides the weapon (Swordsman → sword,
// Mage → staff, Merchant → gadget).

function Sword() {
  return (
    <group>
      <mesh material={toon("#4A3426")}>
        <cylinderGeometry args={[0.022, 0.022, 0.14, 8]} />
      </mesh>
      <mesh material={toon("#E8C46A")} position={[0, -0.085, 0]}>
        <sphereGeometry args={[0.032, 10, 8]} />
      </mesh>
      <mesh material={toon("#E8C46A")} position={[0, 0.08, 0]}>
        <boxGeometry args={[0.2, 0.035, 0.05]} />
      </mesh>
      <mesh material={toon("#D9DEE8")} position={[0, 0.36, 0]}>
        <boxGeometry args={[0.06, 0.5, 0.016]} />
      </mesh>
      <mesh material={toon("#D9DEE8")} position={[0, 0.645, 0]} rotation={[0, Math.PI / 4, 0]} scale={[1, 1, 0.27]}>
        <coneGeometry args={[0.042, 0.08, 4]} />
      </mesh>
      <mesh material={flat("#A98BFF")} position={[0, 0.3, 0.009]}>
        <boxGeometry args={[0.012, 0.36, 0.002]} />
      </mesh>
    </group>
  );
}

function Staff() {
  return (
    <group>
      <mesh material={toon("#6B4A2E")} position={[0, 0.17, 0]}>
        <cylinderGeometry args={[0.024, 0.03, 1.2, 8]} />
      </mesh>
      <mesh material={toon("#E8C46A")} position={[0, 0.75, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.085, 0.016, 6, 18]} />
      </mesh>
      <mesh material={toon("#A98BFF", "#A98BFF", 0.9)} position={[0, 0.84, 0]}>
        <icosahedronGeometry args={[0.075, 1]} />
      </mesh>
      <mesh material={toon("#E8C46A")} position={[0, 0.74, 0]}>
        <coneGeometry args={[0.05, 0.08, 8]} />
      </mesh>
    </group>
  );
}

function Gadget() {
  const brass = toon("#C99A45");
  const dark = toon("#4A3426");
  return (
    <group rotation={[Math.PI / 2, 0, 0]} position={[0, 0.02, 0.06]}>
      <mesh material={brass}>
        <cylinderGeometry args={[0.055, 0.065, 0.2, 12]} />
      </mesh>
      <mesh material={toon("#FF8A3D", "#FF8A3D", 1)} position={[0, 0.115, 0]}>
        <sphereGeometry args={[0.04, 12, 10]} />
      </mesh>
      <group position={[0, -0.02, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <mesh material={dark}>
          <torusGeometry args={[0.078, 0.018, 6, 18]} />
        </mesh>
        {Array.from({ length: 8 }, (_, i) => {
          const a = (i / 8) * Math.PI * 2;
          return (
            <mesh key={i} material={dark} position={[Math.cos(a) * 0.098, Math.sin(a) * 0.098, 0]} rotation={[0, 0, a]}>
              <boxGeometry args={[0.03, 0.022, 0.03]} />
            </mesh>
          );
        })}
      </group>
      <mesh material={brass} position={[0.05, -0.06, 0]} rotation={[0, 0, -0.5]}>
        <cylinderGeometry args={[0.008, 0.008, 0.14, 6]} />
      </mesh>
      <mesh material={toon("#7CF2B0", "#7CF2B0", 0.8)} position={[0.085, -0.005, 0]}>
        <sphereGeometry args={[0.016, 8, 6]} />
      </mesh>
    </group>
  );
}

export function WeaponPart({ kind }: WeaponPartProps) {
  if (kind === "staff") return <Staff />;
  if (kind === "gadget") return <Gadget />;
  return <Sword />;
}
