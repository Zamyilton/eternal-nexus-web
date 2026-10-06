"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, type RefObject } from "react";
import * as THREE from "three";
import { momentEnvelope } from "../fx/look";
import { getSettings, noteWheel, wheelMode } from "@/lib/settings";
import { CAMERA_LIMITS, type Controls } from "./controls";

// A Roblox-style third-person camera that follows the Legend:
//  - mouse: hold the right button and drag to orbit, scroll the wheel to zoom;
//  - trackpad: two-finger swipe orbits and tilts, pinch zooms;
//  - keyboard: Left/Right turn, Up/Down tilt, + and − (or Page Up/Page Down) zoom
//    (WASD moves the Legend, so the arrows are free for the camera);
//  - touch: drag with one finger on the scene to orbit, pinch to zoom
//    (the joystick lives in its own overlay, so its touches never reach here).
// Sensitivity and "invert vertical" come from the player's settings (lib/settings.ts).
// The camera never passes through buildings, trees or hills: it slides in
// front of whatever blocks its line of sight to the Legend.

/** Look at the Legend's chest/head, not their feet. */
const LOOK_HEIGHT = 1.25;
const ROTATE_SPEED = 0.006; // radians per pixel dragged
const SWIPE_SPEED = 0.004; // radians per pixel of trackpad scroll
const KEY_TURN = 1.9; // radians per second with an arrow key held
const KEY_ZOOM = 1.4; // zoom rate per second with + or − held

const CAMERA_KEYS: Record<string, "left" | "right" | "up" | "down" | "in" | "out"> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  Equal: "in", // + (shares the = key)
  NumpadAdd: "in",
  PageUp: "in",
  Minus: "out",
  NumpadSubtract: "out",
  PageDown: "out",
};

function isTypingTarget(e: Event) {
  const t = e.target as HTMLElement | null;
  return t?.tagName === "INPUT" || t?.tagName === "TEXTAREA" || t?.tagName === "SELECT" || Boolean(t?.isContentEditable);
}
const offset = new THREE.Vector3();
const target = new THREE.Vector3();
const dir = new THREE.Vector3();

/** How far the camera can sit from `from` along `dir` before something solid is in the way (`max` if clear). */
export type Clearance = (from: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, max: number) => number;

export function FollowCamera({
  body,
  clear,
  controls,
  shake,
  minPitch = CAMERA_LIMITS.minPitch,
}: {
  body: RefObject<THREE.Group | null>;
  clear?: Clearance;
  controls: Controls;
  /** Screen shake strength (decays by itself); combat bumps it. */
  shake?: RefObject<number>;
  minPitch?: number;
}) {
  const camera = useThree((s) => s.camera);
  const dom = useThree((s) => s.gl.domElement);
  const aspect = useThree((s) => s.size.width / s.size.height);
  /** Distance actually used this frame (after collision), smoothed when backing out. */
  const shown = useRef(controls.camera.distance);
  const lookY = useRef(LOOK_HEIGHT);
  /** Camera keys held right now. */
  const held = useRef(new Set<(typeof CAMERA_KEYS)[string]>());

  // Portrait phones start a little further back so more of the town fits.
  useEffect(() => {
    if (aspect < 1) controls.camera.distance = Math.max(controls.camera.distance, 14);
  }, [aspect, controls]);

  useEffect(() => {
    const cam = controls.camera;
    const clamp = () => {
      cam.pitch = THREE.MathUtils.clamp(cam.pitch, minPitch, CAMERA_LIMITS.maxPitch);
      cam.distance = THREE.MathUtils.clamp(cam.distance, CAMERA_LIMITS.minDistance, CAMERA_LIMITS.maxDistance);
    };

    // Active pointers on the canvas: right-mouse drags and finger touches.
    const pointers = new Map<number, { x: number; y: number }>();
    let pinchStart = 0;
    let pinchDistance = 0;
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };

    const down = (e: PointerEvent) => {
      const isRight = e.pointerType === "mouse" && e.button === 2;
      if (!isRight && e.pointerType !== "touch") return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        pinchStart = spread();
        pinchDistance = cam.distance;
      }
      if (isRight) dom.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (pointers.size >= 2) {
        const now = spread();
        if (pinchStart > 0 && now > 0) cam.distance = pinchDistance * (pinchStart / now);
      } else {
        const { sensitivity, invertY } = getSettings();
        cam.yaw -= dx * ROTATE_SPEED * sensitivity;
        cam.pitch += dy * ROTATE_SPEED * sensitivity * (invertY ? -1 : 1);
      }
      clamp();
    };
    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      pinchStart = 0;
      if (pointers.size === 1) {
        // Lifting one finger of a pinch: carry on orbiting with the other.
        pinchDistance = cam.distance;
      }
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      noteWheel(e);
      // Lines (Firefox mouse wheels) → pixels.
      const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      if (e.ctrlKey) {
        // A trackpad pinch (browsers send it as a wheel with Ctrl), or Ctrl + wheel.
        cam.distance *= Math.exp(dy * 0.01);
      } else if (wheelMode() === "trackpad") {
        const { sensitivity, invertY } = getSettings();
        cam.yaw += dx * SWIPE_SPEED * sensitivity;
        cam.pitch -= dy * SWIPE_SPEED * sensitivity * (invertY ? -1 : 1);
      } else {
        cam.distance *= Math.exp(dy * 0.0012);
      }
      clamp();
    };
    // Safari's own pinch events (it doesn't send Ctrl + wheel for them).
    let gestureFrom = 0;
    const gestureStart = (e: Event) => {
      e.preventDefault();
      gestureFrom = cam.distance;
    };
    const gestureChange = (e: Event) => {
      e.preventDefault();
      const scale = (e as Event & { scale?: number }).scale ?? 1;
      if (gestureFrom > 0 && scale > 0) cam.distance = gestureFrom / scale;
      clamp();
    };
    const noMenu = (e: Event) => e.preventDefault();

    // Camera keys: held keys turn, tilt and zoom smoothly (applied every frame below).
    const keyDown = (e: KeyboardEvent) => {
      const k = CAMERA_KEYS[e.code];
      if (!k || controls.typing || isTypingTarget(e) || e.metaKey || e.altKey || (e.ctrlKey && (k === "in" || k === "out"))) return;
      e.preventDefault(); // no page scroll or browser zoom
      held.current.add(k);
    };
    const keyUp = (e: KeyboardEvent) => {
      const k = CAMERA_KEYS[e.code];
      if (k) held.current.delete(k);
    };
    const keysOff = () => held.current.clear();

    dom.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    dom.addEventListener("wheel", wheel, { passive: false });
    dom.addEventListener("gesturestart", gestureStart);
    dom.addEventListener("gesturechange", gestureChange);
    dom.addEventListener("contextmenu", noMenu);
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", keysOff);
    return () => {
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", keysOff);
      dom.removeEventListener("gesturestart", gestureStart);
      dom.removeEventListener("gesturechange", gestureChange);
      dom.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      dom.removeEventListener("wheel", wheel);
      dom.removeEventListener("contextmenu", noMenu);
    };
  }, [dom, controls, minPitch]);

  useFrame((_, rawDelta) => {
    const b = body.current;
    if (!b) return;
    const dt = Math.min(rawDelta, 0.1);
    const keys = held.current;
    if (keys.size) {
      const cam = controls.camera;
      if (controls.typing) keys.clear();
      const { sensitivity, invertY } = getSettings();
      const turn = KEY_TURN * sensitivity * dt;
      if (keys.has("left")) cam.yaw += turn;
      if (keys.has("right")) cam.yaw -= turn;
      // Up looks up (the camera drops toward the horizon), like dragging up.
      const tilt = turn * (invertY ? -1 : 1);
      if (keys.has("up")) cam.pitch -= tilt;
      if (keys.has("down")) cam.pitch += tilt;
      if (keys.has("in")) cam.distance *= Math.exp(-KEY_ZOOM * dt);
      if (keys.has("out")) cam.distance *= Math.exp(KEY_ZOOM * dt);
      cam.pitch = THREE.MathUtils.clamp(cam.pitch, minPitch, CAMERA_LIMITS.maxPitch);
      cam.distance = THREE.MathUtils.clamp(cam.distance, CAMERA_LIMITS.minDistance, CAMERA_LIMITS.maxDistance);
    }
    const { yaw, pitch, distance } = controls.camera;
    // Follow only half of a jump, so the view doesn't bob.
    const lift = (b.userData.lift as number | undefined) ?? 0;
    lookY.current += (LOOK_HEIGHT + lift * 0.5 - lookY.current) * Math.min(1, dt * 10);
    target.set(b.position.x, lookY.current, b.position.z);
    dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));

    // Stop in front of anything solid between the Legend and the camera.
    const room = clear ? clear(target, dir, distance + 0.4) - 0.4 : distance;
    const wanted = Math.max(0.8, Math.min(distance, room));
    // Snap in at once (never show the inside of a wall); ease back out.
    shown.current = wanted < shown.current ? wanted : shown.current + (wanted - shown.current) * Math.min(1, dt * 4);

    // An epic moment (a level-up, a boss): the camera pushes in for a beat.
    offset.copy(dir).multiplyScalar(shown.current * (1 - 0.24 * momentEnvelope()));
    camera.position.copy(target).add(offset);
    camera.lookAt(target);
    if (shake?.current) {
      const k = shake.current;
      camera.position.x += (Math.random() - 0.5) * k * 0.04;
      camera.position.y += (Math.random() - 0.5) * k * 0.03;
      shake.current = k < 0.2 ? 0 : k * Math.exp(-dt * 9);
    }
  });

  return null;
}
