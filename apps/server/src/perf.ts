// Server timing: how long each room's simulation tick and state patch take.
// Slow ones are logged (rate-limited, so a struggling server doesn't drown its
// own logs), which is how problems show up in the Render logs. The load test
// (load/) reads the same numbers to report what one server can carry.
//
//   [slow tick] terra room=Ab12 took 41ms (budget 33ms) · floor 34 · 18 monsters · 3 Legends
//
// Thresholds can be tuned without a code change: SLOW_TICK_MS (default: the
// tick's own budget) and SLOW_PATCH_MS (default 25).

import { performance } from "node:perf_hooks";

export type PerfKind = "terra.tick" | "terra.patch" | "aetheria.patch" | "aetheria.views";

interface Series {
  count: number;
  total: number;
  max: number;
  /** A small reservoir of recent samples, for percentiles. */
  recent: number[];
  slow: number;
}

const series = new Map<PerfKind, Series>();
const RECENT = 512;
const lastLog = new Map<string, number>();
/** One slow-tick line per room and kind at most every this often, ms. */
const LOG_EVERY_MS = 10_000;

const envMs = (name: string): number | null => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : null;
};

function seriesFor(kind: PerfKind): Series {
  let s = series.get(kind);
  if (!s) series.set(kind, (s = { count: 0, total: 0, max: 0, recent: [], slow: 0 }));
  return s;
}

/**
 * Records one tick or patch. `budgetMs` is what it may take (a 30 Hz tick has
 * 33 ms); over it, it's slow and gets logged with `context` for the logs.
 */
export function recordTiming(kind: PerfKind, roomId: string, ms: number, budgetMs: number, context?: () => string) {
  const s = seriesFor(kind);
  s.count++;
  s.total += ms;
  if (ms > s.max) s.max = ms;
  if (s.recent.length >= RECENT) s.recent[s.count % RECENT] = ms;
  else s.recent.push(ms);
  const limit = (kind.endsWith("tick") ? envMs("SLOW_TICK_MS") : envMs("SLOW_PATCH_MS")) ?? budgetMs;
  if (ms <= limit) return;
  s.slow++;
  const key = `${kind}:${roomId}`;
  const now = Date.now();
  if (now - (lastLog.get(key) ?? 0) < LOG_EVERY_MS) return;
  lastLog.set(key, now);
  if (lastLog.size > 2000) lastLog.clear();
  const [room, what] = kind.split(".");
  console.warn(`[slow ${what}] ${room} room=${roomId} took ${ms.toFixed(1)}ms (budget ${limit}ms)${context ? ` · ${context()}` : ""}`);
}

/** Times `fn` and records it. */
export function timed<T>(kind: PerfKind, roomId: string, budgetMs: number, fn: () => T, context?: () => string): T {
  const start = performance.now();
  try {
    return fn();
  } finally {
    recordTiming(kind, roomId, performance.now() - start, budgetMs, context);
  }
}

export interface PerfSummary {
  count: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
  slow: number;
}

/** Totals since the last reset (the load test resets between stages). */
export function perfSnapshot(): Partial<Record<PerfKind, PerfSummary>> {
  const out: Partial<Record<PerfKind, PerfSummary>> = {};
  for (const [kind, s] of series) {
    const sorted = [...s.recent].sort((a, b) => a - b);
    out[kind] = {
      count: s.count,
      avgMs: s.count ? s.total / s.count : 0,
      p95Ms: sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]! : 0,
      maxMs: s.max,
      slow: s.slow,
    };
  }
  return out;
}

export function resetPerf() {
  series.clear();
}
