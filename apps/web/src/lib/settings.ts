"use client";

// Player settings kept in this browser: how the camera is controlled, how
// fast it turns, and how much the graphics show (effects, particles,
// resolution). Read every frame by the scenes (plain mutable object, no React
// re-renders); the Settings panel changes it through setSettings().

import { useSyncExternalStore } from "react";

/**
 * mouse:    the wheel zooms.
 * trackpad: two-finger swipe turns and tilts the camera, pinch zooms.
 * auto:     guess from the wheel events themselves (a trackpad sends small,
 *           smooth and sideways scrolls; a mouse wheel sends big vertical steps).
 */
export type ControlMode = "auto" | "mouse" | "trackpad";

/**
 * low:    fewest particles, simple magic circles, lowest resolution (older phones);
 * medium: the full look with lighter particle counts (most phones);
 * high:   every layer, glow and particle (computers and recent phones).
 */
export type GraphicsQuality = "low" | "medium" | "high";
export const GRAPHICS_QUALITIES: GraphicsQuality[] = ["low", "medium", "high"];

/**
 * Which announcements and notices show (lib/notices.ts):
 * all:       everything, from loot and arrivals to level-ups;
 * important: level-ups, floors cleared, raids, invites and anything that answers what you did;
 * minimal:   only what needs you (answers to what you did, invites, falling).
 */
export type NoticeLevel = "all" | "important" | "minimal";
export const NOTICE_LEVELS: NoticeLevel[] = ["all", "important", "minimal"];

export interface PlaySettings {
  controlMode: ControlMode;
  quality: GraphicsQuality;
  /** Camera turn speed multiplier (drag, arrow keys, trackpad swipe). */
  sensitivity: number;
  /** Up and down swapped for tilting the camera. */
  invertY: boolean;
  /** Game sounds (the level-up chime, rare finds, thunder and rain). */
  sound: boolean;
  /** How many notices and announcements show. */
  notices: NoticeLevel;
  /**
   * Mage auto-aim: bolts and spells turn to the nearest monster in front, and
   * lean a little towards a Legend in a duel or PvP (the server decides how much).
   */
  autoAim: boolean;
}

export const SENSITIVITY_RANGE = { min: 0.25, max: 3, step: 0.05 } as const;

const KEY = "en.settings";
const DEFAULTS: PlaySettings = { controlMode: "auto", quality: "high", sensitivity: 1, invertY: false, sound: true, notices: "all", autoAim: true };

/** First visit: phones and small touch screens start on medium, everything else on high. */
function defaultQuality(): GraphicsQuality {
  try {
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const small = Math.min(window.screen.width, window.screen.height) < 600;
    const cores = navigator.hardwareConcurrency || 4;
    if (touch && (small || cores <= 4)) return cores <= 2 ? "low" : "medium";
    return "high";
  } catch {
    return "medium";
  }
}

function load(): PlaySettings {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as Partial<PlaySettings>) : {};
    const mode = v.controlMode === "mouse" || v.controlMode === "trackpad" ? v.controlMode : "auto";
    const s = typeof v.sensitivity === "number" && Number.isFinite(v.sensitivity) ? v.sensitivity : DEFAULTS.sensitivity;
    const quality = GRAPHICS_QUALITIES.includes(v.quality as GraphicsQuality) ? (v.quality as GraphicsQuality) : defaultQuality();
    return {
      controlMode: mode,
      quality,
      sensitivity: Math.min(SENSITIVITY_RANGE.max, Math.max(SENSITIVITY_RANGE.min, s)),
      invertY: v.invertY === true,
      sound: v.sound !== false,
      notices: NOTICE_LEVELS.includes(v.notices as NoticeLevel) ? (v.notices as NoticeLevel) : "all",
      autoAim: v.autoAim !== false,
    };
  } catch {
    return { ...DEFAULTS, quality: defaultQuality() };
  }
}

/** The current settings (loaded once, on first use in the browser). */
export const settings: PlaySettings = { ...DEFAULTS };
let loaded = false;
const listeners = new Set<() => void>();
let snapshot: PlaySettings = { ...DEFAULTS };

function ensureLoaded() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  Object.assign(settings, load());
  snapshot = { ...settings };
}

export function getSettings(): PlaySettings {
  ensureLoaded();
  return settings;
}

export function setSettings(change: Partial<PlaySettings>) {
  ensureLoaded();
  Object.assign(settings, change);
  snapshot = { ...settings };
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Private mode or storage blocked: settings last for this visit only.
  }
  listeners.forEach((fn) => fn());
}

/** Settings for React (re-renders when they change). */
export function useSettings(): PlaySettings {
  return useSyncExternalStore(
    (fn) => {
      ensureLoaded();
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => {
      ensureLoaded();
      return snapshot;
    },
    () => DEFAULTS,
  );
}

/* ---------- Telling a trackpad from a mouse wheel ---------- */

let guessed: "mouse" | "trackpad" | null = null;
const guessListeners = new Set<() => void>();

/**
 * In "auto" mode, learns from each wheel event. Trackpads send sideways
 * scrolls and small or fractional steps in pixels; mouse wheels send whole
 * steps (usually 100 or 120 pixels, or lines) with no sideways part. Pinches
 * arrive as wheel events with ctrlKey and say nothing either way. Once a sign
 * is seen it sticks until the other kind shows up clearly.
 */
export function noteWheel(e: Pick<WheelEvent, "deltaX" | "deltaY" | "deltaMode" | "ctrlKey">): "mouse" | "trackpad" {
  const before = guessed;
  if (!e.ctrlKey) {
    const ay = Math.abs(e.deltaY);
    if (e.deltaMode !== 0) guessed = "mouse";
    else if (Math.abs(e.deltaX) > 0.5) guessed = "trackpad";
    else if (!Number.isInteger(e.deltaY) || (ay > 0 && ay < 8)) guessed = "trackpad";
    else if (ay >= 100 && (ay % 100 === 0 || ay % 120 === 0)) guessed = "mouse";
  }
  if (before !== guessed) guessListeners.forEach((fn) => fn());
  return guessed ?? "mouse";
}

/** What the camera should do with wheel events right now. */
export function wheelMode(): "mouse" | "trackpad" {
  const mode = getSettings().controlMode;
  return mode === "auto" ? (guessed ?? "mouse") : mode;
}

/** The auto-detected device so far (null until the first scroll), for the Settings panel and hints. */
export function useDetectedPointer(): "mouse" | "trackpad" | null {
  return useSyncExternalStore(
    (fn) => {
      guessListeners.add(fn);
      return () => guessListeners.delete(fn);
    },
    () => guessed,
    () => null,
  );
}
