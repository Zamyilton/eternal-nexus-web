// Attuning Power Shards into a Special Power's next ability (shared powers.ts).
// Runs inside the store's transaction; the request id is the ledger marker.

import { attuneStep, isPowerId, POWERS, type PowerId, type ProgressDoc } from "@eternal-nexus/shared";
import type { Outcome } from "./rules";

export function attuneRule(power: unknown) {
  return (current: ProgressDoc): Outcome => {
    if (!isPowerId(power)) return { ok: false, error: "There's no such power." };
    const step = attuneStep(current.powers, power);
    if (!step.ok) return step;
    const p = structuredClone(current);
    p.powers ??= {};
    const cur = p.powers[power as PowerId] ?? { shards: 0, unlocked: 0 };
    p.powers[power as PowerId] = { shards: cur.shards - step.cost, unlocked: cur.unlocked + 1 };
    if (!p.skills.includes(step.ability.id)) p.skills.push(step.ability.id);
    // On an arranged skill bar, the new ability takes the first free slot.
    if (p.skillBar && !p.skillBar.includes(step.ability.id)) {
      const at = p.skillBar.indexOf("");
      if (at >= 0) p.skillBar[at] = step.ability.id;
    }
    return {
      ok: true,
      progress: p,
      changed: true,
      entry: { kind: "power", ref: `${POWERS[power as PowerId].id}:${step.ability.id}`, quantity: step.cost, nexium: 0, balanceAfter: p.nexium },
    };
  };
}
