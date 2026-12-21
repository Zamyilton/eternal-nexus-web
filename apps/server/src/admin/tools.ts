// Owner tools (accounts with the `admin` custom claim): jump to a floor,
// grant Nexium, refill HP and mana. The rooms call these after checking the
// claim the server read from the player's sign-in token; every use is
// written to adminLog (server only) with who, what and when. Players
// without the claim get the same answer as for any request that doesn't
// exist, and nothing is logged to the database for them.

import {
  ADMIN_KIT_MAX_LEVEL,
  ADMIN_MESSAGES,
  GEAR,
  type AdminGrimoireRequest,
  type ProgressDoc,
  type ClassId as GrimoireClass,
  CLASSES,
  GROWTH_MESSAGES,
  NEXIUM_MESSAGES,
  NOT_A_REQUEST,
  REQUEST_ID_PATTERN,
  isClassId,
  type AdminClassChangeRequest,
  type AdminKitRequest,
  type AdminRankRequest,
  type ProgressMessage,
  getMartialRank,
  type ClassChangedMessage,
  type ClassId,
  type AdminGrantRequest,
  type AdminResponse,
  type AdminReverseRequest,
  type AdminSkyRequest,
  SKY_PHASES,
  SKY_ZONES,
  WEATHER_LOOK,
  WEATHERS,
  type AdminTransfersRequest,
  type AdminTransfersResponse,
  type AdminInsightsResponse,
} from "@eternal-nexus/shared";
import { readInsights } from "../insights";
import { adminGrant } from "../economy/rules";
import { changeClassRule, testKitRule, type ClassChangeSummary } from "../economy/growth";
import { classChangeListeners, progressListeners } from "../rooms/live";
import { adminRankRule, type RankChangeSummary } from "../economy/ranks";
import { reverseRule, transferView } from "../economy/transfers";
import type { Client, Room } from "@colyseus/core";
import { getServices, type AdminLogEntry } from "../services";
import { socialHub } from "../social/hub";
import { sky } from "../world/sky";
import { allowAdmin } from "../security/limits";

export interface AdminActor {
  uid: string;
  name: string;
  token: string;
}

export type AdminAction = keyof typeof ADMIN_MESSAGES;

/** Runs an owner tool if this player is an owner, and logs what happened. Anyone else gets "Unknown request.". */
export async function runAdmin<R extends { ok: true } | { ok: false; error: string } = AdminResponse>(
  actor: AdminActor | null,
  action: AdminAction,
  details: AdminLogEntry["details"],
  where: string,
  run: () => Promise<R> | R,
): Promise<R | { ok: false; error: string }> {
  let authorized = false;
  if (actor && allowAdmin(actor.uid)) {
    try {
      const user = await getServices().verifyToken(actor.token);
      authorized = user.uid === actor.uid && user.adult && user.admin;
    } catch { /* fail closed */ }
  }
  if (!authorized || !actor) {
    if (actor) console.warn(`[admin] refused ${action} from non-admin ${actor.uid}`);
    return { ok: false, error: NOT_A_REQUEST };
  }
  let res: R | { ok: false; error: string };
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

/** Any Legend's transfer history, from their side (by name, online or not). */
export async function transfersOf(name: unknown): Promise<AdminTransfersResponse> {
  const who = typeof name === "string" && name.trim() ? await socialHub().lookup(name.trim()) : null;
  if (!who) return { ok: false, error: "There's no Legend by that name." };
  const list = await getServices().store.loadTransfers(who.uid, 100);
  return { ok: true, name: who.name, transfers: list.map((t) => transferView(t, who.uid)) };
}

/** Undoes a transfer: the receiver returns what they still have of it, the sender gets that back (and the tax if all of it came back). */
export async function reverseTransfer(actor: AdminActor, id: unknown): Promise<AdminResponse> {
  if (typeof id !== "string" || !/^tr-[0-9a-f]{8,64}$/.test(id)) return { ok: false, error: "That isn't a transfer id." };
  const out = await getServices().store.reverseTransfer(id, actor.uid, reverseRule);
  if (!out.ok) return out;
  const hub = socialHub();
  const r = out.record.reversed!;
  hub.sendTo(out.record.from, NEXIUM_MESSAGES.progress, { progress: out.from });
  hub.sendTo(out.record.to, NEXIUM_MESSAGES.progress, { progress: out.to });
  hub.notice(out.record.from, `A transfer to ${out.record.toName} was reversed: ${r.refunded.toLocaleString()} Nexium returned to you.`);
  hub.notice(out.record.to, `A transfer from ${out.record.fromName} was reversed: ${r.recovered.toLocaleString()} Nexium taken back.`);
  const short = out.record.received - r.recovered;
  return {
    ok: true,
    note: `Reversed: ${r.recovered.toLocaleString()} taken back from ${out.record.toName}, ${r.refunded.toLocaleString()} returned to ${out.record.fromName}.${short > 0 ? ` ${short.toLocaleString()} had already been spent.` : ""}`,
  };
}

/** What a class change did, in plain words (the owner's note and the Legend's notice). */
function describeChange(name: string, to: ClassId, s: ClassChangeSummary): string {
  const parts = [`${name} is now a ${CLASSES[to].name}.`];
  if (s.skillsRemoved.length)
    parts.push(`Skills removed: ${s.skillsRemoved.join(", ")} (${s.skillRefund.toLocaleString()} Nexium refunded).`);
  if (s.gearConverted.length) parts.push(`Weapons converted: ${s.gearConverted.map((g) => `${g.from} → ${g.to}`).join(", ")}.`);
  if (s.gearRefunded.length)
    parts.push(`Refunded instead: ${s.gearRefunded.map((g) => `${g.name} (${g.nexium.toLocaleString()} Nexium)`).join(", ")}.`);
  parts.push(s.pointsReleased > 0 ? `${s.pointsReleased} stat points released to place again, free.` : "No stat points had been placed.");
  if (s.pathCleared.length) parts.push(`Path undone: ${s.pathCleared.join(" · ")}.`);
  parts.push(s.pathSet.length ? `New path: ${s.pathSet.join(" · ")}.` : "Their rank stays; they choose a new path at their trainer.");
  return parts.join(" ");
}

/**
 * Owner tool: sets a Legend's Martial Arts rank (by name, online or not).
 * Going down undoes the path and skills the lower rank can't hold, each
 * skill refunded in full; the trial cooldown is cleared.
 */
export async function setRank(m: AdminRankRequest): Promise<AdminResponse> {
  if (typeof m?.requestId !== "string" || !REQUEST_ID_PATTERN.test(m.requestId)) return { ok: false, error: "Bad request." };
  const name = typeof m.name === "string" ? m.name.trim() : "";
  const target = name ? await socialHub().lookup(name) : null;
  if (!target) return { ok: false, error: "There's no Legend by that name." };
  const legend = await getServices().store.loadLegend(target.uid);
  if (!legend) return { ok: false, error: "There's no Legend by that name." };
  let summary: RankChangeSummary | undefined;
  const out = await getServices().store.mutate(target.uid, `rank-${m.requestId}`, (p) => {
    const r = adminRankRule(p, legend.classId, m.tier, "owner");
    if (r.ok) summary = r.summary;
    return r;
  });
  if (!out.ok) return { ok: false, error: out.error };
  if (!summary) return { ok: true, note: "Done before (this request was already made)." };
  for (const listen of progressListeners) listen(target.uid, out.progress);
  socialHub().sendTo(target.uid, GROWTH_MESSAGES.progress, { progress: out.progress } satisfies ProgressMessage);
  const parts = [`${target.name}: ${getMartialRank(summary.from)!.name} → ${getMartialRank(summary.to)!.name}.`];
  if (summary.pathCleared.length) parts.push(`Path undone: ${summary.pathCleared.join(" · ")}.`);
  if (summary.skillsRemoved.length)
    parts.push(`Skills removed: ${summary.skillsRemoved.join(", ")} (${summary.skillRefund.toLocaleString()} Nexium refunded).`);
  return { ok: true, note: parts.join(" ") };
}

export function rankDetails(m: AdminRankRequest): AdminLogEntry["details"] {
  return { name: String(m?.name ?? "").slice(0, 32), tier: Number(m?.tier) || 0 };
}

/**
 * Owner tool: moves a Legend (by name, online or not) to another class. The
 * class, refunds, converted weapons and released points are saved together in
 * one transaction; name, look, Nexium, level, checkpoints and friends stay.
 * Refused while they're inside Terra (their fight is built on their class).
 */
export async function changeClass(m: AdminClassChangeRequest): Promise<AdminResponse> {
  if (typeof m?.requestId !== "string" || !REQUEST_ID_PATTERN.test(m.requestId)) return { ok: false, error: "Bad request." };
  if (!isClassId(m.classId)) return { ok: false, error: "Pick Swordsman, Mage or Merchant." };
  const name = typeof m.name === "string" ? m.name.trim() : "";
  const target = name ? await socialHub().lookup(name) : null;
  if (!target) return { ok: false, error: "There's no Legend by that name." };
  if (socialHub().where(target.uid)?.room === "terra")
    return { ok: false, error: `${target.name} is in Terra right now. Try again when they're back in Aetheria.` };
  const to = m.classId;
  let summary: ClassChangeSummary | undefined;
  const out = await getServices().store.changeClass(target.uid, `class-${m.requestId}`, to, (p, from) => {
    const r = changeClassRule(p, from, to, {
      ...(typeof m.subclass === "string" && m.subclass ? { subclass: m.subclass } : {}),
      ...(typeof m.branch === "string" && m.branch ? { branch: m.branch } : {}),
    });
    if (r.ok) summary = r.summary;
    return r;
  });
  if (!out.ok) return { ok: false, error: out.error };
  if (!summary) return { ok: true, note: `${target.name} is already a ${CLASSES[to].name} (this request was done before).` };
  const note = describeChange(target.name, to, summary);
  socialHub().update(target.uid, { classId: to });
  for (const listen of classChangeListeners) listen(target.uid, to, out.progress);
  socialHub().sendTo(target.uid, GROWTH_MESSAGES.classChanged, { classId: to, progress: out.progress, note } satisfies ClassChangedMessage);
  return { ok: true, note };
}

export function classChangeDetails(m: AdminClassChangeRequest): AdminLogEntry["details"] {
  return {
    name: String(m?.name ?? "").slice(0, 32),
    classId: String(m?.classId ?? "").slice(0, 16),
    ...(m?.subclass ? { subclass: String(m.subclass).slice(0, 24) } : {}),
    ...(m?.branch ? { branch: String(m.branch).slice(0, 24) } : {}),
  };
}

/** Owner tool: makes yourself the typical Legend of a level, for balance spot checks. */
export async function testKit(actor: AdminActor, classId: ClassId, m: AdminKitRequest): Promise<AdminResponse> {
  const level = Number(m?.level);
  if (typeof m?.requestId !== "string" || !REQUEST_ID_PATTERN.test(m.requestId)) return { ok: false, error: "Bad request." };
  if (!Number.isInteger(level) || level < 1 || level > ADMIN_KIT_MAX_LEVEL)
    return { ok: false, error: `Pick a level from 1 to ${ADMIN_KIT_MAX_LEVEL}.` };
  const out = await getServices().store.mutate(actor.uid, `kit-${m.requestId}`, (p) => testKitRule(p, classId, level));
  if (!out.ok) return { ok: false, error: out.error };
  return {
    ok: true,
    note: `You're now a typical level ${level} ${CLASSES[classId].name}, with that level's points placed and gear equipped.`,
    progress: out.progress,
  };
}

/** Pure atomic owner operation. Bound means account-bound, not eternally
 * unremovable. Never alter another slot or accidentally grant tradeable
 * legendary equipment when the requested action was a bind. */
export function ownerGrimoireRule(
  current: ProgressDoc, classId: GrimoireClass, action: AdminGrimoireRequest["action"], gearId?: string,
): { ok: true; progress: ProgressDoc; changed: boolean } | { ok: false; error: string } {
  if (action !== "grant" && action !== "bind" && action !== "unbind") return { ok: false, error: "Unknown grimoire action." };
  const p = structuredClone(current);
  if (action === "grant") {
    if (classId !== "mage") return { ok: false, error: "Legend must be a Mage to receive an Eternal Grimoire." };
    if (p.gear.some((g) => g.base === "grimoire-eternal"))
      return { ok: false, error: "This Mage already possesses an Eternal Grimoire." };
    let id = `g${p.gearSeq++}`;
    while (p.gear.some((g) => g.id === id)) id = `g${p.gearSeq++}`;
    p.gear.push({ id, base: "grimoire-eternal", rarity: "legendary", plus: 0, bound: true });
    return { ok: true, progress: p, changed: true };
  }
  const owned = p.gear.filter((g) => (g.base === "grimoire-nexus" || g.base === "grimoire-eternal"));
  const item = gearId ? owned.find((g) => g.id === gearId) : owned.length === 1 ? owned[0] : undefined;
  if (!item) return { ok: false, error: owned.length > 1 && !gearId ? "Multiple grimoires found; provide the item ID." : "That Legend doesn't own the specified grimoire." };
  if (action === "bind") {
    if (item.bound) return { ok: true, progress: current, changed: false };
    item.bound = true;
  } else {
    if (!item.bound) return { ok: true, progress: current, changed: false };
    delete item.bound;
    // Removing a bind never resets the one-off Thalorin purchase history.
    if (item.base === "grimoire-nexus") p.grimoirePurchased = true;
  }
  return { ok: true, progress: p, changed: true };
}

/** Admin authority comes from runAdmin; no player can invoke this directly. */
export async function manageGrimoire(m: AdminGrimoireRequest): Promise<AdminResponse> {
  if (!m || typeof m.requestId !== "string" || !REQUEST_ID_PATTERN.test(m.requestId)) return { ok: false, error: "Bad request." };
  if (typeof m.name !== "string" || !m.name.trim() || m.name.trim().length > 32)
    return { ok: false, error: "Enter a Legend's name." };
  if (m.action !== "grant" && m.action !== "bind" && m.action !== "unbind")
    return { ok: false, error: "Unknown grimoire action." };
  if (m.gearId !== undefined && (typeof m.gearId !== "string" || m.gearId.length > 80))
    return { ok: false, error: "Invalid gear instance ID." };
  const target = await socialHub().lookup(m.name.trim());
  if (!target) return { ok: false, error: "There's no Legend by that name." };
  if (socialHub().where(target.uid)?.room === "terra")
    return { ok: false, error: "Wait until that Legend leaves Terra; gear cannot change during a run." };
  const legend = await getServices().store.loadLegend(target.uid);
  if (!legend) return { ok: false, error: "There's no Legend by that name." };
  const out = await getServices().store.mutate(target.uid, `admin-grimoire-${m.requestId}`, (p) =>
    ownerGrimoireRule(p, legend.classId, m.action, m.gearId));
  if (!out.ok) return { ok: false, error: out.error };
  if (!out.duplicate) {
    for (const listener of progressListeners) listener(target.uid, out.progress);
    socialHub().sendTo(target.uid, GROWTH_MESSAGES.progress, { progress: out.progress } satisfies ProgressMessage);
    socialHub().notice(target.uid, m.action === "grant"
      ? "An Eternal Grimoire has been bound to your Legend by an administrator."
      : `An administrator has ${m.action === "bind" ? "bound" : "unbound"} your grimoire.`);
  }
  return { ok: true, note: `${target.name}: grimoire ${m.action === "grant" ? "granted and bound" : m.action === "bind" ? "bound" : "unbound"}.` };
}

/** Owner tools that work the same in every room: transfer history and reversals. */
export function registerAdminAccountHandlers(room: Room, actorOf: (client: Client) => AdminActor | null, where: () => string) {
  room.onMessage(ADMIN_MESSAGES.insights, (client) =>
    runAdmin<AdminInsightsResponse>(actorOf(client), "insights", {}, where(), async () => ({ ok: true, ...(await readInsights()) })),
  );
  room.onMessage(ADMIN_MESSAGES.grimoire, (client, m: AdminGrimoireRequest) =>
    runAdmin(actorOf(client), "grimoire", {
      name: String(m?.name ?? "").slice(0, 32),
      action: String(m?.action ?? "").slice(0, 12),
      gearId: String(m?.gearId ?? "").slice(0, 80),
    }, where(), () => manageGrimoire(m)),
  );
  room.onMessage(ADMIN_MESSAGES.transfers, (client, m: AdminTransfersRequest) =>
    runAdmin<AdminTransfersResponse>(actorOf(client), "transfers", { name: String(m?.name ?? "").slice(0, 32) }, where(), () =>
      transfersOf(m?.name),
    ),
  );
  room.onMessage(ADMIN_MESSAGES.classChange, (client, m: AdminClassChangeRequest) =>
    runAdmin(actorOf(client), "classChange", classChangeDetails(m), where(), () => changeClass(m)),
  );
  room.onMessage(ADMIN_MESSAGES.rank, (client, m: AdminRankRequest) =>
    runAdmin(actorOf(client), "rank", rankDetails(m), where(), () => setRank(m)),
  );
  room.onMessage(ADMIN_MESSAGES.sky, (client, m: AdminSkyRequest) =>
    runAdmin(actorOf(client), "sky", skyDetails(m), where(), () => changeSky(m)),
  );
  room.onMessage(ADMIN_MESSAGES.reverse, (client, m: AdminReverseRequest) => {
    const actor = actorOf(client);
    return runAdmin(actor, "reverse", { transferId: String(m?.transferId ?? "").slice(0, 64) }, where(), () =>
      reverseTransfer(actor!, m?.transferId),
    );
  });
}

/* ---------- The sky (testing day, night and every weather) ---------- */

function skyDetails(m: AdminSkyRequest | undefined) {
  return {
    zone: String(m?.zone ?? "").slice(0, 16),
    ...(m?.weather ? { weather: String(m.weather).slice(0, 16) } : {}),
    ...(m?.phase ? { phase: String(m.phase).slice(0, 8) } : {}),
  };
}

/** Changes a zone's weather now, or moves everyone's clock to the start of dawn, day, dusk or night. */
export function changeSky(m: AdminSkyRequest | undefined): AdminResponse {
  if (!m || !SKY_ZONES.includes(m.zone)) return { ok: false, error: "Pick Aetheria or Terra." };
  if (m.weather === undefined && m.phase === undefined) return { ok: false, error: "Pick a weather or a time of day." };
  if (m.weather !== undefined && !WEATHERS.includes(m.weather)) return { ok: false, error: "No such weather." };
  if (m.phase !== undefined && m.phase !== "noon" && !SKY_PHASES.includes(m.phase)) return { ok: false, error: "No such time of day." };
  if (m.weather) sky().setWeather(m.zone, m.weather);
  if (m.phase) sky().skipTo(m.phase);
  const what = [
    m.weather ? `${WEATHER_LOOK[m.weather].name} over ${m.zone === "terra" ? "Terra" : "Aetheria"}` : null,
    m.phase ? `${m.phase} for everyone` : null,
  ];
  return { ok: true, note: `${what.filter(Boolean).join(", ")}.` };
}
