// Daily missions on the server: today's three are drawn when a Legend first
// shows up after midnight WAT, progress comes only from what the game rooms
// saw (floors cleared, monsters defeated, purchases…), and the Nexium is paid
// straight into the bank, with a ledger entry, the moment a mission is done.
// The client only shows MissionsState.

import {
  MISSION_MESSAGES,
  applyMissionEvents,
  drawMissions,
  missionView,
  nextWatMidnight,
  watDay,
  type Mission,
  type MissionEvent,
  type MissionsState,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import type { Outcome } from "./economy/rules";
import { getServices } from "./services";
import { socialHub } from "./social/hub";

/** Today's missions (drawn if the day changed) plus these events; pays the rewards of missions finished. */
export function missionRule(uid: string, events: MissionEvent[], now: number, completed: Mission[]) {
  return (current: ProgressDoc): Outcome => {
    const day = watDay(now);
    const fresh = !current.daily || current.daily.day !== day;
    const daily = fresh ? drawMissions(uid, day, current.checkpointFloor) : current.daily!;
    const out = applyMissionEvents(daily, events);
    const moved = out.daily.missions.some((m, i) => m.progress !== daily.missions[i]?.progress);
    if (!fresh && !moved) return { ok: true, progress: current, changed: false };
    const p = structuredClone(current);
    p.daily = out.daily;
    const reward = out.completed.reduce((n, m) => n + m.reward, 0);
    p.nexium += reward;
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
  try {
    const opId = `mission-${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const out = await getServices().store.mutate(uid, opId, missionRule(uid, events, now, completed));
    if (!out.ok) return null;
    const state = missionsState(out.progress, now, completed);
    socialHub().sendTo(uid, MISSION_MESSAGES.state, state);
    return state;
  } catch (e) {
    console.error("mission tracking failed", e);
    return null;
  }
}
