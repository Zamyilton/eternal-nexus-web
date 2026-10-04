// What the hub room needs from the outside world: verifying who a player is,
// and reading/writing their Legend. Production uses Firebase (firebaseStore.ts);
// tests swap in the in-memory version with setServices().

import type { AppearanceRecipe, ClassId, ProgressDoc } from "@eternal-nexus/shared";
import type { Outcome } from "./economy/rules";

export interface LegendIdentity {
  name: string;
  classId: ClassId;
  appearance: AppearanceRecipe;
}

export type MutationResult = { ok: true; progress: ProgressDoc } | { ok: false; error: string; progress: ProgressDoc };

/** A reported chat message, saved for moderators (Firestore `reports`, closed to clients). */
export interface ChatReport {
  messageId: string;
  /** What everyone saw (after the filter). */
  text: string;
  /** What the sender actually typed, for moderators judging filter evasion. */
  original: string;
  senderUid: string;
  senderName: string;
  reporterUid: string;
  reporterName: string;
  reason: string;
  /** When the message was sent, epoch ms. */
  sentAt: number;
  roomId: string;
}

export interface LegendStore {
  /** The Legend's name, class and look, or null if they haven't created one. */
  loadLegend(uid: string): Promise<LegendIdentity | null>;
  /**
   * Reads progress, applies `rule` and writes the result, atomically.
   * With an `opId`, the change is recorded in the ledger under that id and a
   * repeated opId is a no-op that returns the current progress.
   */
  mutate(uid: string, opId: string | null, rule: (current: ProgressDoc) => Outcome): Promise<MutationResult>;
  /** Saves a chat report with the server's timestamp. */
  saveReport(report: ChatReport): Promise<void>;
}

export interface Services {
  /** Returns the uid for a valid ID token; throws otherwise. */
  verifyToken(token: string): Promise<string>;
  store: LegendStore;
}

let services: Services | null = null;
let factory: (() => Services) | null = null;

/** Called once at startup with the production services (lazily created). */
export function setServicesFactory(make: () => Services) {
  factory = make;
}

/** Tests replace the services directly. */
export function setServices(s: Services) {
  services = s;
}

export function getServices(): Services {
  if (!services) {
    if (!factory) throw new Error("Game server services are not configured.");
    services = factory();
  }
  return services;
}
