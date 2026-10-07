// Connection quality, shown as a small dot in the HUD and in Settings, so a
// player (and the owner) can tell network lag from a slow phone. The active
// room (Aetheria or Terra) pings the game server every couple of seconds.
//
// It also watches for a connection that has quietly died (mobile data often
// stops without closing the socket): no answer to pings for a while, and the
// socket is closed on purpose so the client reconnects at once instead of
// waiting minutes for the phone to notice.

export type NetQuality = "good" | "fair" | "poor" | "offline";

/** Ping thresholds, ms: under GOOD is green, under FAIR yellow, else red. */
export const PING_GOOD = 150;
export const PING_FAIR = 300;
const PING_EVERY_MS = 2000;
/** No answer this long and the connection is treated as dead (and reopened), ms. */
const DEAD_AFTER_MS = 9000;

export interface NetState {
  /** Smoothed round trip, ms (null until measured). */
  ping: number | null;
  quality: NetQuality;
  /** Reconnecting right now. */
  reconnecting: boolean;
}

let state: NetState = { ping: null, quality: "offline", reconnecting: false };
const listeners = new Set<() => void>();

function set(next: Partial<NetState>) {
  state = { ...state, ...next };
  for (const fn of listeners) fn();
}

export const netState = {
  get: (): NetState => state,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
};

export function qualityOf(ping: number | null): NetQuality {
  if (ping === null) return "offline";
  return ping < PING_GOOD ? "good" : ping < PING_FAIR ? "fair" : "poor";
}

interface PingableRoom {
  ping(callback: (ms: number) => void): void;
  connection?: { close(code?: number, reason?: string): void; isOpen?: boolean };
}

/**
 * Starts pinging `room` (call when it's joined; returns a stop function).
 * `onDead` runs when pings go unanswered: by default the socket is closed
 * with "may try to reconnect", which the SDK answers by reconnecting.
 */
export function startPinging(room: PingableRoom, onDead?: () => void): () => void {
  let smoothed: number | null = null;
  let lastAnswer = performance.now();
  let lastCheck = performance.now();
  let frozeAt = -Infinity;
  let stopped = false;
  /** The page itself was frozen (a slow phone loading the scene) or hidden: our timers ran late. */
  const frozen = (now: number) => now - lastCheck > PING_EVERY_MS * 2;
  const ping = () => {
    if (stopped) return;
    const now = performance.now();
    // Answers couldn't be read meanwhile, so that time doesn't count against the connection.
    if (frozen(now)) {
      lastAnswer = now;
      frozeAt = now;
    }
    lastCheck = now;
    // Closed and reconnecting: nothing to ask, and the wait starts again once it's back.
    if (room.connection?.isOpen === false) {
      lastAnswer = now;
      return;
    }
    const sentAt = now;
    room.ping((ms) => {
      if (stopped) return;
      const at = performance.now();
      lastAnswer = at;
      // A round trip that spanned a freeze measured the phone, not the network.
      if (sentAt < frozeAt || frozen(at)) return;
      smoothed = smoothed === null ? ms : smoothed + (ms - smoothed) * 0.3;
      set({ ping: Math.round(smoothed), quality: qualityOf(smoothed), reconnecting: false });
    });
    if (performance.now() - lastAnswer > DEAD_AFTER_MS && !state.reconnecting) {
      set({ quality: "offline", reconnecting: true });
      lastAnswer = performance.now();
      if (onDead) onDead();
      else room.connection?.close(4010, "no answer to pings");
    }
  };
  ping();
  const id = window.setInterval(ping, PING_EVERY_MS);
  return () => {
    stopped = true;
    window.clearInterval(id);
  };
}

/** The room dropped and is reconnecting (or is back). */
export function setReconnecting(reconnecting: boolean) {
  set(reconnecting ? { reconnecting, quality: "offline" } : { reconnecting, quality: qualityOf(state.ping) });
}

/** Left the game screens: nothing to show. */
export function clearNet() {
  set({ ping: null, quality: "offline", reconnecting: false });
}
