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
    // First view: from the east-south-east, down the open avenues, so no building blocks it.
    camera: { yaw: 1.13, pitch: 0.42, distance: 11 },
  };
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
