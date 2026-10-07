// Frames per second, measured from the browser's own animation frames, for
// Settings (next to the ping, to tell a slow phone from a slow network) and
// for the automatic graphics quality (fx/autoQuality.ts).

let fps: number | null = null;
let running = false;
let frames = 0;
let windowStart = 0;
let last = 0;
/** Longest frame in the current window, ms (stutters show here before the average moves). */
let worst = 0;
let worstShown = 0;
const listeners = new Set<() => void>();

/** When a 3D scene last reported a drawn frame (then those are counted, not the browser's ticks). */
let lastRendered = -Infinity;

function count(t: number) {
  if (!windowStart) windowStart = t;
  if (last) worst = Math.max(worst, t - last);
  last = t;
  frames++;
  const span = t - windowStart;
  if (span >= 1000) {
    const now = (frames * 1000) / span;
    fps = fps === null ? now : fps + (now - fps) * 0.5;
    worstShown = worst;
    frames = 0;
    worst = 0;
    windowStart = t;
    for (const fn of listeners) fn();
  }
}

function loop(t: number) {
  if (!running) return;
  // A capped scene skips browser ticks on purpose: count what it actually draws instead.
  if (t - lastRendered > 300) count(t);
  requestAnimationFrame(loop);
}

/** A 3D scene drew a frame (fx/PerfGovernor.tsx calls this every frame it renders). */
export function noteRenderedFrame(t: number) {
  lastRendered = t;
  count(t);
}

/** Starts measuring (idempotent). Hidden tabs pause, so the gap isn't counted as a slow frame. */
export function startFrameRate() {
  if (running || typeof window === "undefined") return;
  running = true;
  windowStart = 0;
  last = 0;
  document.addEventListener("visibilitychange", () => {
    windowStart = 0;
    last = 0;
    frames = 0;
    worst = 0;
  });
  requestAnimationFrame(loop);
}

export const frameRate = {
  /** Smoothed frames per second (null until the first second is measured). */
  get: () => fps,
  /** The longest frame in the last second, ms. */
  worstFrame: () => worstShown,
  subscribe(fn: () => void) {
    startFrameRate();
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
};
