// Server-wide capital invasion schedule. All capital copies hear one event,
// but fight their own local invaders and keep independent contribution records.
// Only the admin tool or this director can start one.
import { CAPITAL_INVASION } from "@eternal-nexus/shared";
import { worldEvents } from "./events";

export interface CapitalInvasion {
  id: string;
  startsAt: number;
  endsAt: number;
}
export type InvasionListener = (raid: CapitalInvasion) => void;

export class CapitalInvasionDirector {
  readonly listeners = new Set<InvasionListener>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  active: CapitalInvasion | null = null;

  start() {
    if (!this.timer) this.schedule();
  }
  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.active = null;
  }
  private schedule() {
    const delay = (CAPITAL_INVASION.minMinutesBetween +
      Math.random() * CAPITAL_INVASION.randomExtraMinutes) * 60_000;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.trigger();
      this.schedule();
    }, delay);
    this.timer.unref?.();
  }
  trigger(now = Date.now()): CapitalInvasion | null {
    if (this.active && now < this.active.endsAt) return null;
    const raid = {
      id: `capital-${now}`,
      startsAt: now,
      endsAt: now + CAPITAL_INVASION.durationSeconds * 1000,
    };
    this.active = raid;
    worldEvents().announce("⚔ INVASION EVENT: Monsters have breached Aetheria's capital! Rally with Kaelan, Thalorin, Rorik and Lyanna. PvP remains forbidden.");
    console.info(`[invasion:start] id=${raid.id} copies=${this.listeners.size} duration=${CAPITAL_INVASION.durationSeconds}s`);
    for (const listener of this.listeners) {
      try { listener(raid); }
      catch (e) { console.error("capital invasion listener failed", e); }
    }
    return raid;
  }
  current(now = Date.now()) {
    return this.active && this.active.endsAt > now ? this.active : null;
  }
}

let director: CapitalInvasionDirector | null = null;
export const capitalInvasions = () => (director ??= new CapitalInvasionDirector());
export function resetCapitalInvasions(next?: CapitalInvasionDirector) {
  director?.stop();
  director = next ?? new CapitalInvasionDirector();
}
