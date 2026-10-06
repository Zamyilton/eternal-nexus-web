"use client";

// The player's controls (key bindings, sprint and crouch as hold or toggle):
// kept in this browser and saved to their account through the game server,
// so they follow the player to any device. The newer copy wins: on arrival
// the server's copy replaces an older one here, and a newer one here is sent
// up. If the server can't be reached, the browser's copy is used.

import { useSyncExternalStore } from "react";
import {
  DEFAULT_CONTROL_PREFS,
  normalizeControlPrefs,
  resolveBindings,
  type Bindings,
  type ControlPrefs,
  type SaveControlsResponse,
} from "@eternal-nexus/shared";

const KEY = "en.controls";

let prefs: ControlPrefs = DEFAULT_CONTROL_PREFS;
let bindings: Bindings = resolveBindings(prefs);
let loaded = false;
const listeners = new Set<() => void>();

/** Where the controls are saved right now (shown in Settings). */
export type SaveState = "account" | "saving" | "browser" | "error";
let saveState: SaveState = "browser";
let saveError = "";

type Saver = (prefs: ControlPrefs) => Promise<SaveControlsResponse>;
let saver: Saver | null = null;

function ensureLoaded() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) set(normalizeControlPrefs(JSON.parse(raw)), false);
  } catch {
    // Unreadable or blocked storage: the defaults.
  }
}

function set(next: ControlPrefs, store: boolean) {
  prefs = next;
  bindings = resolveBindings(next);
  if (store) {
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Private mode or storage blocked: these last for this visit (and the account copy, if saved).
    }
  }
  listeners.forEach((fn) => fn());
}

function setSave(state: SaveState, error = "") {
  saveState = state;
  saveError = error;
  listeners.forEach((fn) => fn());
}

export function getControlPrefs(): ControlPrefs {
  ensureLoaded();
  return prefs;
}

export function getBindings(): Bindings {
  ensureLoaded();
  return bindings;
}

async function push(p: ControlPrefs) {
  if (!saver) {
    setSave("browser");
    return;
  }
  setSave("saving");
  try {
    const res = await saver(p);
    if (res.ok) setSave("account");
    else setSave("error", res.error);
  } catch (e) {
    setSave("error", e instanceof Error ? e.message : "The server didn't answer.");
  }
}

/** Changes the controls (Settings): saved here at once, then to the account. */
export function updateControlPrefs(change: Partial<Omit<ControlPrefs, "v" | "updatedAt">>) {
  ensureLoaded();
  const next = normalizeControlPrefs({ ...prefs, ...change, updatedAt: Date.now() });
  set(next, true);
  void push(next);
}

/**
 * A game server connection is up (Aetheria or Terra): it saves from now on,
 * and here is the account's copy (null if never saved). The newer one wins.
 */
export function connectControlPrefs(save: Saver | null, account: ControlPrefs | null | undefined) {
  ensureLoaded();
  saver = save;
  if (!save) {
    setSave("browser");
    return;
  }
  const remote = account ? normalizeControlPrefs(account) : null;
  if (remote && remote.updatedAt >= prefs.updatedAt) {
    set(remote, true);
    setSave("account");
  } else if (prefs.updatedAt > 0) {
    // Changed on this device since the account last heard: send it up.
    void push(prefs);
  } else setSave("account");
}

/** The connection went away: changes stay in this browser until the next one. */
export function disconnectControlPrefs(save: Saver) {
  if (saver === save) {
    saver = null;
    setSave("browser");
  }
}

function subscribe(fn: () => void) {
  ensureLoaded();
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The controls for React (re-renders when they change). */
export function useControlPrefs(): ControlPrefs {
  return useSyncExternalStore(subscribe, getControlPrefs, () => DEFAULT_CONTROL_PREFS);
}

const DEFAULT_BINDINGS_RESOLVED = resolveBindings(DEFAULT_CONTROL_PREFS);
export function useBindings(): Bindings {
  return useSyncExternalStore(subscribe, getBindings, () => DEFAULT_BINDINGS_RESOLVED);
}

export function useSaveState(): { state: SaveState; error: string } {
  const state = useSyncExternalStore(
    subscribe,
    () => saveState,
    () => "browser" as SaveState,
  );
  return { state, error: saveError };
}
