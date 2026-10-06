"use client";

import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import {
  GRAVITY,
  JUMP_VELOCITY,
  SPRINT_SPEED,
  WALK_SPEED,
  type AppearanceRecipe,
  type ChatLine,
  type ClassId,
  type GearLookRecipe,
  type PanelState,
  type Gait,
  type MoveMessage,
} from "@eternal-nexus/shared";
import { LegendAvatar } from "../avatar/LegendAvatar";
import type { StanceName } from "../avatar/moves";
import type { AnimationName, OneShotName } from "../avatar/legendParts";
import { SpeechBubble } from "../three/SpeechBubble";
import type { Controls } from "./controls";
import { Follow, TAG_Y } from "./HubPeople";

// The player's Legend in the capital, Roblox-style:
//  - WASD moves relative to where the camera faces (the arrow keys belong to
//    the camera, FollowCamera.tsx); the Legend turns to face the way they walk;
//  - the on-screen joystick does the same on phones;
//  - Left Shift held (or the Sprint toggle) sprints; Space (or Jump) jumps;
//  - clicking or tapping the ground still walks there.
// Buildings and woods block the way (even mid-jump) and the Legend slides
// along them. The position goes to the server through onMove, which checks
// it and can put the Legend back through `teleportRef`.

const KEYS: Record<string, [number, number]> = {
  KeyW: [0, 1],
  KeyS: [0, -1],
  KeyA: [-1, 0],
  KeyD: [1, 0],
};
/** A jump pressed this long before landing still happens on landing. */
const JUMP_BUFFER_MS = 150;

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

function isTypingTarget(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return t?.tagName === "INPUT" || t?.tagName === "TEXTAREA" || Boolean(t?.isContentEditable);
}

export function WalkingLegend({
  recipe,
  classId,
  bodyRef,
  walkable,
  spawn,
  groundRadius,
  controls,
  onMove,
  teleportRef,
  bubble,
  onGroundClick,
  oneShot,
  dead = false,
  flashAt,
  stance,
  handRef,
  onJump,
  gear,
  statsPanel = 0,
  levelUpAt = 0,
  speedMult = 1,
}: {
  recipe: AppearanceRecipe;
  classId: ClassId;
  /** Equipped gear's look. */
  gear?: GearLookRecipe;
  /** The stats panel is open: hold out a hand with the glowing panel (2: shared). */
  statsPanel?: PanelState;
  /** performance.now() of a level-up (the light and the cheer). */
  levelUpAt?: number;
  /** Agility's speed bonus in Terra (the server allows for it). */
  speedMult?: number;
  /** Receives the moving group (its userData.lift is the jump height), e.g. for the camera. */
  bodyRef: RefObject<THREE.Group | null>;
  walkable: Walkable;
  spawn: { x: number; z: number; rotY: number };
  /** Radius of the tappable ground, metres. */
  groundRadius: number;
  controls: Controls;
  /** Called every frame with where the Legend is. */
  onMove?: (m: MoveMessage) => void;
  /** Filled with a function that moves the Legend instantly (server snaps, travel). */
  teleportRef?: RefObject<Teleport | null>;
  /** This Legend's latest chat line, for their own speech bubble. */
  bubble?: () => ChatLine | undefined;
  /** Replaces click-to-walk (the dungeon uses a click to attack toward that point). */
  onGroundClick?: (point: THREE.Vector3) => void;
  /** Combat: a move to play once (attack, cast, hit). */
  oneShot?: { name: OneShotName; key: number } | null;
  /** Combat: fallen. No more moving; plays the fall. */
  dead?: boolean;
  /** Combat: performance.now() of the last hit taken (flash). */
  flashAt?: RefObject<number>;
  /** Combat: a stance to hold (guarding). */
  stance?: StanceName | null;
  /** Receives the weapon hand, for spell effects. */
  handRef?: RefObject<THREE.Object3D | null>;
  /** The Legend jumped (`moving`: while running, which the dungeon turns into a dodge roll). */
  onJump?: (moving: boolean) => void;
}) {
  const destination = useRef<THREE.Vector3 | null>(null);
  const marker = useRef<THREE.Mesh>(null);
  const pressed = useRef(new Set<string>());
  const shiftHeld = useRef(false);
  const lift = useRef(0);
  const vy = useRef(0);
  const speedMultRef = useRef(speedMult);
  speedMultRef.current = speedMult;
  const animRef = useRef<AnimationName>("idle");
  const [animation, setAnimation] = useState<AnimationName>("idle");

  useEffect(() => {
    if (!teleportRef) return;
    teleportRef.current = ({ x, z, rotY }) => {
      const body = bodyRef.current;
      if (!body) return;
      body.position.set(x, 0, z);
      if (rotY !== undefined) body.rotation.y = rotY;
      lift.current = 0;
      vy.current = 0;
      destination.current = null;
    };
    return () => {
      teleportRef.current = null;
    };
  }, [teleportRef, bodyRef]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (controls.typing || isTypingTarget(e)) return;
      if (e.code === "ShiftLeft" || e.code === "ShiftRight") shiftHeld.current = true;
      if (e.code === "Space") {
        e.preventDefault(); // no page scroll, no re-pressing a focused button
        if (!e.repeat) controls.jumpQueuedAt = performance.now();
        return;
      }
      if (!KEYS[e.code]) return;
      pressed.current.add(e.code);
      e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "ShiftLeft" || e.code === "ShiftRight") shiftHeld.current = false;
      pressed.current.delete(e.code);
    };
    const clear = () => {
      pressed.current.clear();
      shiftHeld.current = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
    };
  }, [controls]);

  useFrame((_, rawDelta) => {
    const body = bodyRef.current;
    if (!body) return;
    const dt = Math.min(rawDelta, 0.1);
    // Typing in chat (or fallen): the keys aren't for moving.
    if (controls.typing || dead) {
      pressed.current.clear();
      shiftHeld.current = false;
    }

    // Direction from keys (full speed) or the joystick (how far it's pushed).
    let ix = 0;
    let iy = 0;
    pressed.current.forEach((code) => {
      ix += KEYS[code]![0];
      iy += KEYS[code]![1];
    });
    let amount = ix || iy ? 1 : 0;
    if (!amount && !dead) {
      ix = controls.stick.x;
      iy = controls.stick.y;
      amount = Math.min(1, Math.hypot(ix, iy));
    }
    if (dead) destination.current = null;
    const sprinting = shiftHeld.current || controls.sprintToggle;
    const speed = (sprinting ? SPRINT_SPEED : WALK_SPEED) * speedMultRef.current;

    step.set(0, 0, 0);
    if (amount > 0.05) {
      destination.current = null;
      // Relative to the camera: forward is away from it, along the ground.
      const { yaw } = controls.camera;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      step.set(fx * iy + -fz * ix, 0, fz * iy + fx * ix);
      step.setLength(speed * amount * dt);
    } else if (destination.current) {
      step.subVectors(destination.current, body.position).setY(0);
      const dist = step.length();
      if (dist < 0.05) destination.current = null;
      else step.setLength(Math.min(dist, speed * dt));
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

    // Jumping: a simple arc with gravity. Landing is always on the ground (the town is flat).
    const grounded = lift.current <= 0 && vy.current <= 0;
    if (grounded && !dead && performance.now() - controls.jumpQueuedAt < JUMP_BUFFER_MS) {
      vy.current = JUMP_VELOCITY;
      controls.jumpQueuedAt = -Infinity;
      onJump?.(isMoving);
    }
    if (!grounded || vy.current > 0) {
      vy.current -= GRAVITY * dt;
      lift.current += vy.current * dt;
      if (lift.current <= 0) {
        lift.current = 0;
        vy.current = 0;
      }
    }
    body.userData.lift = lift.current;
    const air = lift.current > 0;
    const moved = step.length() / Math.max(dt, 1e-4);
    const gait: Gait = !isMoving ? 0 : moved > WALK_SPEED * speedMultRef.current * 1.15 ? 2 : 1;

    if (marker.current) {
      marker.current.visible = destination.current !== null;
      if (destination.current) marker.current.position.set(destination.current.x, 0.03, destination.current.z);
    }
    const anim: AnimationName = dead ? "dead" : air ? "air" : gait === 2 ? "run" : gait === 1 ? "walk" : "idle";
    if (anim !== animRef.current) {
      animRef.current = anim;
      setAnimation(anim);
    }
    if (!dead) onMove?.({ x: body.position.x, z: body.position.z, y: lift.current, rotY: body.rotation.y, gait, air });
  });

  const onGround = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6) return; // a drag that turned the camera, not a tap
    if (e.nativeEvent.button !== 0) return; // only a left click (or a tap) walks
    if (onGroundClick) onGroundClick(e.point.clone().setY(0));
    else destination.current = e.point.clone().setY(0);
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
        <LegendAvatar
          recipe={recipe}
          classId={classId}
          animation={animation}
          liftRef={lift}
          oneShot={oneShot}
          flashAt={flashAt}
          stance={stance}
          handRef={handRef}
          gear={gear}
          statsPanel={statsPanel}
          levelUpAt={levelUpAt}
        />
        {bubble && (
          <Follow lift={lift}>
            <SpeechBubble getLine={bubble} y={TAG_Y - 0.05} />
          </Follow>
        )}
      </group>
    </>
  );
}
