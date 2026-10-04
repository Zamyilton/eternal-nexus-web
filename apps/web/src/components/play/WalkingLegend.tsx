"use client";

import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import type { AppearanceRecipe, ClassId } from "@eternal-nexus/shared";
import { LegendAvatar } from "../avatar/LegendAvatar";

// Lets the player walk the placeholder plaza: tap/click the ground to walk
// there, or use WASD / arrow keys (relative to the camera). Movement is local
// only for now; the server-authoritative hub arrives in Phase 2.

const SPEED = 2.2; // metres per second
const PLAZA_RADIUS = 9.5;
const FOUNTAIN = new THREE.Vector2(0, -4.6);
const FOUNTAIN_RADIUS = 1.75;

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
const flat = new THREE.Vector2();

function keepInPlaza(p: THREE.Vector3) {
  flat.set(p.x, p.z);
  if (flat.length() > PLAZA_RADIUS) flat.setLength(PLAZA_RADIUS);
  const away = flat.clone().sub(FOUNTAIN);
  if (away.length() < FOUNTAIN_RADIUS) flat.copy(FOUNTAIN).add(away.setLength(FOUNTAIN_RADIUS));
  p.set(flat.x, 0, flat.y);
}

export function WalkingLegend({
  recipe,
  classId,
  bodyRef,
}: {
  recipe: AppearanceRecipe;
  classId: ClassId;
  /** Receives the moving group, e.g. for the camera to follow. */
  bodyRef: RefObject<THREE.Group | null>;
}) {
  const camera = useThree((s) => s.camera);
  const destination = useRef<THREE.Vector3 | null>(null);
  const marker = useRef<THREE.Mesh>(null);
  const pressed = useRef(new Set<string>());
  const movingRef = useRef(false);
  const [moving, setMoving] = useState(false);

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

    const isMoving = step.lengthSq() > 0;
    if (isMoving) {
      body.position.add(step);
      keepInPlaza(body.position);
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
  });

  const onGround = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6) return; // a drag that rotated the camera, not a tap
    const p = e.point.clone();
    keepInPlaza(p);
    destination.current = p;
  };

  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} onClick={onGround}>
        <circleGeometry args={[PLAZA_RADIUS + 3, 48]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      <mesh ref={marker} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.22, 0.3, 32]} />
        <meshBasicMaterial color="#E8C46A" transparent opacity={0.85} depthWrite={false} />
      </mesh>
      <group ref={bodyRef}>
        <LegendAvatar recipe={recipe} classId={classId} animation={moving ? "walk" : "idle"} />
      </group>
    </>
  );
}
