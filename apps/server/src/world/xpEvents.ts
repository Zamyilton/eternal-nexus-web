// The server's view of XP Multiplier Events (shared xpEvents.ts). Tests run on
// in-memory services, which switch events off so XP sums don't depend on the day.

import { combatXpMultiplier, questXpMultiplier } from "@eternal-nexus/shared";

let enabled = true;
export function setXpEventsEnabled(on: boolean) {
  enabled = on;
}
export const combatXpNow = (now: number) => (enabled ? combatXpMultiplier(now) : 1);
export const questXpNow = (now: number) => (enabled ? questXpMultiplier(now) : 1);
