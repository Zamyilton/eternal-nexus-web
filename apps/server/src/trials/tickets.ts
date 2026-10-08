// Tickets into a rank trial. The capital (AetheriaRoom) issues one after the
// fee is paid and the attempt has begun; the trial room only admits the
// Legend it was made out to, once, within two minutes.

import { randomUUID } from "node:crypto";
import type { ClassId, MartialRankTier } from "@eternal-nexus/shared";

export interface TrialTicket {
  uid: string;
  /** The attempt under way in their progress (rankTrial.active.id). */
  attemptId: string;
  classId: ClassId;
  tier: MartialRankTier;
  expires: number;
}

const TICKET_MS = 120_000;
const tickets = new Map<string, TrialTicket>();

export function issueTrialTicket(t: Omit<TrialTicket, "expires">, now = Date.now()): string {
  for (const [id, x] of tickets) if (x.expires < now) tickets.delete(id);
  const id = randomUUID();
  tickets.set(id, { ...t, expires: now + TICKET_MS });
  return id;
}

/** Looks without using it (a room checking before the join completes). */
export function peekTrialTicket(id: unknown, uid: string, now = Date.now()): TrialTicket | null {
  if (typeof id !== "string") return null;
  const t = tickets.get(id);
  return t && t.uid === uid && t.expires >= now ? t : null;
}

/** Uses a ticket (once). */
export function takeTrialTicket(id: unknown, uid: string, now = Date.now()): TrialTicket | null {
  const t = peekTrialTicket(id, uid, now);
  if (t) tickets.delete(id as string);
  return t;
}
