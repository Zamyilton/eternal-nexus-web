// What the hub room needs from the outside world: verifying who a player is,
// and reading/writing their Legend. Production uses Firebase (firebaseStore.ts);
// tests swap in the in-memory version with setServices().

import type { AgeDeclarationMethod, AppearanceRecipe, ClassId, ProgressDoc } from "@eternal-nexus/shared";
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
  /** "room" (said aloud), "whisper" or "party". */
  channel: "room" | "whisper" | "party";
}

/** Someone this player blocked. */
export interface BlockEntry {
  uid: string;
  name: string;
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
  /** Who this player blocked (Firestore `blocks/{uid}`, server only). */
  loadBlocks(uid: string): Promise<BlockEntry[]>;
  saveBlocks(uid: string, list: BlockEntry[]): Promise<void>;
}

/** Who a valid ID token belongs to. */
export interface VerifiedUser {
  uid: string;
  email: string | null;
  /** The account declared a date of birth showing they're 18 or over (the `adult` claim). */
  adult: boolean;
}

/** What closing an account removed (for the admin script's report). */
export interface CloseSummary {
  uid: string;
  legendName: string | null;
  reportsDeleted: number;
  authUserDeleted: boolean;
}

/** The 18+ age check and account closure (accounts/{uid}, ageBlocks, the `adult` claim). */
export interface AccountStore {
  /** The stored declaration, or null if the account hasn't declared yet. */
  getDeclaration(uid: string): Promise<{ dateOfBirth: string } | null>;
  /** Saves the date of birth with the server's time and sets the `adult` claim. */
  recordAdult(uid: string, dateOfBirth: string, method: AgeDeclarationMethod): Promise<void>;
  /** Re-applies the `adult` claim for an account that already declared (no change to the stored date). */
  confirmAdultClaim(uid: string): Promise<void>;
  /** True if this (hashed) email declared under 18 recently. Expired blocks are removed. */
  isEmailBlocked(emailHash: string): Promise<boolean>;
  blockEmail(emailHash: string, until: Date): Promise<void>;
  /** Deletes the sign-in account and every document tied to it. */
  closeAccount(uid: string): Promise<CloseSummary>;
}

export interface Services {
  /** Checks an ID token; throws if it isn't valid. */
  verifyToken(token: string): Promise<VerifiedUser>;
  store: LegendStore;
  accounts: AccountStore;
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
