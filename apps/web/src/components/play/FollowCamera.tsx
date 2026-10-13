"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, type RefObject } from "react";
import * as THREE from "three";
import { momentEnvelope } from "../fx/look";
import { actionsFor, held, installInput } from "@/lib/input";
import { getSettings, noteWheel, wheelMode } from "@/lib/settings";
import { CAMERA_LIMITS, type Controls } from "./controls";

// A Roblox-style third-person camera that follows the Legend:
//  - mouse: click the 3D view for locked crosshair look; Ctrl toggles classic RMB drag;
//  - trackpad: two-finger swipe orbits and tilts, pinch zooms;
//  - keyboard: the camera keys (arrows turn and tilt, + and − or Page Up/Page Down
//    zoom, unless rebound in Settings: lib/input.ts);
//  - touch: drag with one finger on the scene to orbit, pinch to zoom
//    (the joystick lives in its own overlay, so its touches never reach here).
// Sensitivity and "invert vertical" come from the player's settings (lib/settings.ts).
// The camera never passes through buildings, trees or hills: it slides in
// front of whatever blocks its line of sight to the Legend. Tilted below the
// horizon it meets the ground and slides in along it, looking up past the
// Legend at the sky (as in Roblox).

/** Look at the Legend's chest/head, not their feet. */
const LOOK_HEIGHT = 1.25;
const ROTATE_SPEED = 0.006; // radians per pixel dragged
const SWIPE_SPEED = 0.004; // radians per pixel of trackpad scroll
const KEY_TURN = 1.9; // radians per second with an arrow key held
const KEY_ZOOM = 1.4; // zoom rate per second with + or − held
/** How high above the ground (the Legend's feet) the camera stays when looking up. */
const FLOOR_CLEAR = 0.35;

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
    let wantsLocked = true;
    const isLocked = () => document.pointerLockElement === dom;
    const updateCrosshair = () => {
      document.body.classList.toggle("nexus-aim-locked", isLocked());
      dom.style.cursor = isLocked() ? "none" : "";
    };
    const lockChanged = () => {
      updateCrosshair();
      if (!isLocked()) wantsLocked = false; // Escape releases control normally.
    };
    const toggleLookMode = (e: KeyboardEvent) => {
      if ((e.code !== "ControlLeft" && e.code !== "ControlRight") || e.repeat || e.metaKey || e.altKey) return;
      if (document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes((document.activeElement as HTMLElement).tagName)) return;
      wantsLocked = !wantsLocked;
      if (wantsLocked) void dom.requestPointerLock?.();
      else if (isLocked()) document.exitPointerLock?.();
    };
    let pinchStart = 0;
    let pinchDistance = 0;
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };

    const down = (e: PointerEvent) => {
      const isRight = e.pointerType === "mouse" && e.button === 2 && !actionsFor("MouseRight").length;
      if (e.pointerType === "mouse" && wantsLocked && !isLocked()) {
        if (e.button === 0) void dom.requestPointerLock?.();
        return;
      }
      if (isLocked()) return;
      if (!isRight && e.pointerType !== "touch") return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        pinchStart = spread();
        pinchDistance = cam.distance;
      }
      if (isRight) dom.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (isLocked() && e.pointerType === "mouse") {
        const { sensitivity, invertY } = getSettings();
        cam.yaw -= e.movementX * ROTATE_SPEED * sensitivity;
        cam.pitch += e.movementY * ROTATE_SPEED * sensitivity * (invertY ? -1 : 1);
        clamp();
        return;
      }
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

    // Camera keys: read every frame below (lib/input.ts knows the player's keys).
    installInput();

    dom.addEventListener("pointerdown", down);
    window.addEventListener("keydown", toggleLookMode);
    document.addEventListener("pointerlockchange", lockChanged);
    updateCrosshair();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    dom.addEventListener("wheel", wheel, { passive: false });
    dom.addEventListener("gesturestart", gestureStart);
    dom.addEventListener("gesturechange", gestureChange);
    dom.addEventListener("contextmenu", noMenu);
    return () => {
      dom.removeEventListener("gesturestart", gestureStart);
      dom.removeEventListener("gesturechange", gestureChange);
      dom.removeEventListener("pointerdown", down);
      window.removeEventListener("keydown", toggleLookMode);
      document.removeEventListener("pointerlockchange", lockChanged);
      if (isLocked()) document.exitPointerLock?.();
      document.body.classList.remove("nexus-aim-locked");
      dom.style.cursor = "";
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
    const keys = controls.typing
      ? null
      : { left: held("camLeft"), right: held("camRight"), up: held("camUp"), down: held("camDown"), in: held("zoomIn"), out: held("zoomOut") };
    if (keys && (keys.left || keys.right || keys.up || keys.down || keys.in || keys.out)) {
      const cam = controls.camera;
      const { sensitivity, invertY } = getSettings();
      const turn = KEY_TURN * sensitivity * dt;
      if (keys.left) cam.yaw += turn;
      if (keys.right) cam.yaw -= turn;
      // Up looks up (the camera drops toward the horizon), like dragging up.
      const tilt = turn * (invertY ? -1 : 1);
      if (keys.up) cam.pitch -= tilt;
      if (keys.down) cam.pitch += tilt;
      if (keys.in) cam.distance *= Math.exp(-KEY_ZOOM * dt);
      if (keys.out) cam.distance *= Math.exp(KEY_ZOOM * dt);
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
    let room = clear ? clear(target, dir, distance + 0.4) - 0.4 : distance;
    // Looking up: the ground stops the camera, which slides in toward the Legend.
    if (dir.y < 0) room = Math.min(room, (target.y - FLOOR_CLEAR) / -dir.y);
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
