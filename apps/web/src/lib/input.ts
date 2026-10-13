"use client";

// One place that turns keys and mouse buttons into game actions, through the
// player's bindings (lib/controlPrefs.ts). Held actions (moving, sprinting,
// turning the camera) are read every frame with held(); pressed actions
// (jump, dodge, talk, chat…) arrive through onPress().
//
// Caps Lock is special: browsers on a Mac report it switching on and off, not
// being held down. So an action on Caps Lock follows the Caps Lock light:
// held while it's on (a toggle), and pressed each time it switches.
//
// Keys are ignored while typing (chat, a form), with Ctrl, Cmd or Alt held
// (browser shortcuts), and while Settings is waiting for a new key.

import { ACTION_IDS, type ActionId } from "@eternal-nexus/shared";
import { getBindings } from "./controlPrefs";

export type PressListener = (action: ActionId, e: KeyboardEvent | MouseEvent) => void;

const pressedCodes = new Set<string>();
/** When each key last went down: a tap shorter than a frame still counts as held for that frame. */
const downAt = new Map<string, number>();
const TAP_MS = 60;
let capsOn = false;
const pressListeners = new Set<PressListener>();
const releaseListeners = new Set<PressListener>();
let installed = false;

/** Settings is listening for a new key: the game ignores input meanwhile. */
export const inputState = { suspended: false };

/** Extra "am I typing" checks registered by views (the chat box's flag). */
const typingChecks = new Set<() => boolean>();
export function addTypingCheck(fn: () => boolean) {
  typingChecks.add(fn);
  return () => typingChecks.delete(fn);
}

export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.tagName === "SELECT" || Boolean(el?.isContentEditable);
}

function typing(e: Event): boolean {
  if (isTypingTarget(e.target) || isTypingTarget(document.activeElement)) return true;
  for (const check of typingChecks) if (check()) return true;
  return false;
}

const MOUSE_CODE: Record<number, string> = { 0: "MouseLeft", 1: "MouseMiddle", 2: "MouseRight", 3: "MouseBack", 4: "MouseForward" };
export const mouseCode = (button: number): string | null => MOUSE_CODE[button] ?? null;

/** Actions bound to a key or button code. */
export function actionsFor(code: string): ActionId[] {
  const b = getBindings();
  return ACTION_IDS.filter((id) => b[id][0] === code || b[id][1] === code);
}

/** Is this action held right now (any of its keys down; Caps Lock: while it's on)? */
export function held(action: ActionId): boolean {
  const [a, b] = getBindings()[action];
  return isDown(a) || isDown(b);
}

function isDown(code: string | null): boolean {
  if (!code) return false;
  if (code === "CapsLock") return capsOn;
  return pressedCodes.has(code) || performance.now() - (downAt.get(code) ?? -Infinity) < TAP_MS;
}

/** Did this event come from one of the action's keys? (For handlers that see the event themselves.) */
export function eventIs(action: ActionId, e: KeyboardEvent): boolean {
  const [a, b] = getBindings()[action];
  return e.code === a || e.code === b;
}

export function onRelease(fn: PressListener): () => void {
  install();
  releaseListeners.add(fn);
  return () => releaseListeners.delete(fn);
}

export function onPress(fn: PressListener): () => void {
  install();
  pressListeners.add(fn);
  return () => pressListeners.delete(fn);
}

function emitRelease(code: string, e: KeyboardEvent | MouseEvent) {
  for (const action of actionsFor(code)) releaseListeners.forEach((fn) => fn(action, e));
}

function emit(code: string, e: KeyboardEvent | MouseEvent) {
  for (const action of actionsFor(code)) pressListeners.forEach((fn) => fn(action, e));
}

/** Clears every held key (window lost focus, a panel took over). */
export function releaseAll() {
  pressedCodes.clear();
  downAt.clear();
}

function install() {
  if (installed || typeof window === "undefined") return;
  installed = true;

  window.addEventListener("keydown", (e) => {
    if (e.code === "CapsLock") {
      const now = e.getModifierState?.("CapsLock") ?? !capsOn;
      const changed = now !== capsOn;
      capsOn = now;
      if (changed && !inputState.suspended && !typing(e)) emit("CapsLock", e);
      return;
    }
    capsOn = e.getModifierState?.("CapsLock") ?? capsOn;
    if (inputState.suspended || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    // A focused button or link keeps Enter and Space for itself.
    const tag = (e.target as HTMLElement | null)?.tagName;
    if ((tag === "BUTTON" || tag === "A") && (e.code === "Enter" || e.code === "Space" || e.code === "NumpadEnter")) return;
    const actions = actionsFor(e.code);
    if (!actions.length) return;
    // A game key: no page scrolling, no quick-find, no zooming the page.
    e.preventDefault();
    pressedCodes.add(e.code);
    if (!e.repeat) {
      downAt.set(e.code, performance.now());
      emit(e.code, e);
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "CapsLock") {
      // Macs send keyup when Caps Lock switches off: that's the second press.
      const now = e.getModifierState?.("CapsLock") ?? capsOn;
      const changed = now !== capsOn;
      capsOn = now;
      if (changed && !inputState.suspended && !typing(e)) emit("CapsLock", e);
      return;
    }
    if (pressedCodes.has(e.code)) emitRelease(e.code, e);
    pressedCodes.delete(e.code);
  });

  const mouse = (down: boolean) => (e: MouseEvent) => {
    const code = mouseCode(e.button);
    if (!code) return;
    const bound = actionsFor(code).length > 0;
    // Mouse 4 and 5 would go back and forward a page; the middle button would autoscroll.
    if (bound) e.preventDefault();
    if (!down) {
      if (pressedCodes.has(code)) emitRelease(code, e);
      pressedCodes.delete(code);
      return;
    }
    if (!bound || inputState.suspended || typing(e)) return;
    pressedCodes.add(code);
    emit(code, e);
  };
  window.addEventListener("mousedown", mouse(true));
  window.addEventListener("mouseup", mouse(false));
  window.addEventListener("contextmenu", (e) => {
    if (actionsFor("MouseRight").length && !inputState.suspended && !typing(e)) e.preventDefault();
  });
  window.addEventListener("auxclick", (e) => {
    const code = mouseCode(e.button);
    if (code && actionsFor(code).length) e.preventDefault();
  });
  window.addEventListener("blur", releaseAll);
}

/** Start listening (the views call this; held() before then just reads nothing held). */
export function installInput() {
  install();
}
