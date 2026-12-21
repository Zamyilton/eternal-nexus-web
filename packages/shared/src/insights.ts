// Insights for the owner: crashes on players' devices and a few daily numbers
// (new Legends, players, runs, floors cleared, falls), kept by the game server
// itself so no outside service or account is needed. Nothing here names a
// player: errors carry the page and the browser, never who saw them.

/** Where the game client sends a crash (game server HTTP route). */
export const CLIENT_ERROR_PATH = "/client-errors";

/** A crash as the client reports it. Every field is trimmed by sanitizeErrorReport. */
export interface ClientErrorReport {
  message: string;
  stack?: string;
  /** The page path (no query string: it can hold a run or ticket id). */
  page: string;
  /** "boundary": a page failed to draw; "error"/"rejection": a script error. */
  kind: "error" | "rejection" | "boundary";
  /** A short browser summary ("Chrome 131 · Android"), not the full user agent. */
  agent?: string;
}

/** One kind of crash, merged across every time it happened. */
export interface ClientErrorView {
  /** Fingerprint: the same crash on any device is one entry. */
  id: string;
  message: string;
  stack: string;
  page: string;
  kind: ClientErrorReport["kind"];
  agent: string;
  count: number;
  firstAt: number;
  lastAt: number;
}

/** The daily counters. */
export const INSIGHT_COUNTERS = ["newLegends", "players", "runs", "floorsCleared", "falls", "bosses", "crashes"] as const;
export type InsightCounter = (typeof INSIGHT_COUNTERS)[number];

export const INSIGHT_LABELS: Record<InsightCounter, string> = {
  newLegends: "New Legends",
  players: "Players",
  runs: "Terra runs",
  floorsCleared: "Floors cleared",
  falls: "Falls",
  bosses: "Bosses felled",
  crashes: "Crashes",
};

/** One day (WAT, Nigeria's time) of counters, and the floors Legends fell on. */
export interface InsightsDay {
  /** YYYY-MM-DD in West Africa Time. */
  day: string;
  counts: Partial<Record<InsightCounter, number>>;
  /** Floor number (as text) → falls there. */
  fellAt: Record<string, number>;
}

export interface AdminInsightsResponse {
  ok: true;
  days: InsightsDay[];
  errors: ClientErrorView[];
}

/** How many days the owner tools show. */
export const INSIGHT_DAYS = 14;

/** The day in West Africa Time (UTC+1, no daylight saving) for a moment. */
export function insightDay(at = Date.now()): string {
  return new Date(at + 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** The last `n` days, newest first. */
export function recentInsightDays(n = INSIGHT_DAYS, at = Date.now()): string[] {
  return Array.from({ length: n }, (_, i) => insightDay(at - i * 24 * 60 * 60 * 1000));
}

const clip = (v: unknown, max: number): string =>
  (typeof v === "string" ? v : "")
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "")
    .slice(0, max);

/**
 * A report from the open internet, made safe to keep: known fields only,
 * trimmed, no query strings or long ids, no email addresses. Null if there's
 * nothing worth keeping.
 */
export function sanitizeErrorReport(raw: unknown): ClientErrorReport | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const scrub = (s: string) =>
    s
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "<email>")
      .replace(/\?[^\s)]*/g, "")
      .replace(/\b[A-Za-z0-9_-]{24,}\b/g, "<id>");
  const message = scrub(clip(r.message, 300)).trim();
  if (!message) return null;
  const page = clip(r.page, 80).split("?")[0]!.split("#")[0]!;
  const kind = r.kind === "rejection" || r.kind === "boundary" ? r.kind : "error";
  const stack = scrub(clip(r.stack, 1500));
  const agent = clip(r.agent, 60);
  return { message, page: page.startsWith("/") ? page : "/", kind, ...(stack ? { stack } : {}), ...(agent ? { agent } : {}) };
}

/**
 * The same crash on any device and any build is one entry: the message with
 * numbers taken out, plus the first line of the stack without its file
 * positions.
 */
export function errorFingerprintSource(r: ClientErrorReport): string {
  const firstFrame = (r.stack ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.startsWith("at ") || l.includes("@"));
  const frame = (firstFrame ?? "").replace(/\(?https?:\/\/[^\s)]+\)?/g, "").replace(/:\d+/g, "").trim();
  return `${r.kind}|${r.message.replace(/\d+/g, "#")}|${frame}`;
}
