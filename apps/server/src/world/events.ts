// World events (packages/shared world/events.ts): the dragon. One director
// for the whole server, like the sky: it decides when a dragon flies over
// (and, rarely, lands in the plains), and tells every room of every zone at
// once. Rooms then play their part: the wilds light fires where it breathes
// and the plains rooms bring the landed dragon in as a world boss.
//
// Kept in memory: a restart just schedules the next flight afresh.

import { DRAGON_TUNING, FLIGHT_SECONDS, LANDING_AT, type AdminDragonRequest, type AdminResponse, type DragonFlight, type WorldEvent } from "@eternal-nexus/shared";

export type WorldListener = (e: WorldEvent) => void;

export class WorldEvents {
  readonly listeners = new Set<WorldListener>();
  /** Rooms that post announcements (a landing, a bounty posted, the dragon slain) to their chat. */
  readonly announcers = new Set<(text: string) => void>();
  /** The flight in the sky now, if any. */
  flight: DragonFlight | null = null;
  /** A landed dragon that hasn't been slain or flown off: its flight id, and when it leaves. */
  landed: { id: string; until: number } | null = null;
  private lastLandingAt = -Infinity;
  /** Announcements already made (several copies of the plains each see the same landing). */
  private announced = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private seq = 0;

  constructor(
    private now: () => number = Date.now,
    private rand: () => number = Math.random,
  ) {}

  /** Starts the schedule (rooms call it; once is enough). */
  start() {
    if (this.timer) return;
    this.scheduleNext();
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private scheduleNext() {
    const [lo, hi] = DRAGON_TUNING.everyMinutes;
    const ms = (lo + this.rand() * (hi - lo)) * 60_000;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.expire();
      const landing =
        !this.landed && this.now() - this.lastLandingAt > DRAGON_TUNING.landingCooldownMinutes * 60_000 && this.rand() < DRAGON_TUNING.landingChance;
      this.launch(landing ? "landing" : "flyover");
      this.scheduleNext();
    }, ms);
    this.timer.unref?.();
  }

  /**
   * A flight now (the schedule, or the owner's tool). Returns null if one is
   * already in the sky, or a dragon is already down (only one at a time).
   */
  launch(kind: DragonFlight["kind"]): DragonFlight | null {
    const now = this.now();
    this.expire();
    if (this.flight && now < this.flight.startAt + FLIGHT_SECONDS * 1000) return null;
    if (kind === "landing" && this.landed) return null;
    const flight: DragonFlight = { id: `dragon-${now.toString(36)}-${++this.seq}`, kind, startAt: now + 3000, seed: Math.floor(this.rand() * 2 ** 31) };
    this.flight = flight;
    if (kind === "landing") {
      this.lastLandingAt = now;
      this.landed = { id: flight.id, until: flight.startAt + LANDING_AT * 1000 + DRAGON_TUNING.stayMinutes * 60_000 };
    }
    this.emit({ kind: "dragon", flight });
    return flight;
  }

  /** The landed dragon was slain (in some copy of the plains) or flew off. */
  end(id: string, slain: boolean, by?: string) {
    if (this.landed?.id !== id) return;
    this.landed = null;
    this.emit({ kind: "dragonEnd", id, slain, ...(by ? { by } : {}) });
  }

  /**
   * A landed dragon whose stay is over has flown off, even if no copy of the
   * plains was open to see it go (an empty plains room is closed).
   */
  private expire() {
    if (this.landed && this.now() >= this.landed.until) this.end(this.landed.id, false);
  }

  /** What a Legend joining now should know about. */
  current(): WorldEvent[] {
    this.expire();
    const now = this.now();
    const out: WorldEvent[] = [];
    if (this.flight && now < this.flight.startAt + FLIGHT_SECONDS * 1000) out.push({ kind: "dragon", flight: this.flight });
    else if (this.landed && this.flight?.id === this.landed.id) out.push({ kind: "dragon", flight: this.flight });
    return out;
  }

  /** Announces once per key, however many rooms ask (a landing seen by every copy of the plains). */
  announceOnce(key: string, text: string) {
    if (this.announced.has(key)) return;
    if (this.announced.size > 50) this.announced.clear();
    this.announced.add(key);
    this.announce(text);
  }

  /** A line in every zone's chat, everywhere (canon: bounties are posted galaxy-wide; world bosses are announced). */
  announce(text: string) {
    for (const fn of this.announcers) {
      try {
        fn(text);
      } catch (err) {
        console.error("announcement failed", err);
      }
    }
  }

  private emit(e: WorldEvent) {
    for (const fn of this.listeners) {
      try {
        fn(e);
      } catch (err) {
        console.error("world event listener failed", err);
      }
    }
  }
}

let shared: WorldEvents | null = null;
export function worldEvents(): WorldEvents {
  return (shared ??= new WorldEvents());
}
/** Tests: a fresh director. */
export function resetWorldEvents(next?: WorldEvents) {
  shared?.stop();
  shared = next ?? null;
}

/** Owner tool (Aetheria and the wilds): a flyover or a landing now. */
export function dragonTool(m: AdminDragonRequest): AdminResponse {
  const kind = m?.kind === "landing" ? "landing" : m?.kind === "flyover" ? "flyover" : null;
  if (!kind) return { ok: false, error: "A flyover or a landing?" };
  const f = worldEvents().launch(kind);
  if (!f) return { ok: false, error: kind === "landing" && worldEvents().landed ? "The dragon is already down." : "A dragon is already in the sky." };
  return {
    ok: true,
    note: kind === "landing" ? `Emberwing takes off: it lands in the Open Plains in about ${LANDING_AT} seconds.` : "Emberwing takes off over the plains, the forest and the capital.",
  };
}
