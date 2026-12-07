"use client";

// Input shared by everything that drives the Legend in Aetheria: keyboard,
// the on-screen joystick and buttons, the camera and the chat box. Plain
// mutable fields, read every frame, so input never causes React re-renders.
// (Which keys do what is the player's bindings: lib/input.ts.)

import type { EmoteId, PoseKind, Seat } from "@eternal-nexus/shared";

export interface CameraState {
  /** Angle around the Legend (0 = camera south of them, looking north). */
  yaw: number;
  /** Angle above the horizon. */
  pitch: number;
  /** Wanted distance from the Legend; buildings can pull the camera closer. */
  distance: number;
}

export interface Controls {
  /** Joystick direction, x right / y forward, length 0–1 (0 when untouched). */
  stick: { x: number; y: number };
  /** Sprinting as a toggle (the phone's Sprint button, or a sprint key set to toggle). */
  sprintToggle: boolean;
  /** Crouching as a toggle (the crouch key, unless set to hold; the phone's Crouch button). */
  crouchToggle: boolean;
  /** Set by the jump key or the Jump button; the Legend jumps on the next frame it can. */
  jumpQueuedAt: number;
  /** Set by the dodge key or the Roll button; the Legend rolls on the next frame it can. */
  dodgeQueuedAt: number;
  /** When the next roll is allowed (performance.now; the server keeps the same cooldown). */
  dodgeReadyAt: number;
  /** A shove from another Legend's blow (the server's "push"): slid over a quarter second. */
  push: { dx: number; dz: number; at: number } | null;
  /** The emote this Legend just started (`seq` counts up, so the same one twice plays twice). */
  emote: { id: EmoteId; seq: number } | null;
  /** The seat they're sitting on. */
  seat: Seat | null;
  /** Server-authorized place and animation on furniture in a player house. */
  furniturePose: { kind: PoseKind; x: number; z: number; y: number; rotY: number } | null;
  /** Asked to get up (from a seat or a held emote) without moving: the talk key on a bench, an emote refused. */
  standQueued: boolean;
  /** True while the chat box has focus: movement keys type instead. */
  typing: boolean;
  camera: CameraState;
  /** An attack or spell just went this way (world yaw): the Legend keeps facing it until `until` (performance.now), even while moving. */
  faceLock: { yaw: number; until: number } | null;
}

export const CAMERA_LIMITS = {
  minDistance: 3,
  maxDistance: 18,
  /** Below zero the camera drops to the ground behind the Legend and looks up: the sky, the dragon, the towers. */
  minPitch: -0.7,
  maxPitch: 1.3,
} as const;

export function createControls(): Controls {
  return {
    stick: { x: 0, y: 0 },
    sprintToggle: false,
    crouchToggle: false,
    jumpQueuedAt: -Infinity,
    dodgeQueuedAt: -Infinity,
    dodgeReadyAt: 0,
    push: null,
    emote: null,
    seat: null,
    furniturePose: null,
    standQueued: false,
    typing: false,
    faceLock: null,
    // First view: from the east-south-east, down the open avenues, so no building blocks it.
    camera: { yaw: 1.13, pitch: 0.42, distance: 11 },
  };
}

/** How long the Legend keeps facing an attack's aim after striking (seconds), even while walking another way. */
export const FACE_LOCK_SECONDS = 0.45;

/** Face this way (an attack's aim) for a moment, whatever direction the Legend is walking. */
export function lockFacing(controls: Controls, yaw: number, seconds = FACE_LOCK_SECONDS) {
  controls.faceLock = { yaw, until: performance.now() + seconds * 1000 };
}

/** True while the mouse is captured for crosshair look (FollowCamera): clicks aim at the crosshair, not the frozen pointer. */
export function aimLocked(): boolean {
  return typeof document !== "undefined" && Boolean(document.pointerLockElement);
}

/** The way the camera looks, along the ground, as a world yaw (0 = +z, the sim's convention). */
export function cameraAim(controls: Controls): number {
  const a = controls.camera.yaw + Math.PI;
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * True on phones and tablets, where a finger is the main pointer. Laptops with
 * touchscreens report a mouse here; the touch controls also switch on the
 * first time someone touches the screen.
 */
export function isTouchPrimary(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.matchMedia?.("(hover: none) and (pointer: coarse)").matches);
}
