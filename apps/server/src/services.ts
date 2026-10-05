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

/** A friend, or a pending friend request (who and when). */
export interface FriendEntry {
  uid: string;
  name: string;
  /** Epoch ms: when the request was sent or the friendship began. */
  at: number;
}

/** friends/{uid}: friends and pending requests. Kept on both sides, always changed together. */
export interface FriendsDoc {
  friends: FriendEntry[];
  /** Requests waiting for this player's answer. */
  incoming: FriendEntry[];
  /** Requests this player sent. */
  outgoing: FriendEntry[];
}

export const emptyFriends = (): FriendsDoc => ({ friends: [], incoming: [], outgoing: [] });

/** Reads a friends/{uid} document, dropping anything malformed. */
export function parseFriends(data: unknown): FriendsDoc {
  const d = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const list = (v: unknown): FriendEntry[] =>
    Array.isArray(v)
      ? v
          .filter((f): f is FriendEntry => typeof f?.uid === "string" && typeof f?.name === "string")
          .map((f) => ({ uid: f.uid, name: f.name, at: typeof f.at === "number" ? f.at : 0 }))
      : [];
  const doc = emptyFriends();
  doc.friends = list(d.friends);
  doc.incoming = list(d.incoming);
  doc.outgoing = list(d.outgoing);
  return doc;
}

/** One use of the owner tools (adminLog, server only). */
export interface AdminLogEntry {
  uid: string;
  name: string;
  /** "floor" | "grant" | "refill" */
  action: string;
  /** What was asked for (floor number, amount and recipient…). */
  details: Record<string, string | number | boolean>;
  ok: boolean;
  /** The reason it was refused, if it was. */
  error?: string;
  /** "aetheria" or "terra:<roomId>". */
  where: string;
  /** Epoch ms (Firestore also stores its own server time). */
  at: number;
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
  /** friends/{uid} (server only). */
  loadFriends(uid: string): Promise<FriendsDoc>;
  /**
   * Changes two players' friend documents together, atomically: `change` gets
   * both and returns both (changed), or an error and nothing is written.
   */
  updateFriends(
    a: string,
    b: string,
    change: (fa: FriendsDoc, fb: FriendsDoc) => { ok: true; a: FriendsDoc; b: FriendsDoc } | { ok: false; error: string },
  ): Promise<{ ok: true; a: FriendsDoc; b: FriendsDoc } | { ok: false; error: string }>;
  /** The account behind a Legend name (names/{lowercase}), online or not. */
  findLegend(name: string): Promise<{ uid: string; name: string } | null>;
  /** Records one use of the owner tools. */
  saveAdminLog(entry: AdminLogEntry): Promise<void>;
}

/** Who a valid ID token belongs to. */
export interface VerifiedUser {
  uid: string;
  email: string | null;
  /** The account declared a date of birth showing they're 18 or over (the `adult` claim). */
  adult: boolean;
  /** An owner account (the `admin` claim, set only with the Admin SDK). */
  admin: boolean;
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
