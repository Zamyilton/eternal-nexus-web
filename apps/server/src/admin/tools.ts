// Owner tools (accounts with the `admin` custom claim): jump to a floor,
// grant Nexium, refill HP and mana. The rooms call these after checking the
// claim the server read from the player's sign-in token; every use is
// written to adminLog (server only) with who, what and when. Players
// without the claim get the same answer as for any request that doesn't
// exist, and nothing is logged to the database for them.

import { ADMIN_MESSAGES, NOT_A_REQUEST, REQUEST_ID_PATTERN, type AdminGrantRequest, type AdminResponse } from "@eternal-nexus/shared";
import { adminGrant } from "../economy/rules";
import { getServices, type AdminLogEntry } from "../services";
import { socialHub } from "../social/hub";

export interface AdminActor {
  uid: string;
  name: string;
}

export type AdminAction = keyof typeof ADMIN_MESSAGES;

/** Runs an owner tool if this player is an owner, and logs what happened. Anyone else gets "Unknown request.". */
export async function runAdmin(
  actor: AdminActor | null,
  action: AdminAction,
  details: AdminLogEntry["details"],
  where: string,
  run: () => Promise<AdminResponse> | AdminResponse,
): Promise<AdminResponse> {
  if (!actor || !socialHub().isAdmin(actor.uid)) {
    if (actor) console.warn(`[admin] refused ${action} from non-admin ${actor.uid}`);
    return { ok: false, error: NOT_A_REQUEST };
  }
  let res: AdminResponse;
  try {
    res = await run();
  } catch (e) {
    console.error(`[admin] ${action} failed`, e);
    res = { ok: false, error: "The server couldn't do that. Try again." };
  }
  const entry: AdminLogEntry = {
    uid: actor.uid,
    name: actor.name,
    action,
    details,
    ok: res.ok,
    ...(res.ok ? {} : { error: res.error }),
    where,
    at: Date.now(),
  };
  console.info(
    `[admin] ${new Date(entry.at).toISOString()} ${actor.name} (${actor.uid}) ${action} ${JSON.stringify(details)} at ${where}: ${res.ok ? "ok" : res.error}`,
  );
  try {
    await getServices().store.saveAdminLog(entry);
  } catch (e) {
    // The console line above is the record if the database write fails.
    console.error("[admin] couldn't save the admin log entry", e);
  }
  return res;
}

/** Grant banked Nexium to yourself or a Legend named in the request. */
export async function grantNexium(actor: AdminActor, m: AdminGrantRequest): Promise<AdminResponse> {
  const amount = Number(m?.amount);
  if (typeof m?.requestId !== "string" || !REQUEST_ID_PATTERN.test(m.requestId)) return { ok: false, error: "Bad request." };
  const name = typeof m.to === "string" ? m.to.trim() : "";
  const target = name ? await socialHub().lookup(name) : { uid: actor.uid, name: actor.name };
  if (!target) return { ok: false, error: "There's no Legend by that name." };
  const out = await getServices().store.mutate(target.uid, `admin-${m.requestId}`, (p) => adminGrant(p, amount, actor.uid));
  if (!out.ok) return { ok: false, error: out.error };
  if (target.uid !== actor.uid) socialHub().notice(target.uid, `You received ${amount.toLocaleString()} Nexium.`);
  return {
    ok: true,
    note: `Granted ${amount.toLocaleString()} Nexium to ${target.uid === actor.uid ? "yourself" : target.name}. Balance: ${out.progress.nexium.toLocaleString()}.`,
    ...(target.uid === actor.uid ? { progress: out.progress } : {}),
  };
}

/** The details logged for a grant. */
export function grantDetails(m: AdminGrantRequest): AdminLogEntry["details"] {
  return { amount: Number(m?.amount) || 0, to: typeof m?.to === "string" && m.to.trim() ? m.to.trim().slice(0, 32) : "self" };
}
