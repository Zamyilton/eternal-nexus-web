// Daily sign-in rewards (shared dailyLogin.ts): status and claim, from any room.
// The claim runs inside the store's transaction with the request id as its
// ledger marker, so a retried or doubled request never pays twice; the WAT
// day check inside the rule stops a second claim the same day.

import {
  claimLogin,
  GROWTH_MESSAGES,
  loginStatus,
  REQUEST_ID_PATTERN,
  type LoginClaimRequest,
  type LoginClaimResponse,
  type LoginStatusResponse,
  type ProgressDoc,
  type ProgressMessage,
} from "@eternal-nexus/shared";
import { readOnly, type Outcome } from "./economy/rules";
import { progressListeners } from "./rooms/live";
import { getServices } from "./services";
import { socialHub } from "./social/hub";

export async function dailyLoginStatus(uid: string): Promise<LoginStatusResponse> {
  const out = await getServices().store.mutate(uid, null, readOnly);
  if (!out.ok) return { ok: false, error: out.error };
  return { ok: true, status: loginStatus(out.progress, Date.now()) };
}

/** Today's claim as a store rule. */
export function loginRule(now: number) {
  return (current: ProgressDoc): Outcome => {
    const out = claimLogin(current, now);
    if (!out.ok) return out;
    return {
      ok: true,
      progress: out.progress,
      changed: true,
      entry: { kind: "login", ref: out.status.day, quantity: 1, nexium: out.nexium, balanceAfter: out.progress.nexium },
    };
  };
}

export async function claimDailyLogin(uid: string, m: LoginClaimRequest): Promise<LoginClaimResponse> {
  if (typeof m?.requestId !== "string" || !REQUEST_ID_PATTERN.test(m.requestId)) return { ok: false, error: "Bad request." };
  const now = Date.now();
  const before = await getServices().store.mutate(uid, null, readOnly);
  if (!before.ok) return { ok: false, error: before.error };
  const out = await getServices().store.mutate(uid, `login-${m.requestId}`, loginRule(now));
  if (!out.ok) return { ok: false, error: out.error };
  const status = loginStatus(out.progress, now);
  // What this claim paid (also right for a replayed request: the difference since before).
  const nexium = Math.max(0, out.progress.nexium - before.progress.nexium);
  const items: Record<string, number> = {};
  for (const [id, n] of Object.entries(out.progress.inventory)) {
    const d = n - (before.progress.inventory[id] ?? 0);
    if (d > 0) items[id] = d;
  }
  socialHub().sendTo(uid, GROWTH_MESSAGES.progress, { progress: out.progress } satisfies ProgressMessage);
  for (const listen of progressListeners) listen(uid, out.progress);
  return { ok: true, status, nexium, items };
}
