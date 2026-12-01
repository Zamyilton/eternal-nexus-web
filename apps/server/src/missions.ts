// Daily missions on the server: today's three are drawn when a Legend first
// shows up after midnight WAT, progress comes only from what the game rooms
// saw (floors cleared, monsters defeated, purchases…), and the Nexium is paid
// straight into the bank, with a ledger entry, the moment a mission is done.
// The client only shows MissionsState.

import { questXpNow } from "./world/xpEvents";
import {
  GROWTH_MESSAGES,
  MISSION_MESSAGES,
  MISSION_REROLL_COST,
  REQUEST_ID_PATTERN,
  rerollMission,
  type RerollRequest,
  type RerollResponse,
  missionXp,
  applyMissionEvents,
  drawMissions,
  missionView,
  nextWatMidnight,
  watDay,
  type Mission,
  type MissionEvent,
  type MissionsState,
  type ProgressDoc,
  type ProgressMessage,
} from "@eternal-nexus/shared";
import type { Outcome } from "./economy/rules";
import { applyXp } from "./economy/growth";
import { progressListeners } from "./rooms/live";
import { getServices } from "./services";
import { socialHub } from "./social/hub";

/**
 * Today's missions (drawn if the day changed) plus these events; pays the
 * rewards of missions finished: their Nexium, and quest XP (canon ×1.5).
 * `gained` collects the XP and levels for the caller.
 */
export function missionRule(uid: string, events: MissionEvent[], now: number, completed: Mission[], gained = { xp: 0, levels: 0 }) {
  return (current: ProgressDoc): Outcome => {
    // Firestore may retry this callback: report only the final invocation's effects.
    completed.length = 0;
    gained.xp = 0;
    gained.levels = 0;
    const day = watDay(now);
    const fresh = !current.daily || current.daily.day !== day;
    const daily = fresh ? drawMissions(uid, day, current.checkpointFloor) : current.daily!;
    const out = applyMissionEvents(daily, events);
    const moved = out.daily.missions.some((m, i) => m.progress !== daily.missions[i]?.progress);
    // The leaderboards' counts ride along (leaderboards.ts): monsters slain, dragons felled.
    const kills = events.reduce((n, e) => n + (e.kind === "kill" ? Math.max(0, Math.floor(e.count)) : 0), 0);
    const dragons = events.filter((e) => e.kind === "dragonSlain").length;
    if (!fresh && !moved && !kills && !dragons) return { ok: true, progress: current, changed: false };
    const p = structuredClone(current);
    p.daily = out.daily;
    if (kills || dragons) {
      const r = { ...p.records };
      if (kills) r.kills = (r.kills ?? 0) + kills;
      if (dragons) {
        r.dragons = (r.dragons ?? 0) + dragons;
        r.dragonAt = now;
      }
      p.records = r;
    }
    const reward = out.completed.reduce((n, m) => n + m.reward, 0);
    p.nexium += reward;
    for (let i = 0; i < out.completed.length; i++) {
      // Festivals and Surges boost quest XP (xpEvents.ts).
      const xp = Math.round(missionXp(p.level) * questXpNow(now));
      gained.xp += xp;
      gained.levels += applyXp(p, xp);
    }
    completed.push(...out.completed);
    return {
      ok: true,
      progress: p,
      changed: true,
      ...(reward > 0
        ? {
            entry: {
              kind: "mission" as const,
              ref: `${day}:${out.completed.map((m) => m.id).join(",")}`,
              quantity: out.completed.length,
              nexium: reward,
              balanceAfter: p.nexium,
            },
          }
        : {}),
    };
  };
}

export function missionsState(p: ProgressDoc, now: number, completed: Mission[] = []): MissionsState {
  const day = watDay(now);
  const missions = p.daily?.day === day ? p.daily.missions : [];
  return {
    day,
    resetsAt: nextWatMidnight(now),
    missions: missions.map(missionView),
    ...(completed.length ? { completed: completed.map(missionView) } : {}),
  };
}

/**
 * Records what a Legend did and sends them their missions (with any just
 * finished). Called by the rooms; with no events it just makes sure today's
 * missions exist. Never throws: a failed save is logged and the events lost.
 */
export async function trackMissions(uid: string, events: MissionEvent[]): Promise<MissionsState | null> {
  const now = Date.now();
  const completed: Mission[] = [];
  const gained = { xp: 0, levels: 0 };
  try {
    const opId = `mission-${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const out = await getServices().store.mutate(uid, opId, missionRule(uid, events, now, completed, gained));
    if (!out.ok) return null;
    const state = missionsState(out.progress, now, completed);
    socialHub().sendTo(uid, MISSION_MESSAGES.state, state);
    if (gained.xp > 0) {
      socialHub().sendTo(uid, GROWTH_MESSAGES.progress, {
        progress: out.progress,
        xp: gained.xp,
        ...(gained.levels ? { levelsGained: gained.levels } : {}),
      } satisfies ProgressMessage);
      for (const listen of progressListeners) listen(uid, out.progress);
    }
    return state;
  } catch (e) {
    console.error("mission tracking failed", e);
    return null;
  }
}

/** Swaps one of today's missions for Nexium (once per mission per day). Runs inside the store's transaction. */
export function rerollRule(uid: string, missionId: string, now: number) {
  return (current: ProgressDoc): Outcome => {
    const day = watDay(now);
    if (current.daily?.day !== day) return { ok: false, error: "Today's missions have changed. Open them again." };
    if (current.nexium < MISSION_REROLL_COST) return { ok: false, error: `Swapping a mission costs ${MISSION_REROLL_COST} Nexium.` };
    const out = rerollMission(uid, current.daily, missionId, current.checkpointFloor);
    if (!out.ok) return out;
    const p = structuredClone(current);
    p.daily = out.daily;
    p.nexium -= MISSION_REROLL_COST;
    return {
      ok: true,
      progress: p,
      changed: true,
      entry: { kind: "reroll", ref: `${day}:${missionId}`, quantity: 1, nexium: -MISSION_REROLL_COST, balanceAfter: p.nexium },
    };
  };
}

/** The reroll request from either room: charge, swap, and send the Legend their new missions and balance. */
export async function rerollDailyMission(uid: string, m: RerollRequest): Promise<RerollResponse> {
  if (typeof m?.missionId !== "string" || m.missionId.length > 8 || typeof m.requestId !== "string" || !REQUEST_ID_PATTERN.test(m.requestId))
    return { ok: false, error: "Bad request." };
  const now = Date.now();
  const out = await getServices().store.mutate(uid, `reroll-${m.requestId}`, rerollRule(uid, m.missionId, now));
  if (!out.ok) return { ok: false, error: out.error };
  const state = missionsState(out.progress, now);
  socialHub().sendTo(uid, MISSION_MESSAGES.state, state);
  socialHub().sendTo(uid, GROWTH_MESSAGES.progress, { progress: out.progress } satisfies ProgressMessage);
  for (const listen of progressListeners) listen(uid, out.progress);
  return { ok: true, state };
}
