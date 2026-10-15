import {
  CIVIC_QUESTS, civicCooldownLeft, civicQuestOf, civicQuestProgress,
  civicQuestStat, isCivilianId,
  type CivicQuestRequest, type ProgressDoc,
} from "@eternal-nexus/shared";
import { applyXp } from "./growth";
import type { Outcome } from "./rules";

export function civicQuestRule(request: CivicQuestRequest, now: number): (current: ProgressDoc) => Outcome {
  return current => {
    if (!request || !isCivilianId(request.id) ||
        (request.op !== "accept" && request.op !== "claim"))
      return { ok: false, error: "Unknown resident commission." };
    const offer = civicQuestOf(request.id);
    if (!CIVIC_QUESTS[request.id]) return { ok: false, error: "Unknown commission." };
    if (request.op === "accept") {
      if (current.civicQuest) return { ok: false, error: "Finish your current resident commission first." };
      if (civicCooldownLeft(current, request.id, now) > 0)
        return { ok: false, error: "This Denizen has no more paid work for you today." };
      const progress = structuredClone(current);
      progress.civicQuest = {
        id: request.id, startedAt: now,
        baseline: civicQuestStat(current, offer.kind),
      };
      return { ok: true, changed: true, progress };
    }
    if (current.civicQuest?.id !== request.id)
      return { ok: false, error: "You have not accepted this Denizen's job." };
    const state = civicQuestProgress(current);
    if (!state || state.done < state.target)
      return { ok: false, error: `Progress: ${state?.done ?? 0}/${state?.target ?? offer.target}. Finish the assignment first.` };
    const progress = structuredClone(current);
    progress.civicQuestClaims ??= {};
    if (civicCooldownLeft(progress, request.id, now) > 0)
      return { ok: false, error: "This commission was already rewarded." };
    progress.civicQuestClaims[request.id] = now;
    progress.civicQuest = undefined;
    progress.nexium += offer.rewardNexium;
    applyXp(progress, offer.rewardXp);
    return {
      ok: true, progress, changed: true,
      entry: { kind: "mission", ref: `civilian:${offer.id}:${now}`, quantity: 1,
        nexium: offer.rewardNexium, balanceAfter: progress.nexium },
    };
  };
}
