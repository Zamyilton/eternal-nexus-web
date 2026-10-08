// Travel between the capital and the wilds. A Legend at a gate asks the room
// they're in to use it; the room checks they really stand there and hands
// them a single-use ticket for the next zone (valid for a minute). The next
// room only lets a Legend in with a ticket made out to them for that zone, so
// nobody can skip the forest or appear in the middle of the plains.

import { randomUUID } from "node:crypto";
import type { GateTarget } from "@eternal-nexus/shared";

export interface TravelTicket {
  uid: string;
  to: GateTarget;
  /** The zone they came from (where they arrive in the next one). */
  from: GateTarget;
  expires: number;
}

const TICKET_MS = 60_000;
const tickets = new Map<string, TravelTicket>();

export function issueTicket(uid: string, from: GateTarget, to: GateTarget, now = Date.now()): string {
  // Tidy away old ones.
  for (const [id, t] of tickets) if (t.expires < now) tickets.delete(id);
  const id = randomUUID();
  tickets.set(id, { uid, from, to, expires: now + TICKET_MS });
  return id;
}

/** Uses a ticket (once). Null if it doesn't exist, has expired, or isn't this Legend's for this zone. */
export function takeTicket(id: unknown, uid: string, to: GateTarget, now = Date.now()): TravelTicket | null {
  if (typeof id !== "string") return null;
  const t = tickets.get(id);
  if (!t || t.uid !== uid || t.to !== to || t.expires < now) return null;
  tickets.delete(id);
  return t;
}

/** Looks without using (a room checking before the join completes). */
export function peekTicket(id: unknown, uid: string, to: GateTarget, now = Date.now()): TravelTicket | null {
  if (typeof id !== "string") return null;
  const t = tickets.get(id);
  return t && t.uid === uid && t.to === to && t.expires >= now ? t : null;
}
