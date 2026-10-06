"use client";

// This screen's copy of the sky the game server owns: the server's clock
// (kept as an offset from this device's), the owner's clock shift and each
// zone's weather. Rooms pass every "sky:state" message in; scenes, the HUD
// and the 2D views read skyAt() every frame. Without a server (offline
// preview) the clock still runs from real time and the weather stays clear.

import { useSyncExternalStore } from "react";
import {
  gameClock,
  skyBodies,
  skyTime,
  weatherLookAt,
  weatherNow,
  type GameClock,
  type SkyBodies,
  type SkyState,
  type SkyZone,
  type Weather,
  type WeatherLook,
  type ZoneWeather,
} from "@eternal-nexus/shared";

let offset = 0;
let clockShift = 0;
const zones = new Map<SkyZone, ZoneWeather>();
const listeners = new Set<() => void>();

/** A room received the server's sky. */
export function applySkyState(state: SkyState) {
  offset = state.serverNow - Date.now();
  clockShift = state.clockShift;
  zones.set(state.weather.zone, state.weather);
  version++;
  listeners.forEach((fn) => fn());
}

/** The server's clock, as best this device knows it. */
export function serverNow(): number {
  return Date.now() + offset;
}

const CALM = (zone: SkyZone): ZoneWeather => ({ zone, from: "clear", to: "clear", since: 0, blend: 0, until: Number.MAX_SAFE_INTEGER });

export interface SkyNow {
  /** Game time (ms). */
  time: number;
  clock: GameClock;
  bodies: SkyBodies;
  weather: ZoneWeather;
  /** The weather's look right now, blended across a change. */
  look: WeatherLook & { k: number };
  /** Which weather to name on the HUD. */
  kind: Weather;
}

/** The sky over a zone right now. */
export function skyAt(zone: SkyZone): SkyNow {
  const now = serverNow();
  const time = skyTime(now, clockShift);
  const clock = gameClock(time);
  const weather = zones.get(zone) ?? CALM(zone);
  return { time, clock, bodies: skyBodies(clock), weather, look: weatherLookAt(weather, now), kind: weatherNow(weather, now) };
}

let version = 0;

/** Re-renders when the server's sky changes (for the HUD). Pair with a timer for the clock itself. */
export function useSkyVersion(): number {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => version,
    () => 0,
  );
}
