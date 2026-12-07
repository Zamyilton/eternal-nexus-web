"use client";

import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import {
  CROUCH_SPEED,
  DODGE,
  EMOTES,
  GRAVITY,
  JUMP_FALL_GRAVITY,
  JUMP_VELOCITY,
  SPRINT_SPEED,
  WALK_SPEED,
  dodgeKindOf,
  type DodgeKind,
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
import { getUpSeconds, type AnimationName, type OneShotName, type PostureName } from "../avatar/legendParts";
import { DODGE_MOVE, EMOTE_MOVE } from "../avatar/emoteMoves";
import { getControlPrefs } from "@/lib/controlPrefs";
import { playFootstep } from "@/lib/audio";
import { addTypingCheck, held, installInput, onPress, releaseAll } from "@/lib/input";
import { SpeechBubble } from "../three/SpeechBubble";
import { aimLocked, type Controls } from "./controls";
import { tryMove, type Walkable } from "./slide";
import { Follow, TAG_Y } from "./HubPeople";

export type { Walkable };

// The player's Legend in the capital (and in Terra), Roblox-style:
//  - the move keys (WASD unless rebound, lib/input.ts) move relative to where
//    the camera faces; the Legend turns to face the way they walk;
//  - the on-screen joystick does the same on phones;
//  - sprint (held or toggled, the player's choice), jump, crouch (sneaking
//    slowly) and the dodge roll (a quick burst with a short cooldown);
//  - clicking or tapping the ground still walks there;
//  - emotes: a quick one plays over standing still; a held one (sitting,
//    lying down, push-ups) lasts until the Legend moves, and then they get
//    up first. Sitting on a bench works the same way.
// Buildings and woods block the way (even mid-jump) and the Legend slides
// along them. The position goes to the server through onMove, which checks
// it and can put the Legend back through `teleportRef`.

/** A dodge pressed this long before it's possible (landing, getting up) still happens. */
const DODGE_BUFFER_MS = 150;
/** A jump pressed this long before landing still happens on landing. */
const JUMP_BUFFER_MS = 150;

const step = new THREE.Vector3();
const want = new THREE.Vector3();
const ray = new THREE.Vector3();

// Feel (placeholders, tuned by hand): how quickly the Legend gets up to speed
// and comes to a stop (per second, exponential), and how fast they turn.
const ACCEL = 16;
const DECEL = 22;
const TURN = 14;
const TURN_ATTACK = 26;

export type Teleport = (spot: { x: number; z: number; rotY?: number }) => void;

/** How long a shove takes, seconds. */
const PUSH_SECONDS = 0.25;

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
  weaponDrawn = false,
  dead = false,
  flashAt,
  stance,
  handRef,
  onJump,
  onDodge,
  onStand,
  onFurnitureStand,
  gear,
  statsPanel = 0,
  levelUpAt = 0,
  rankUpAt = 0,
  auraLevel = 1,
  auraStrength,
  auraAffinity,
  auraOutput = 1,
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
  /** performance.now() when their trainer presented a new rank. */
  rankUpAt?: number;
  auraLevel?: number;
  auraStrength?: number;
  auraAffinity?: string;
  auraOutput?: number;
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
  /** Server-owned weapon draw state; read live every frame. */
  weaponDrawn?: boolean | (() => boolean);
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
  /** The Legend jumped. */
  onJump?: (moving: boolean) => void;
  /** The Legend rolled (world direction, and which way relative to their facing): tell the server. */
  onDodge?: (dir: number, kind: DodgeKind) => void;
  /** Got up from a seat: tell the server (it moves them to the spot in front of it). */
  onStand?: () => void;
  /** Got up from a house bed, chair, couch or rug. */
  onFurnitureStand?: () => void;
}) {
  const destination = useRef<THREE.Vector3 | null>(null);
  const camera = useThree((s) => s.camera);
  /** Ground velocity (metres per second): eased toward what the keys or stick ask for. */
  const vel = useRef(new THREE.Vector3());
  const slideSide = useRef(0);
  const marker = useRef<THREE.Mesh>(null);
  const lift = useRef(0);
  const vy = useRef(0);
  const speedMultRef = useRef(speedMult);
  speedMultRef.current = speedMult;
  const animRef = useRef<AnimationName>("idle");
  const lastFootstepAt = useRef(0);
  const [animation, setAnimation] = useState<AnimationName>("idle");
  // Moves played once: the parent's (combat) and this controller's own (emotes, rolls), one counter between them.
  const [shot, setShot] = useState<{ name: OneShotName; key: number } | null>(null);
  const playShot = (name: OneShotName) => setShot((o) => ({ name, key: (o?.key ?? 0) + 1 }));
  useEffect(() => {
    if (oneShot) playShot(oneShot.name);
  }, [oneShot?.key]);
  /** A roll under way. */
  const roll = useRef<{ dir: number; start: number } | null>(null);
  /** Holding an emote's pose (sitting, lying down…), or a seat. */
  const posture = useRef<PostureName | null>(null);
  const lastEmoteSeq = useRef(0);
  /** Getting up (no walking until then), and from where to where (a seat's spot to the one in front of it). */
  const rising = useRef<{ until: number; start: number; from?: { x: number; z: number }; to?: { x: number; z: number } } | null>(null);
  const crouched = useRef(false);

  useEffect(() => {
    if (!teleportRef) return;
    teleportRef.current = ({ x, z, rotY }) => {
      const body = bodyRef.current;
      if (!body) return;
      body.position.set(x, 0, z);
      if (rotY !== undefined) body.rotation.y = rotY;
      lift.current = 0;
      vy.current = 0;
      vel.current.set(0, 0, 0);
      destination.current = null;
      roll.current = null;
      rising.current = null;
    };
    return () => {
      teleportRef.current = null;
    };
  }, [teleportRef, bodyRef]);

  // Pressed actions; held ones (moving, sprinting, crouching) are read every frame.
  useEffect(() => {
    installInput();
    const offTyping = addTypingCheck(() => controls.typing);
    const off = onPress((action) => {
      const prefs = getControlPrefs();
      if (action === "jump") controls.jumpQueuedAt = performance.now();
      else if (action === "dodge") controls.dodgeQueuedAt = performance.now();
      else if (action === "sprint" && prefs.sprintMode === "toggle") controls.sprintToggle = !controls.sprintToggle;
      else if (action === "crouch" && prefs.crouchMode === "toggle") controls.crouchToggle = !controls.crouchToggle;
    });
    return () => {
      off();
      offTyping();
    };
  }, [controls]);

  useFrame((_, rawDelta) => {
    const body = bodyRef.current;
    if (!body) return;
    const dt = Math.min(rawDelta, 0.1);
    const now = performance.now();
    // Typing in chat (or fallen): the keys aren't for moving.
    const keysOff = controls.typing || dead;
    if (keysOff) releaseAll();
    const prefs = getControlPrefs();

    // Direction from keys (full speed) or the joystick (how far it's pushed).
    let ix = keysOff ? 0 : (held("right") ? 1 : 0) - (held("left") ? 1 : 0);
    let iy = keysOff ? 0 : (held("forward") ? 1 : 0) - (held("back") ? 1 : 0);
    let amount = ix || iy ? 1 : 0;
    if (!amount && !dead) {
      ix = controls.stick.x;
      iy = controls.stick.y;
      amount = Math.min(1, Math.hypot(ix, iy));
    }
    if (dead) {
      destination.current = null;
      posture.current = null;
      roll.current = null;
    }
    const sprinting = !keysOff && ((prefs.sprintMode === "hold" && held("sprint")) || controls.sprintToggle);
    const crouchWanted = !keysOff && (prefs.crouchMode === "hold" ? held("crouch") : controls.crouchToggle);
    const crouching = crouchWanted && !sprinting && lift.current <= 0;
    crouched.current = crouching;
    const speed = (crouching ? CROUCH_SPEED : sprinting ? SPRINT_SPEED : WALK_SPEED) * speedMultRef.current;

    // Emotes: a new one from the wheel (or a key) plays now; a held one becomes the pose.
    const em = controls.emote;
    if (em && em.seq !== lastEmoteSeq.current) {
      lastEmoteSeq.current = em.seq;
      const def = EMOTES[em.id];
      destination.current = null;
      controls.crouchToggle = false;
      if (def.kind === "hold" && def.posture) {
        posture.current = def.posture;
      } else {
        const move = EMOTE_MOVE[em.id];
        if (move) playShot(move);
        controls.emote = null;
      }
    }
    // Sitting down on a seat: there at once, facing out from the bench.
    if (controls.seat && posture.current !== "sitChair") {
      body.position.set(controls.seat.x, 0, controls.seat.z);
      body.rotation.y = controls.seat.rotY;
      posture.current = "sitChair";
      destination.current = null;
    }

    // House furniture follows the server's pose, unlike client-side emotes.
    const furniture = controls.furniturePose;
    if (furniture && !rising.current) {
      body.position.set(furniture.x, 0, furniture.z);
      body.rotation.y = furniture.rotY;
      lift.current = furniture.y;
      vy.current = 0;
      destination.current = null;
      posture.current = furniture.kind === "sit" ? "sitChair" : furniture.kind === "floor" ? "sitFloor" : "lie";
    }

    // Wanting to move while holding a pose: get up first.
    const wantsMove =
      amount > 0.05 ||
      destination.current !== null ||
      controls.standQueued ||
      now - controls.jumpQueuedAt < JUMP_BUFFER_MS ||
      now - controls.dodgeQueuedAt < DODGE_BUFFER_MS;
    controls.standQueued = false;
    if (furniture && wantsMove && !rising.current) {
      controls.furniturePose = null;
      onFurnitureStand?.();
    }
    if (posture.current && wantsMove && !rising.current) {
      const from = posture.current;
      const seat = controls.seat;
      posture.current = null;
      controls.emote = null;
      controls.seat = null;
      const secs = getUpSeconds(from);
      rising.current = {
        start: now,
        until: now + secs * 1000,
        ...(seat ? { from: { x: seat.x, z: seat.z }, to: { x: seat.standX, z: seat.standZ } } : {}),
      };
      if (seat) onStand?.();
    }
    const risingNow = rising.current;
    if (risingNow) {
      // A seat's spot is right against the bench: step forward to the spot in front while getting up.
      if (risingNow.from && risingNow.to) {
        const k = Math.min(1, (now - risingNow.start) / Math.max(1, risingNow.until - risingNow.start));
        body.position.set(
          risingNow.from.x + (risingNow.to.x - risingNow.from.x) * k,
          0,
          risingNow.from.z + (risingNow.to.z - risingNow.from.z) * k,
        );
      }
      if (now >= risingNow.until) rising.current = null;
    }
    const still = Boolean(posture.current || rising.current);

    // The velocity the keys, stick or a tapped spot ask for…
    want.set(0, 0, 0);
    let arriving = Infinity;
    if (still) {
      // Holding a pose or getting up: no walking yet (a jump or roll pressed now still happens once up).
      if (posture.current) {
        controls.jumpQueuedAt = -Infinity;
        controls.dodgeQueuedAt = -Infinity;
      }
    } else if (amount > 0.05) {
      destination.current = null;
      // Relative to the camera: forward is away from it, along the ground.
      const { yaw } = controls.camera;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      want.set(fx * iy + -fz * ix, 0, fz * iy + fx * ix);
      want.setLength(speed * Math.min(1, amount));
    } else if (destination.current) {
      want.subVectors(destination.current, body.position).setY(0);
      arriving = want.length();
      if (arriving < 0.05) {
        destination.current = null;
        want.set(0, 0, 0);
      } else want.setLength(speed);
    }
    // …reached smoothly: a quick push off and a short skid to a stop (in the air, much less grip).
    const v = vel.current;
    const grip = (want.lengthSq() > v.lengthSq() ? ACCEL : DECEL) * (lift.current > 0 ? 0.35 : 1);
    if (still || dead) v.set(0, 0, 0);
    else v.lerp(want, Math.min(1, grip * dt));
    if (want.lengthSq() === 0 && v.lengthSq() < 0.04) v.set(0, 0, 0);
    step.copy(v).multiplyScalar(dt);
    // A tapped spot: never overshoot it.
    if (step.length() > arriving) step.setLength(arriving);

    // The dodge roll: the way they're heading (or facing), a quick burst, a short cooldown.
    const grounded0 = lift.current <= 0 && vy.current <= 0;
    if (!still && !dead && !roll.current && grounded0 && now - controls.dodgeQueuedAt < DODGE_BUFFER_MS && now >= controls.dodgeReadyAt) {
      controls.dodgeQueuedAt = -Infinity;
      const dir = step.lengthSq() > 0 ? Math.atan2(step.x, step.z) : body.rotation.y;
      const kind = dodgeKindOf(body.rotation.y, dir);
      roll.current = { dir, start: now };
      vel.current.set(0, 0, 0);
      controls.dodgeReadyAt = now + DODGE.cooldown * 1000;
      controls.crouchToggle = false;
      destination.current = null;
      playShot(DODGE_MOVE[kind]);
      onDodge?.(dir, kind);
    }
    const r = roll.current;
    if (r) {
      const t = (now - r.start) / 1000;
      if (t >= DODGE.seconds) roll.current = null;
      else {
        // Fast at first, easing off at the end (the same distance overall).
        const k = 2 * (1 - t / DODGE.seconds);
        step.set(Math.sin(r.dir), 0, Math.cos(r.dir)).multiplyScalar((DODGE.distance / DODGE.seconds) * k * dt);
      }
    }

    // Shoved by a blow (duels, sparring, PvP): a quick slide the server allowed for.
    const shove = controls.push;
    if (shove) {
      const t = (now - shove.at) / 1000;
      if (t >= PUSH_SECONDS || dead) controls.push = null;
      else {
        const k = (2 * (1 - t / PUSH_SECONDS) * dt) / PUSH_SECONDS;
        step.x += shove.dx * k;
        step.z += shove.dz * k;
      }
    }

    let isMoving = step.lengthSq() > 1e-10;
    if (isMoving && !tryMove(body.position, step, walkable, slideSide)) {
      // Walked into a wall: give up on the tapped destination, and lose the speed.
      destination.current = null;
      vel.current.set(0, 0, 0);
      isMoving = false;
    }
    // Facing: an attack's aim for a moment after striking (even while walking another way), else the way they're going.
    const lock = controls.faceLock;
    if (lock && now >= lock.until) controls.faceLock = null;
    const faceYaw = dead || still ? null : controls.faceLock ? controls.faceLock.yaw : isMoving && !roll.current ? Math.atan2(step.x, step.z) : null;
    if (faceYaw !== null) {
      // Turn smoothly (the model faces +Z); toward a strike, much faster.
      let diff = faceYaw - body.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      body.rotation.y += diff * Math.min(1, dt * (controls.faceLock ? TURN_ATTACK : TURN));
    }

    // Jumping: a simple arc with gravity. Landing is always on the ground (the town is flat).
    const grounded = lift.current <= 0 && vy.current <= 0;
    if (grounded && !dead && !still && !roll.current && now - controls.jumpQueuedAt < JUMP_BUFFER_MS) {
      vy.current = JUMP_VELOCITY;
      controls.jumpQueuedAt = -Infinity;
      onJump?.(isMoving);
    }
    if (!grounded || vy.current > 0) {
      // A heavier fall than rise: a snappier jump that lands sooner (never later) than the server allows.
      vy.current -= GRAVITY * (vy.current < 0 ? JUMP_FALL_GRAVITY : 1) * dt;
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
    // Local Legend only: footfall cadence uses actual, server-bounded movement.
    if (gait > 0 && !air && !dead && !controls.seat && !controls.furniturePose) {
      const now = performance.now();
      if (now - lastFootstepAt.current >= (gait === 2 ? 265 : crouching ? 670 : 435)) {
        lastFootstepAt.current = now;
        const path = window.location.pathname;
        playFootstep(path.includes("/wilds") ? "grass" : path.includes("/terra") || path.includes("/trial") ? "stone" : "stone");
      }
    }

    if (marker.current) {
      marker.current.visible = destination.current !== null;
      if (destination.current) marker.current.position.set(destination.current.x, 0.03, destination.current.z);
    }
    const anim: AnimationName = dead
      ? "dead"
      : posture.current
        ? posture.current
        : air
          ? "air"
          : roll.current || rising.current
            ? "idle"
            : crouching
              ? gait
                ? "sneak"
                : "crouch"
              : gait === 2
                ? "run"
                : gait === 1
                  ? "walk"
                  : "idle";
    if (anim !== animRef.current) {
      animRef.current = anim;
      setAnimation(anim);
    }
    // On a seat, or getting up from one, the server already knows where they are (the seat, then the spot in front of it).
    const onSeat = posture.current === "sitChair" || Boolean(rising.current) || Boolean(controls.furniturePose);
    if (!dead && !onSeat) onMove?.({ x: body.position.x, z: body.position.z, y: lift.current, rotY: body.rotation.y, gait, air, crouch: crouching });
  });

  /** Where the middle of the view meets the ground; looking level or up, a spot 6 m ahead along the view. */
  const crosshairPoint = () => {
    const body = bodyRef.current;
    if (!body) return null;
    camera.getWorldDirection(ray);
    if (ray.y < -0.05) {
      const t = -camera.position.y / ray.y;
      const p = camera.position.clone().addScaledVector(ray, t).setY(0);
      // Past the Legend, never behind them (the camera sits behind, looking over them).
      if ((p.x - body.position.x) * ray.x + (p.z - body.position.z) * ray.z > 0.3) return p;
    }
    const flat = Math.hypot(ray.x, ray.z) || 1;
    return new THREE.Vector3(body.position.x + (ray.x / flat) * 6, 0, body.position.z + (ray.z / flat) * 6);
  };

  const onGround = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6) return; // a drag that turned the camera, not a tap
    if (e.nativeEvent.button !== 0) return; // only a left click (or a tap) walks
    // Mouse captured for crosshair look: the pointer the click reports is frozen where it was
    // captured, so a strike aims where the crosshair (the middle of the view) meets the ground,
    // and a click doesn't walk anywhere (the move keys do that).
    if (aimLocked()) {
      const point = onGroundClick ? crosshairPoint() : null;
      if (point) onGroundClick?.(point);
      return;
    }
    const point = e.point.clone().setY(0);
    if (onGroundClick) onGroundClick(point);
    else destination.current = point;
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
          weaponDrawn={weaponDrawn}
          animation={animation}
          liftRef={lift}
          oneShot={shot}
          flashAt={flashAt}
          stance={stance}
          handRef={handRef}
          gear={gear}
          statsPanel={statsPanel}
          levelUpAt={levelUpAt}
          rankUpAt={rankUpAt}
          auraLevel={auraLevel}
          auraStrength={auraStrength}
          auraAffinity={auraAffinity}
          auraOutput={auraOutput}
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
