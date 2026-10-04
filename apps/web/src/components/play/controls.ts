"use client";

// Input shared by everything that drives the Legend in Aetheria: keyboard,
// the on-screen joystick and buttons, the camera and the chat box. Plain
// mutable fields, read every frame, so input never causes React re-renders.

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
  /** Mobile Sprint button (a toggle). Desktop sprint is Shift held. */
  sprintToggle: boolean;
  /** Set by Space or the Jump button; the Legend jumps on the next frame it can. */
  jumpQueuedAt: number;
  /** True while the chat box has focus: movement keys type instead. */
  typing: boolean;
  camera: CameraState;
}

export const CAMERA_LIMITS = {
  minDistance: 3,
  maxDistance: 18,
  minPitch: 0.08,
  maxPitch: 1.3,
} as const;

export function createControls(): Controls {
  return {
    stick: { x: 0, y: 0 },
    sprintToggle: false,
    jumpQueuedAt: -Infinity,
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
