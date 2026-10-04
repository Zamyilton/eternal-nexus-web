"use client";

import { flat, toon } from "../../three/toon";
import { RIG, type PartProps } from "../rig";

// Faces sit on the front of the head (+Z). Index matches FACES in the shared package:
// 0 Calm, 1 Fierce, 2 Cheerful, 3 Sly, 4 Sleepy.

const R = RIG.headRadius;
const EYE_X = 0.15;
const EYE_Y = -0.02;
const surfaceZ = (x: number, y: number) => Math.sqrt(Math.max(0, R * R - x * x - y * y)) - 0.012;

function Eye({ x, scaleY = 1 }: { x: number; scaleY?: number }) {
  const z = surfaceZ(x, EYE_Y);
  return (
    <group position={[x, EYE_Y, z]} rotation={[0, x / R, 0]}>
      <mesh material={flat("#1A1426")} scale={[0.8, 1.15 * scaleY, 0.35]}>
        <sphereGeometry args={[0.065, 14, 12]} />
      </mesh>
      <mesh material={flat("#FFFFFF")} position={[0.018, 0.03 * scaleY, 0.02]}>
        <sphereGeometry args={[0.018, 8, 6]} />
      </mesh>
    </group>
  );
}

function ArcEye({ x }: { x: number }) {
  const z = surfaceZ(x, EYE_Y);
  return (
    <mesh material={flat("#1A1426")} position={[x, EYE_Y - 0.02, z]} rotation={[0, x / R, 0]}>
      <torusGeometry args={[0.048, 0.013, 6, 14, Math.PI]} />
    </mesh>
  );
}

function LineEye({ x }: { x: number }) {
  const z = surfaceZ(x, EYE_Y);
  return (
    <mesh material={flat("#1A1426")} position={[x, EYE_Y - 0.02, z]} rotation={[0, x / R, 0]}>
      <boxGeometry args={[0.095, 0.016, 0.012]} />
    </mesh>
  );
}

function Brow({ x, tilt, lift = 0, color }: { x: number; tilt: number; lift?: number; color: string }) {
  const y = 0.115 + lift;
  return (
    <mesh material={toon(color)} position={[x, y, surfaceZ(x, y) + 0.005]} rotation={[0, x / R, tilt]}>
      <boxGeometry args={[0.105, 0.024, 0.02]} />
    </mesh>
  );
}

function Blush() {
  return (
    <>
      {[-1, 1].map((s) => (
        <mesh
          key={s}
          material={flat("#F08A8A")}
          position={[s * 0.25, -0.1, surfaceZ(0.25, -0.1) + 0.016]}
          rotation={[0, (s * 0.25) / R, 0]}
        >
          <circleGeometry args={[0.034, 14]} />
        </mesh>
      ))}
    </>
  );
}

const MOUTH_Y = -0.15;
const mouthZ = surfaceZ(0, MOUTH_Y);

function Smile({ size = 0.05, x = 0, tilt = 0 }: { size?: number; x?: number; tilt?: number }) {
  return (
    <mesh material={flat("#5A1E2A")} position={[x, MOUTH_Y + size * 0.6, mouthZ]} rotation={[0, 0, Math.PI + tilt]}>
      <torusGeometry args={[size, 0.012, 6, 14, Math.PI]} />
    </mesh>
  );
}

export function FacePart({ recipe, palette }: PartProps) {
  const browColor = palette.hairDark;
  switch (recipe.fc) {
    case 1: // Fierce
      return (
        <group>
          <Eye x={-EYE_X} scaleY={0.8} />
          <Eye x={EYE_X} scaleY={0.8} />
          <Brow x={-EYE_X} tilt={-0.38} lift={-0.01} color={browColor} />
          <Brow x={EYE_X} tilt={0.38} lift={-0.01} color={browColor} />
          <mesh material={flat("#5A1E2A")} position={[0, MOUTH_Y, mouthZ]}>
            <boxGeometry args={[0.075, 0.016, 0.01]} />
          </mesh>
        </group>
      );
    case 2: // Cheerful
      return (
        <group>
          <ArcEye x={-EYE_X} />
          <ArcEye x={EYE_X} />
          <Brow x={-EYE_X} tilt={0.12} lift={0.02} color={browColor} />
          <Brow x={EYE_X} tilt={-0.12} lift={0.02} color={browColor} />
          <mesh material={flat("#5A1E2A")} position={[0, MOUTH_Y + 0.02, mouthZ]} rotation={[0, 0, Math.PI]}>
            <circleGeometry args={[0.06, 16, 0, Math.PI]} />
          </mesh>
          <Blush />
        </group>
      );
    case 3: // Sly
      return (
        <group>
          <Eye x={-EYE_X} scaleY={0.55} />
          <Eye x={EYE_X} scaleY={0.55} />
          <Brow x={-EYE_X} tilt={0.05} lift={-0.015} color={browColor} />
          <Brow x={EYE_X} tilt={-0.25} lift={0.03} color={browColor} />
          <Smile size={0.04} x={0.03} tilt={0.35} />
        </group>
      );
    case 4: // Sleepy
      return (
        <group>
          <LineEye x={-EYE_X} />
          <LineEye x={EYE_X} />
          <Brow x={-EYE_X} tilt={0.1} lift={-0.005} color={browColor} />
          <Brow x={EYE_X} tilt={-0.1} lift={-0.005} color={browColor} />
          <mesh material={flat("#5A1E2A")} position={[0, MOUTH_Y, mouthZ]}>
            <torusGeometry args={[0.022, 0.009, 6, 12]} />
          </mesh>
          <Blush />
        </group>
      );
    default: // Calm
      return (
        <group>
          <Eye x={-EYE_X} />
          <Eye x={EYE_X} />
          <Brow x={-EYE_X} tilt={0.06} color={browColor} />
          <Brow x={EYE_X} tilt={-0.06} color={browColor} />
          <Smile />
          <Blush />
        </group>
      );
  }
}
