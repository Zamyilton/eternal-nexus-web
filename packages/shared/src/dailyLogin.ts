// Daily sign-in rewards: a seven-day track that repeats. Claimed once per WAT
// day (midnight to midnight, like daily missions), in Aetheria or Terra.
//
// Rules (CLAUDE.md, and kept deliberately kind):
//  - fixed rewards only, shown in full before claiming: no random rewards;
//  - free for everyone; nothing here can be bought;
//  - missing a day only restarts the week at day 1: nothing is taken away,
//    and a Legend back after a week or more gets a welcome-back gift;
//  - Nexium grows with the checkpoint (missionReward), so it stays worth it.
// The game server decides everything. Every number here is a placeholder
// (docs/decisions.md, "Daily sign-in").

import type { ProgressDoc } from "./legend";
import { missionReward, watDay } from "./missions";

export interface LoginReward {
  /** Base Nexium before checkpoint scaling. */
  nexium: number;
  /** Stackables (economy.ts ITEMS or growth/gear.ts MATERIALS), id → count. */
  items: Record<string, number>;
}

/** The week, day 1 to day 7. Potions follow the checkpoint (see loginItems). */
export const LOGIN_TRACK: readonly LoginReward[] = [
  { nexium: 80, items: {} },
  { nexium: 0, items: { "health-potion": 3 } },
  { nexium: 150, items: {} },
  { nexium: 0, items: { "etherite-shard": 4 } },
  { nexium: 220, items: { "mana-potion": 3 } },
  { nexium: 0, items: { "starmetal-ingot": 2 } },
  { nexium: 500, items: { "health-potion": 2, "starmetal-ingot": 2 } },
];

export const LOGIN_RULES = {
  /** Away at least this many days: the claim also pays a welcome-back gift. */
  comebackAfterDays: 7,
  /** The welcome-back gift: this many times the day's base Nexium (at least comebackMin before scaling). */
  comebackMultiplier: 2,
  comebackMin: 150,
} as const;

/** Stored in progress/{uid}.login (server-written). */
export interface LoginState {
  /** WAT day of the last claim. */
  last: string;
  /** Days in a row, counting the last claim. */
  streak: number;
  /** Days ever claimed. */
  total: number;
}

const DAY_MS = 86_400_000;

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

/** Better potions for deeper Legends (the same counts). */
function loginItems(items: Record<string, number>, checkpointFloor: number): Record<string, number> {
  const tier = checkpointFloor >= 50 ? "superior-" : checkpointFloor >= 20 ? "greater-" : "";
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(items)) {
    const key = id === "health-potion" || id === "mana-potion" ? `${tier}${id}` : id;
    out[key] = (out[key] ?? 0) + n;
  }
  return out;
}

export interface LoginStatus {
  /** WAT day this status is for. */
  day: string;
  /** Today's claim is still waiting. */
  canClaim: boolean;
  /** Track day (1–7) today's claim pays, or paid if already claimed. */
  trackDay: number;
  streak: number;
  total: number;
  /** Away long enough that today's claim includes the welcome-back gift. */
  comeback: boolean;
  /** The whole week as it would pay this Legend now (checkpoint-scaled). */
  week: Array<{ nexium: number; items: Record<string, number> }>;
  /** The welcome-back gift's Nexium, when `comeback`. */
  comebackNexium: number;
}

/** Where this Legend stands today. */
export function loginStatus(p: Pick<ProgressDoc, "login" | "checkpointFloor">, now: number): LoginStatus {
  const day = watDay(now);
  const s = p.login;
  const claimed = s?.last === day;
  const gap = s ? daysBetween(s.last, day) : Infinity;
  // Yesterday continues the week; a longer gap starts it again from day 1.
  const streak = claimed ? s!.streak : gap === 1 ? (s?.streak ?? 0) + 1 : 1;
  const trackDay = ((streak - 1) % LOGIN_TRACK.length) + 1;
  const cp = p.checkpointFloor ?? 0;
  const week = LOGIN_TRACK.map((r) => ({ nexium: r.nexium ? missionReward(r.nexium, cp) : 0, items: loginItems(r.items, cp) }));
  const comeback = !claimed && Number.isFinite(gap) && gap >= LOGIN_RULES.comebackAfterDays;
  const base = Math.max(LOGIN_RULES.comebackMin, LOGIN_TRACK[trackDay - 1]!.nexium);
  return {
    day,
    canClaim: !claimed,
    trackDay,
    streak,
    total: s?.total ?? 0,
    comeback,
    week,
    comebackNexium: comeback ? missionReward(base * LOGIN_RULES.comebackMultiplier, cp) : 0,
  };
}

/** Today's claim applied to a copy of the progress, or why it can't be. */
export function claimLogin(
  p: ProgressDoc,
  now: number,
): { ok: true; progress: ProgressDoc; nexium: number; items: Record<string, number>; status: LoginStatus } | { ok: false; error: string } {
  const before = loginStatus(p, now);
  if (!before.canClaim) return { ok: false, error: "You've already claimed today's reward. Come back after midnight (WAT)." };
  const reward = before.week[before.trackDay - 1]!;
  const nexium = reward.nexium + before.comebackNexium;
  const next = structuredClone(p);
  next.nexium += nexium;
  for (const [id, n] of Object.entries(reward.items)) next.inventory[id] = (next.inventory[id] ?? 0) + n;
  next.login = { last: before.day, streak: before.streak, total: before.total + 1 };
  return { ok: true, progress: next, nexium, items: reward.items, status: loginStatus(next, now) };
}

export function normalizeLogin(raw: unknown): LoginState | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.last !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.last)) return undefined;
  const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0);
  return { last: r.last, streak: Math.max(1, int(r.streak)), total: int(r.total) };
}

/* ---------- Messages ---------- */

export const LOGIN_MESSAGES = {
  /** Client → server (room.request): today's status, answered with LoginStatusResponse. */
  get: "login:get",
  /** Client → server (room.request): claim today's reward (LoginClaimRequest → LoginClaimResponse). */
  claim: "login:claim",
} as const;

export type LoginStatusResponse = { ok: true; status: LoginStatus } | { ok: false; error: string };
export interface LoginClaimRequest {
  requestId: string;
}
export type LoginClaimResponse =
  | { ok: true; status: LoginStatus; nexium: number; items: Record<string, number> }
  | { ok: false; error: string };
