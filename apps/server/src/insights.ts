// The owner's insights (packages/shared/src/insights.ts): crashes reported by
// players' devices, and a few numbers a day (new Legends, players, runs,
// floors cleared, falls and where, bosses). Kept by the game server itself:
// no outside service, no account to set up.
//
// Counters are added up in memory and written once a minute (and when the
// server stops), so a busy floor doesn't cost a database write per kill.

import { createHash } from "node:crypto";
import express, { type Application, type Request, type Response } from "express";
import {
  CLIENT_ERROR_PATH,
  INSIGHT_DAYS,
  errorFingerprintSource,
  insightDay,
  recentInsightDays,
  sanitizeErrorReport,
  type ClientErrorReport,
  type ClientErrorView,
  type InsightCounter,
  type InsightsDay,
} from "@eternal-nexus/shared";
import { getServices, type OpsStore } from "./services";
import { KeyedRateLimiter } from "./security/limits";

/* ---------- Storage (memory: tests and local runs) ---------- */

/** Most kinds of crash kept; the least recently seen goes first. */
export const MAX_ERROR_KINDS = 200;

export function memoryOps(): OpsStore {
  const days = new Map<string, InsightsDay>();
  const errors = new Map<string, ClientErrorView>();
  return {
    async bump(day, counts, fellAt) {
      const d = days.get(day) ?? { day, counts: {}, fellAt: {} };
      for (const [k, n] of Object.entries(counts)) d.counts[k as InsightCounter] = (d.counts[k as InsightCounter] ?? 0) + (n ?? 0);
      for (const [f, n] of Object.entries(fellAt)) d.fellAt[f] = (d.fellAt[f] ?? 0) + n;
      days.set(day, d);
    },
    async readDays(list) {
      return list.map((day) => structuredClone(days.get(day) ?? { day, counts: {}, fellAt: {} }));
    },
    async recordError(id, r, at) {
      const prev = errors.get(id);
      if (!prev && errors.size >= MAX_ERROR_KINDS) {
        const oldest = [...errors.values()].sort((a, b) => a.lastAt - b.lastAt)[0];
        if (oldest) errors.delete(oldest.id);
      }
      errors.set(id, {
        id,
        message: r.message,
        stack: r.stack ?? prev?.stack ?? "",
        page: r.page,
        kind: r.kind,
        agent: r.agent ?? prev?.agent ?? "",
        count: (prev?.count ?? 0) + 1,
        firstAt: prev?.firstAt ?? at,
        lastAt: at,
      });
    },
    async listErrors(limit) {
      return [...errors.values()].sort((a, b) => b.lastAt - a.lastAt).slice(0, limit).map((e) => ({ ...e }));
    },
  };
}

let fallback: OpsStore | null = null;
const ops = (): OpsStore => getServices().ops ?? (fallback ??= memoryOps());

/* ---------- Counting ---------- */

const FLUSH_MS = 60_000;
let pending = new Map<string, { counts: Partial<Record<InsightCounter, number>>; fellAt: Record<string, number> }>();
/** Players counted today (once each per day, per server run). */
let seenDay = "";
let seen = new Set<string>();
let timer: ReturnType<typeof setInterval> | null = null;

function slot(day: string) {
  let p = pending.get(day);
  if (!p) pending.set(day, (p = { counts: {}, fellAt: {} }));
  return p;
}

/** Adds to today's counter. Written within a minute. */
export function count(counter: InsightCounter, n = 1, at = Date.now()) {
  if (!(n > 0)) return;
  const p = slot(insightDay(at));
  p.counts[counter] = (p.counts[counter] ?? 0) + n;
  schedule();
}

/** A player was in the game today (counted once a day). */
export function countPlayer(uid: string, at = Date.now()) {
  const day = insightDay(at);
  if (day !== seenDay) {
    seenDay = day;
    seen = new Set();
  }
  if (seen.has(uid)) return;
  seen.add(uid);
  count("players", 1, at);
}

/** A Legend fell in Terra on this floor. */
export function countFall(floor: number, at = Date.now()) {
  const p = slot(insightDay(at));
  p.counts.falls = (p.counts.falls ?? 0) + 1;
  if (Number.isInteger(floor) && floor > 0) p.fellAt[String(floor)] = (p.fellAt[String(floor)] ?? 0) + 1;
  schedule();
}

function schedule() {
  if (timer) return;
  timer = setInterval(() => void flushInsights(), FLUSH_MS);
  timer.unref?.();
}

/** Writes what's been counted. Failures keep the numbers for the next try. */
export async function flushInsights(): Promise<void> {
  if (!pending.size) return;
  const batch = pending;
  pending = new Map();
  for (const [day, p] of batch) {
    try {
      await ops().bump(day, p.counts, p.fellAt);
    } catch (e) {
      console.warn("insights: couldn't save the day's numbers", e);
      const back = slot(day);
      for (const [k, n] of Object.entries(p.counts)) back.counts[k as InsightCounter] = (back.counts[k as InsightCounter] ?? 0) + (n ?? 0);
      for (const [f, n] of Object.entries(p.fellAt)) back.fellAt[f] = (back.fellAt[f] ?? 0) + n;
    }
  }
}

/** Tests: forget everything counted and stop the timer. */
export function resetInsightsForTests() {
  pending = new Map();
  seen = new Set();
  seenDay = "";
  fallback = null;
  if (timer) clearInterval(timer);
  timer = null;
}

/* ---------- Crashes from players' devices ---------- */

export const errorId = (r: ClientErrorReport) => createHash("sha256").update(errorFingerprintSource(r)).digest("hex").slice(0, 24);

/** Each device may report a few crashes a minute; the whole server, at most a few hundred an hour. */
const perIp = new KeyedRateLimiter(6, 60_000, 5_000);
const overall = new KeyedRateLimiter(300, 60 * 60_000, 1);

export async function recordClientError(raw: unknown, ip: string, at = Date.now()): Promise<boolean> {
  const report = sanitizeErrorReport(raw);
  if (!report) return false;
  if (!perIp.allow(ip, at) || !overall.allow("all", at)) return false;
  count("crashes", 1, at);
  await ops().recordError(errorId(report), report, at);
  return true;
}

export function registerInsightRoutes(app: Application, originAllowed: (origin: string | undefined) => boolean) {
  const cors = (req: Request, res: Response) => {
    const origin = req.headers.origin;
    if (origin && originAllowed(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Max-Age", "600");
    }
  };
  app.options(CLIENT_ERROR_PATH, (req, res) => {
    cors(req, res);
    res.sendStatus(204);
  });
  // Text as well as JSON: a page closing sends its last report with sendBeacon.
  app.post(CLIENT_ERROR_PATH, express.text({ limit: "4kb", type: ["text/plain", "application/json"] }), async (req, res) => {
    cors(req, res);
    if (!originAllowed(req.headers.origin)) {
      res.status(403).json({ ok: false });
      return;
    }
    let body: unknown = null;
    try {
      body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    } catch {
      body = null;
    }
    try {
      // Behind the host's proxy every request comes from it: key on the first forwarded address
      // (only a rate-limit key; the server-wide cap still holds if it's made up).
      const forwarded = String(req.headers["x-forwarded-for"] ?? "").split(",")[0]!.trim();
      await recordClientError(body, forwarded || req.ip || "unknown");
    } catch (e) {
      console.warn("insights: couldn't keep a crash report", e);
    }
    // Always the same answer: nothing to learn from probing it.
    res.status(204).end();
  });
}

/** Owner tools: the last fortnight's numbers and the latest crashes. */
export async function readInsights(): Promise<{ days: InsightsDay[]; errors: ClientErrorView[] }> {
  await flushInsights();
  const [days, errors] = await Promise.all([ops().readDays(recentInsightDays(INSIGHT_DAYS)), ops().listErrors(40)]);
  return { days, errors };
}
