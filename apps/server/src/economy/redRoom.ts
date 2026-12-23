// The Red Room's door (packages/shared/src/redRoom.ts): who it opens to, and
// a member's referrals. Pure rules over a Legend's progress; the capital's
// room runs them through the store (rooms/AetheriaRoom.ts).

import { redRoomByReputation, referralsLeft, type ProgressDoc } from "@eternal-nexus/shared";
import type { Outcome } from "./rules";

const clone = (p: ProgressDoc): ProgressDoc => structuredClone(p);

/** The threshold is met: the door opens by reputation. */
export function openByReputation(cur: ProgressDoc, now = Date.now()): Outcome {
  if (!redRoomByReputation(cur)) return { ok: false, error: "Nothing to open." };
  const p = clone(cur);
  p.redRoom = { at: now, by: "reputation" };
  return { ok: true, progress: p, changed: true };
}

/** A member spends one of their referrals. */
export function spendReferral(cur: ProgressDoc): Outcome {
  if (!cur.redRoom) return { ok: false, error: "Only those let in may vouch for anyone." };
  if (referralsLeft(cur) <= 0) return { ok: false, error: "You've vouched for all you may." };
  const p = clone(cur);
  p.redRoomReferrals = (cur.redRoomReferrals ?? 0) + 1;
  return { ok: true, progress: p, changed: true };
}

/** A referral that didn't land (they were already in): the member gets it back. */
export function returnReferral(cur: ProgressDoc): Outcome {
  if (!cur.redRoomReferrals) return { ok: true, progress: cur, changed: false };
  const p = clone(cur);
  if (cur.redRoomReferrals > 1) p.redRoomReferrals = cur.redRoomReferrals - 1;
  else delete p.redRoomReferrals;
  return { ok: true, progress: p, changed: true };
}

/** The door opens to a referred Legend. */
export function openByReferral(cur: ProgressDoc, referrer: { uid: string; name: string }, name: string, now = Date.now()): Outcome {
  if (cur.redRoom) return { ok: false, error: `${name} already knows the way.` };
  const p = clone(cur);
  p.redRoom = { at: now, by: referrer.uid, from: referrer.name };
  return { ok: true, progress: p, changed: true };
}
