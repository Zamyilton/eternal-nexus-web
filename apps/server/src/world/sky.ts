// The game server owns the sky: the clock everyone shares (real time plus
// any shift the owner made from Admin → Sky) and each zone's weather, which
// it rolls and changes gradually. Rooms send the state to Legends as they
// join and whenever it changes; clients compute the rest (packages/shared
// world/sky.ts), so every screen shows the same sky.
//
// Kept in memory: a restart rolls fresh weather and drops the owner's clock
// shift (the clock itself is real time, so it carries on unchanged).

import {
  isNightAt,
  msUntilPhase,
  nextZoneWeather,
  rollNextWeather,
  rollSpellMs,
  SKY_TUNING,
  SKY_ZONES,
  DAY_MS,
  skyTime,
  WEATHER_TUNING,
  weatherNow,
  type SkyPhase,
  type SkyState,
  type SkyZone,
  type Weather,
  type ZoneWeather,
} from "@eternal-nexus/shared";

export type SkyListener = (zone: SkyZone, state: SkyState) => void;

export class SkyService {
  /** The owner's shift of the game clock (ms). */
  clockShift = 0;
  private zones = new Map<SkyZone, ZoneWeather>();
  readonly listeners = new Set<SkyListener>();
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Tests pin night or day so balance checks don't depend on the hour they run. */
  forceNight: boolean | null = null;

  constructor(
    private now: () => number = Date.now,
    private rand: () => number = Math.random,
  ) {
    const t = now();
    for (const zone of SKY_ZONES) {
      // Start somewhere natural: a roll from clear skies, part-way through its spell.
      const to: Weather = rollNextWeather(zone, "clear", t, rand);
      const spell = rollSpellMs(to, rand);
      this.zones.set(zone, { zone, from: to, to, since: t, blend: 0, until: t + Math.round(spell * (0.3 + 0.7 * rand())) });
    }
  }

  /** Starts the weather turning over (rooms call it; once is enough). */
  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), 5000);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** The game time everyone shares (ms). */
  time(): number {
    return skyTime(this.now(), this.clockShift);
  }

  isNight(): boolean {
    return this.forceNight ?? isNightAt(this.time());
  }

  weather(zone: SkyZone): ZoneWeather {
    this.tick();
    return this.zones.get(zone)!;
  }

  state(zone: SkyZone): SkyState {
    return { serverNow: this.now(), clockShift: this.clockShift, weather: this.weather(zone) };
  }

  /** Moves any zone whose spell of weather has ended on to the next. */
  tick() {
    const t = this.now();
    for (const [zone, w] of this.zones) {
      if (t < w.until) continue;
      this.zones.set(zone, nextZoneWeather(w, t, this.rand));
      this.notify(zone);
    }
  }

  /** Owner tool: change a zone's weather now (over 20 s) and hold it a while. */
  setWeather(zone: SkyZone, weather: Weather) {
    const t = this.now();
    const current = this.zones.get(zone)!;
    const from = weatherNow(current, t);
    const blend = from === weather ? 0 : WEATHER_TUNING.adminBlendSeconds * 1000;
    this.zones.set(zone, { zone, from, to: weather, since: t, blend, until: t + blend + WEATHER_TUNING.adminHoldMinutes * 60_000 });
    this.notify(zone);
  }

  /** Owner tool: move everyone's clock forward to the start of a part of the day, or to midday. */
  skipTo(phase: SkyPhase | "noon") {
    const dayMinutes = SKY_TUNING.phases.find(([p]) => p === "day")![1];
    const target =
      phase === "noon" ? msUntilPhase(this.time() + 1, "day") + 1 + (dayMinutes / 2) * 60_000 : msUntilPhase(this.time(), phase);
    this.clockShift += (target % DAY_MS) + 1000;
    for (const zone of SKY_ZONES) this.notify(zone);
  }

  private notify(zone: SkyZone) {
    const state = this.state(zone);
    for (const fn of this.listeners) fn(zone, state);
  }
}

let shared: SkyService | null = null;

/** The server's one sky. */
export function sky(): SkyService {
  if (!shared) {
    shared = new SkyService();
    shared.start();
  }
  return shared;
}

/** Tests: replace the sky (a fixed clock, pinned night or day). */
export function setSky(next: SkyService | null) {
  shared?.stop();
  shared = next;
}
