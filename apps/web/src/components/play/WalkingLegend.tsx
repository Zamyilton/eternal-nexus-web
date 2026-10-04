"use client";

import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { WALK_SPEED, type AppearanceRecipe, type ClassId, type MoveMessage } from "@eternal-nexus/shared";
import { LegendAvatar } from "../avatar/LegendAvatar";

// Lets the player walk the capital: tap/click the ground to walk there, or
// use WASD / arrow keys (relative to the camera). Buildings and woods block the
// way and the Legend slides along them. The position is reported every frame
// through onMove (the hub sends it to the server, which checks it and can
// move the Legend back through `teleportRef`).

const SPEED = WALK_SPEED; // metres per second

const KEYS: Record<string, [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const step = new THREE.Vector3();

// When the way ahead is blocked, try veering off at these angles (radians) so
// the Legend slides around buildings, trees and the well instead of stopping.
const VEER = [0.45, -0.45, 0.9, -0.9, 1.35, -1.35];

/** Moves `pos` by `step` if the way is clear, sliding around obstacles; returns false if fully blocked. */
function tryMove(pos: THREE.Vector3, step: THREE.Vector3, walkable: Walkable): boolean {
  // Never trap a Legend who somehow ended up inside an obstacle: let them walk out.
  if (walkable(pos.x + step.x, pos.z + step.z) || !walkable(pos.x, pos.z)) {
    pos.x += step.x;
    pos.z += step.z;
    return true;
  }
  for (const a of VEER) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    // Shorter the further we veer, so sliding feels like brushing past.
    const k = Math.cos(a) * 0.9;
    const dx = (step.x * c - step.z * s) * k;
    const dz = (step.x * s + step.z * c) * k;
    if (walkable(pos.x + dx, pos.z + dz)) {
      pos.x += dx;
      pos.z += dz;
      return true;
    }
  }
  return false;
}

export type Walkable = (x: number, z: number) => boolean;
export type Teleport = (spot: { x: number; z: number; rotY?: number }) => void;

export function WalkingLegend({
  recipe,
  classId,
  bodyRef,
  walkable,
  spawn,
  groundRadius,
  onMove,
  teleportRef,
}: {
  recipe: AppearanceRecipe;
  classId: ClassId;
  /** Receives the moving group, e.g. for the camera to follow. */
  bodyRef: RefObject<THREE.Group | null>;
  walkable: Walkable;
  spawn: { x: number; z: number; rotY: number };
  /** Radius of the tappable ground, metres. */
  groundRadius: number;
  /** Called every frame with where the Legend is. */
  onMove?: (m: MoveMessage) => void;
  /** Filled with a function that moves the Legend instantly (server snaps, travel). */
  teleportRef?: RefObject<Teleport | null>;
}) {
  const camera = useThree((s) => s.camera);
  const destination = useRef<THREE.Vector3 | null>(null);
  const marker = useRef<THREE.Mesh>(null);
  const pressed = useRef(new Set<string>());
  const movingRef = useRef(false);
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    if (!teleportRef) return;
    teleportRef.current = ({ x, z, rotY }) => {
      const body = bodyRef.current;
      if (!body) return;
      body.position.set(x, 0, z);
      if (rotY !== undefined) body.rotation.y = rotY;
      destination.current = null;
    };
    return () => {
      teleportRef.current = null;
    };
  }, [teleportRef, bodyRef]);

  useEffect(() => {
    const isTyping = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return t?.tagName === "INPUT" || t?.tagName === "TEXTAREA" || t?.isContentEditable;
    };
    const down = (e: KeyboardEvent) => {
      if (!KEYS[e.code] || isTyping(e)) return;
      pressed.current.add(e.code);
      e.preventDefault();
    };
    const up = (e: KeyboardEvent) => pressed.current.delete(e.code);
    const clear = () => pressed.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
    };
  }, []);

  useFrame((_, rawDelta) => {
    const body = bodyRef.current;
    if (!body) return;
    const dt = Math.min(rawDelta, 0.1);

    // Keyboard direction, relative to where the camera looks.
    let kx = 0;
    let kz = 0;
    pressed.current.forEach((code) => {
      kx += KEYS[code]![0];
      kz += KEYS[code]![1];
    });
    step.set(0, 0, 0);
    if (kx || kz) {
      destination.current = null;
      camera.getWorldDirection(forward).setY(0).normalize();
      right.crossVectors(forward, THREE.Object3D.DEFAULT_UP);
      step
        .addScaledVector(forward, kz)
        .addScaledVector(right, kx)
        .setLength(SPEED * dt);
    } else if (destination.current) {
      step.subVectors(destination.current, body.position).setY(0);
      const dist = step.length();
      if (dist < 0.05) destination.current = null;
      else step.setLength(Math.min(dist, SPEED * dt));
    }

    let isMoving = step.lengthSq() > 0;
    if (isMoving && !tryMove(body.position, step, walkable)) {
      // Walked into a wall: give up on the tapped destination.
      destination.current = null;
      isMoving = false;
    }
    if (isMoving) {
      // Turn smoothly toward the direction of travel (the model faces +Z).
      const yaw = Math.atan2(step.x, step.z);
      let diff = yaw - body.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      body.rotation.y += diff * Math.min(1, dt * 12);
    }
    if (marker.current) {
      marker.current.visible = destination.current !== null;
      if (destination.current) marker.current.position.set(destination.current.x, 0.03, destination.current.z);
    }
    if (isMoving !== movingRef.current) {
      movingRef.current = isMoving;
      setMoving(isMoving);
    }
    onMove?.({ x: body.position.x, z: body.position.z, rotY: body.rotation.y, moving: isMoving });
  });

  const onGround = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6) return; // a drag that rotated the camera, not a tap
    destination.current = e.point.clone().setY(0);
  };

  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} onClick={onGround}>
        <circleGeometry args={[groundRadius, 48]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      <mesh ref={marker} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.22, 0.3, 32]} />
        <meshBasicMaterial color="#E8C46A" transparent opacity={0.85} depthWrite={false} />
      </mesh>
      <group ref={bodyRef} position={[spawn.x, 0, spawn.z]} rotation={[0, spawn.rotY, 0]}>
        <LegendAvatar recipe={recipe} classId={classId} animation={moving ? "walk" : "idle"} />
      </group>
    </>
  );
}
