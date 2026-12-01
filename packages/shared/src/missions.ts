// Daily missions: three per Legend each day, drawn from a pool, reset at
// midnight Nigerian time (WAT, UTC+1, no daylight saving). The game server
// tracks progress and pays the Nexium; clients only show it. Canon has no
// daily missions: everything here, rewards included, is a placeholder
// (docs/decisions.md).

import { BANDS } from "./dungeon/floors";
import type { CanonMonsterType } from "./dungeon/monsters";

export type MissionKind =
  | "clearFloors"
  | "partyFloors"
  | "defeatBoss"
  | "defeatType"
  | "openChests"
  | "purchase"
  /** The wilds (wilds/zones.ts): defeat creatures there, reach the Open Plains, put down the restless dead. */
  | "wildsHunt"
  | "wildsVenture"
  | "wildsUndead";

/** One of today's missions, as saved in progress/{uid}.daily (the spec is saved too, so changing the pool never changes a day in progress). */
export interface Mission {
  /** Unique within the day, e.g. "m1". */
  id: string;
  kind: MissionKind;
  target: number;
  /** Nexium paid (to the bank) when it's done. */
  reward: number;
  /** defeatType: which kind of monster. */
  type?: CanonMonsterType;
  progress: number;
  done: boolean;
  /** Swapped for Nexium today (economy.ts MISSION_REROLL_COST): once per mission per day. */
  rerolled?: boolean;
}

export interface DailyMissions {
  /** WAT date, YYYY-MM-DD. */
  day: string;
  missions: Mission[];
}

/** How many missions a Legend gets each day. */
export const MISSIONS_PER_DAY = 3;

/** WAT is UTC+1 all year. */
const WAT_OFFSET_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Today's date in Nigeria (WAT), YYYY-MM-DD. */
export function watDay(now: number): string {
  return new Date(now + WAT_OFFSET_MS).toISOString().slice(0, 10);
}

/** When today's missions end: the next midnight WAT, epoch ms. */
export function nextWatMidnight(now: number): number {
  return (Math.floor((now + WAT_OFFSET_MS) / DAY_MS) + 1) * DAY_MS - WAT_OFFSET_MS;
}

interface Template {
  kind: MissionKind;
  target: number;
  reward: number;
}

/** The pool (placeholders; docs/decisions.md). A full day pays 150–330 Nexium, about half a floors 1–10 run. */
export const MISSION_POOL: readonly Template[] = [
  { kind: "clearFloors", target: 3, reward: 60 },
  { kind: "clearFloors", target: 6, reward: 100 },
  { kind: "partyFloors", target: 2, reward: 80 },
  { kind: "defeatBoss", target: 1, reward: 120 },
  { kind: "defeatType", target: 20, reward: 70 },
  { kind: "defeatType", target: 40, reward: 110 },
  { kind: "openChests", target: 3, reward: 50 },
  { kind: "purchase", target: 1, reward: 30 },
  { kind: "wildsHunt", target: 15, reward: 60 },
  { kind: "wildsHunt", target: 30, reward: 100 },
  { kind: "wildsVenture", target: 1, reward: 60 },
  { kind: "wildsUndead", target: 8, reward: 90 },
];

/** Kinds of monster a Legend can meet from floor 1 to ten floors past their checkpoint. */
export function reachableMonsterTypes(checkpointFloor: number): CanonMonsterType[] {
  const deepest = Math.max(10, checkpointFloor + 10);
  const types = new Set<CanonMonsterType>();
  for (const b of BANDS) if (b.from <= deepest) for (const t of b.canonTypes) types.add(t);
  return [...types];
}

function seeded(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  let s = h >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Mission rewards grow with the Legend's checkpoint so they stay worth doing
 * deep in Terra (a floor-90 Legend earns thousands a floor): x1 before floor 10,
 * then +0.75 for every ten floors (x7.75 at floor 90). Rounded to 10.
 */
export function missionReward(base: number, checkpointFloor: number): number {
  const tens = Math.max(0, Math.floor(checkpointFloor / 10));
  return Math.round((base * (1 + 0.75 * tens)) / 10) * 10;
}

/** Today's three missions for this Legend: the same draw every time for the same account and day. */
export function drawMissions(uid: string, day: string, checkpointFloor: number): DailyMissions {
  const rand = seeded(`${uid}|${day}`);
  const order = MISSION_POOL.map((t) => ({ t, k: rand() })).sort((a, b) => a.k - b.k);
  const picked: Template[] = [];
  for (const { t } of order) {
    if (picked.length >= MISSIONS_PER_DAY) break;
    if (picked.some((p) => p.kind === t.kind)) continue;
    picked.push(t);
  }
  const types = reachableMonsterTypes(checkpointFloor);
  return {
    day,
    missions: picked.map((t, i) => ({
      id: `m${i + 1}`,
      kind: t.kind,
      target: t.target,
      reward: missionReward(t.reward, checkpointFloor),
      ...(t.kind === "defeatType" ? { type: types[Math.floor(rand() * types.length)] ?? "Spirits" } : {}),
      progress: 0,
      done: false,
    })),
  };
}

/**
 * Swaps one of today's missions for another from the pool: not done, not
 * swapped before today, and never a kind already in today's list (so the
 * three stay different). Seeded by account, day and mission, so asking again
 * can't fish for a better draw. Progress starts again from zero.
 */
export function rerollMission(
  uid: string,
  daily: DailyMissions,
  missionId: string,
  checkpointFloor: number,
): { ok: true; daily: DailyMissions; mission: Mission } | { ok: false; error: string } {
  const i = daily.missions.findIndex((m) => m.id === missionId);
  const old = daily.missions[i];
  if (!old) return { ok: false, error: "That mission isn't one of today's." };
  if (old.done) return { ok: false, error: "That mission is already done." };
  if (old.rerolled) return { ok: false, error: "You've already swapped that mission today." };
  const others = new Set(daily.missions.filter((m) => m.id !== missionId).map((m) => m.kind));
  const choices = MISSION_POOL.filter((t) => !others.has(t.kind) && !(t.kind === old.kind && t.target === old.target));
  if (!choices.length) return { ok: false, error: "There's no other mission to swap it for today." };
  const rand = seeded(`${uid}|${daily.day}|${missionId}|reroll`);
  const t = choices[Math.floor(rand() * choices.length)]!;
  const types = reachableMonsterTypes(checkpointFloor).filter((x) => !(t.kind === old.kind && x === old.type));
  const mission: Mission = {
    id: old.id,
    kind: t.kind,
    target: t.target,
    reward: missionReward(t.reward, checkpointFloor),
    ...(t.kind === "defeatType" ? { type: types[Math.floor(rand() * types.length)] ?? "Spirits" } : {}),
    progress: 0,
    done: false,
    rerolled: true,
  };
  const missions = daily.missions.map((m) => ({ ...m }));
  missions[i] = mission;
  return { ok: true, daily: { day: daily.day, missions }, mission };
}

/** Something a Legend did that missions count (sent by the game server only). */
export type MissionEvent =
  | { kind: "floorCleared"; party: boolean }
  | { kind: "bossDefeated" }
  | { kind: "kill"; type: CanonMonsterType; count: number }
  | { kind: "chest"; count: number }
  | { kind: "purchase" }
  /** A creature of the wilds defeated (also counts as a `kill` of its type). */
  | { kind: "wildKill"; type: CanonMonsterType; level: number }
  /** Arrived in a zone of the wilds. */
  | { kind: "zoneEntered"; zone: "forest" | "plains" | "arcadia" }
  /** Stood in the fight when the dragon fell (the dragon slayers' board; no mission counts it yet). */
  | { kind: "dragonSlain" };

function counts(m: Mission, e: MissionEvent): number {
  switch (m.kind) {
    case "clearFloors":
      return e.kind === "floorCleared" ? 1 : 0;
    case "partyFloors":
      return e.kind === "floorCleared" && e.party ? 1 : 0;
    case "defeatBoss":
      return e.kind === "bossDefeated" ? 1 : 0;
    case "defeatType":
      return e.kind === "kill" && e.type === m.type ? e.count : 0;
    case "openChests":
      return e.kind === "chest" ? e.count : 0;
    case "purchase":
      return e.kind === "purchase" ? 1 : 0;
    case "wildsHunt":
      return e.kind === "wildKill" ? 1 : 0;
    case "wildsVenture":
      return e.kind === "zoneEntered" && (e.zone === "plains" || e.zone === "arcadia") ? 1 : 0;
    case "wildsUndead":
      return e.kind === "wildKill" && (e.type === "Undead" || e.type === "Spirits") ? 1 : 0;
  }
}

/** Adds events to today's missions. Returns the new state and the missions these events finished. */
export function applyMissionEvents(daily: DailyMissions, events: MissionEvent[]): { daily: DailyMissions; completed: Mission[] } {
  const next: DailyMissions = { day: daily.day, missions: daily.missions.map((m) => ({ ...m })) };
  const completed: Mission[] = [];
  for (const m of next.missions) {
    if (m.done) continue;
    for (const e of events) m.progress = Math.min(m.target, m.progress + counts(m, e));
    if (m.progress >= m.target) {
      m.done = true;
      completed.push(m);
    }
  }
  return { daily: next, completed };
}

export function missionLabel(m: Pick<Mission, "kind" | "target" | "type">): string {
  switch (m.kind) {
    case "clearFloors":
      return m.target === 1 ? "Clear a floor in Terra" : `Clear ${m.target} floors in Terra`;
    case "partyFloors":
      return m.target === 1 ? "Clear a floor with a party" : `Clear ${m.target} floors with a party`;
    case "defeatBoss":
      return m.target === 1 ? "Defeat a floor guardian" : `Defeat ${m.target} floor guardians`;
    case "defeatType":
      return `Defeat ${m.target} ${m.type ?? "monsters"}`;
    case "openChests":
      return m.target === 1 ? "Open a chest in Terra" : `Open ${m.target} chests in Terra`;
    case "purchase":
      return "Buy from a trainer or the market";
    case "wildsHunt":
      return `Defeat ${m.target} creatures in the wilds`;
    case "wildsVenture":
      return "Reach the Open Plains";
    case "wildsUndead":
      return `Put down ${m.target} of the restless dead in the wilds`;
  }
}

const KINDS: readonly MissionKind[] = [
  "clearFloors",
  "partyFloors",
  "defeatBoss",
  "defeatType",
  "openChests",
  "purchase",
  "wildsHunt",
  "wildsVenture",
  "wildsUndead",
];
const TYPES: readonly CanonMonsterType[] = ["Undead", "Spirits", "Constructs", "Elementals", "Monstrosities", "Giants", "Demons", "Beasts", "Dragons"];

/** Reads progress/{uid}.daily, dropping anything malformed. */
export function normalizeDaily(raw: unknown): DailyMissions | undefined {
  const d = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!d || typeof d.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d.day) || !Array.isArray(d.missions)) return undefined;
  const missions: Mission[] = [];
  for (const r of d.missions.slice(0, MISSIONS_PER_DAY)) {
    const m = r && typeof r === "object" ? (r as Record<string, unknown>) : {};
    const kind = KINDS.find((k) => k === m.kind);
    const num = (v: unknown, min: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.floor(v)) : min);
    if (!kind || typeof m.id !== "string") continue;
    const target = num(m.target, 1);
    const type = TYPES.find((t) => t === m.type);
    missions.push({
      id: m.id.slice(0, 8),
      kind,
      target,
      reward: num(m.reward, 0),
      ...(type ? { type } : {}),
      progress: Math.min(target, num(m.progress, 0)),
      done: m.done === true,
      ...(m.rerolled === true ? { rerolled: true } : {}),
    });
  }
  return { day: d.day, missions };
}

/* ---------- Messages ---------- */

export interface MissionView {
  id: string;
  label: string;
  progress: number;
  target: number;
  reward: number;
  done: boolean;
  /** Already swapped today (can't be swapped again). */
  rerolled: boolean;
}

/** Server → client: today's missions (on join, on request, and whenever they change). */
export interface MissionsState {
  day: string;
  /** Next reset (midnight WAT), epoch ms. */
  resetsAt: number;
  missions: MissionView[];
  /** Missions this update finished (for the "mission complete" note). */
  completed?: MissionView[];
}

export const MISSION_MESSAGES = {
  /** Server → client. */
  state: "missions:state",
  /** Client → server (room.request): today's missions, answered with MissionsState. */
  get: "missions:get",
  /** Client → server (room.request): swap a mission for Nexium (RerollRequest → RerollResponse). */
  reroll: "missions:reroll",
} as const;

export interface RerollRequest {
  missionId: string;
  requestId: string;
}
export type RerollResponse = { ok: true; state: MissionsState } | { ok: false; error: string };

export function missionView(m: Mission): MissionView {
  return { id: m.id, label: missionLabel(m), progress: m.progress, target: m.target, reward: m.reward, done: m.done, rerolled: m.rerolled === true };
}
