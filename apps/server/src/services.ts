// What the hub room needs from the outside world: verifying who a player is,
// and reading/writing their Legend. Production uses Firebase (firebaseStore.ts);
// tests swap in the in-memory version with setServices().

import type { ClientErrorReport, ClientErrorView, InsightCounter, InsightsDay } from "@eternal-nexus/shared";
import type {
  AgeDeclarationMethod,
  AppearanceRecipe,
  ClassId,
  ControlPrefs,
  GuildChange,
  GuildDoc,
  NpcId,
  ProgressDoc,
  PurchaseStatus,
  Whereabouts,
} from "@eternal-nexus/shared";
import { stampRecords } from "@eternal-nexus/shared";
import type { LedgerDraft, Outcome } from "./economy/rules";

export interface LegendIdentity {
  name: string;
  classId: ClassId;
  appearance: AppearanceRecipe;
}

export type MutationResult = { ok: true; progress: ProgressDoc; duplicate?: boolean } | { ok: false; error: string; progress: ProgressDoc };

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
  channel: "room" | "whisper" | "party" | "guild";
}

/** A Legend found by name: who, their class and level. */
export interface LegendSummary {
  uid: string;
  name: string;
  classId: ClassId;
  level: number;
}

/** One Legend as the leaderboards read it from the store. */
export interface StandingSeed {
  uid: string;
  name: string;
  classId: ClassId;
  progress: ProgressDoc;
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

/** One Nexium transfer (transfers/{id}; each side keeps a copy in progress/{uid}/transfers/{id}). */
export interface TransferRecord {
  id: string;
  from: string;
  fromName: string;
  to: string;
  toName: string;
  /** What the sender paid. */
  amount: number;
  /** Burned. */
  tax: number;
  /** What the receiver got. */
  received: number;
  at: number;
  /** Undone by the owner: when, by whom, what came back from the receiver and what the sender got back. */
  reversed?: { at: number; by: string; recovered: number; refunded: number };
  /** A gift of a tradable material (ITEM_GIFT): `amount` and `tax` are the burned fee, `received` is 0. */
  item?: { id: string; count: number };
}

/** Both players' progress after a transfer (or its reversal), with each side's ledger entry. */
export type PairOutcome =
  | { ok: true; from: ProgressDoc; to: ProgressDoc; entryFrom: LedgerDraft; entryTo: LedgerDraft }
  | { ok: false; error: string };

/** A single atomic furniture gift between two Legends' houses, with an idempotency key. */
export interface DecorGiftTransfer { id: string; from: string; to: string; kind: string }
export type DecorGiftPairOutcome =
  | { ok: true; from: ProgressDoc; to: ProgressDoc }
  | { ok: false; error: string };

/** A Nexium store payment (payments/{reference}, server only; the Legend's receipt is receipts/{uid}/items/{reference}). */
export interface PaymentRecord {
  reference: string;
  uid: string;
  legendName: string;
  bundleId: string;
  bundleName: string;
  nexium: number;
  /** What Paystack must report, in kobo. */
  amountKobo: number;
  currency: string;
  status: PurchaseStatus;
  createdAt: number;
  paidAt: number | null;
  updatedAt: number;
  /** Set when credited on the Legend's first purchase: the bonus included in `nexium` (which is then the bundle's amount plus this). */
  firstPurchaseBonus?: number;
  /** Why it's in review, or what Paystack said when it failed. */
  note?: string;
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

/** A question a Legend typed to a Denizen and the scripted answer (npcChats, server only; for review and for writing new answers). */
export interface NpcChatLog {
  uid: string;
  name: string;
  npcId: NpcId;
  question: string;
  answer: string;
  /** The topic the question matched; null when the Denizen had no answer (worth writing one). */
  topicId: string | null;
  /** matched, unknown (no answer written yet) or refused (hidden lore or a break-character attempt). */
  result: "matched" | "unknown" | "refused";
  /** Which engine answered ("scripted" today). */
  engine: string;
  at: number;
}

export interface FirstRecord {
  key: string;
  uid: string;
  name: string;
  at: number;
}

export interface LegendStore {
  /** The Legend's name, class and look, or null if they haven't created one. */
  loadLegend(uid: string): Promise<LegendIdentity | null>;
  /** Validated cosmetic-only appearance update; must never write authoritative progress. */
  saveAppearance(uid: string, appearance: AppearanceRecipe): Promise<boolean>;
  /**
   * Reads progress, applies `rule` and writes the result, atomically.
   * With an `opId`, the change is recorded in the ledger under that id and a
   * repeated opId is a no-op that returns the current progress.
   */
  mutate(uid: string, opId: string | null, rule: (current: ProgressDoc) => Outcome): Promise<MutationResult>;
  /* ---------- Server-wide firsts (firsts/{key}: server only) ---------- */
  /**
   * Claims a server-wide first atomically (a Legendary Skill's one holder, a
   * boss's First Blood). True only for the call that claimed it; every later
   * claim of the same key is refused.
   */
  claimFirst(key: string, holder: { uid: string; name: string; party?: string[] }): Promise<boolean>;
  /** Every first claimed so far (the Grand Library's Hall of Firsts). */
  loadFirsts(): Promise<FirstRecord[]>;
  /* ---------- Guilds (guilds/{id}, guildMembers/{uid}, guildNames/{key}: server only) ---------- */
  loadGuild(id: string): Promise<GuildDoc | null>;
  /** The guild a Legend is in, or null. */
  guildIdOf(uid: string): Promise<string | null>;
  /**
   * Registers a guild atomically: reserves its name, writes it and every
   * member's index, and charges the founder through `charge` (ledgered under
   * `opId`). Refused if the name is taken or any member is already in a guild.
   */
  createGuild(guild: GuildDoc, founderUid: string, opId: string, charge: (p: ProgressDoc) => Outcome): Promise<{ ok: true; progress: ProgressDoc } | { ok: false; error: string }>;
  /**
   * Changes a guild atomically. Members added get an index pointing here;
   * those in `removed` lose theirs; `disband` deletes the guild and frees its
   * name. `change` returning null changes nothing.
   */
  updateGuild(id: string, change: (g: GuildDoc) => (GuildChange & { disband?: boolean }) | null): Promise<GuildChange | null>;
  /**
   * Owner tool: sets the Legend's class (legends/{uid}.classId) and applies
   * `rule` to their progress in the same transaction, with its ledger entry
   * under `opId`. `rule` gets the class they had.
   */
  changeClass(
    uid: string,
    opId: string,
    to: ClassId,
    rule: (current: ProgressDoc, from: ClassId) => Outcome,
  ): Promise<MutationResult & { from?: ClassId }>;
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
  /** Legends whose name starts with `prefix` (case-insensitive), at most `limit`, with class and level (friend-request search). */
  searchLegends(prefix: string, limit: number): Promise<LegendSummary[]>;
  /** Every Legend with what the leaderboards rank by (one scan, at startup and every few hours). */
  loadStandings(): Promise<StandingSeed[]>;
  /** Records one use of the owner tools. */
  saveAdminLog(entry: AdminLogEntry): Promise<void>;
  /** Records a question typed to a Denizen and its answer. */
  saveNpcChat(entry: NpcChatLog): Promise<void>;
  /** The player's controls (prefs/{uid}, server only), or null if they never saved any. */
  loadControls(uid: string): Promise<ControlPrefs | null>;
  saveControls(uid: string, prefs: ControlPrefs): Promise<void>;
  /** Where the Legend was last (whereabouts/{uid}, server only). */
  loadWhereabouts(uid: string): Promise<Whereabouts>;
  /** Merges a change into it: fields given replace the stored ones; `spots` merges zone by zone. */
  saveWhereabouts(uid: string, change: Partial<Whereabouts>): Promise<void>;

  /**
   * A transfer, atomically: both players' progress (via `rule`), each side's
   * ledger entry, the transfer record and each side's copy. A transfer id
   * that already exists is a no-op (duplicate: true).
   */
  saveTransfer(
    t: TransferRecord,
    rule: (from: ProgressDoc, to: ProgressDoc) => PairOutcome,
  ): Promise<{ ok: true; from: ProgressDoc; to: ProgressDoc; duplicate: boolean } | { ok: false; error: string }>;
  /** A furniture gift atomically removes it from the sender and queues it at the recipient, or does neither. */
  sendDecorGift(
    transfer: DecorGiftTransfer,
    rule: (from: ProgressDoc, to: ProgressDoc) => DecorGiftPairOutcome,
  ): Promise<{ ok: true; from: ProgressDoc; to: ProgressDoc; duplicate: boolean } | { ok: false; error: string }>;
  /** Undoes a transfer, atomically (owner tool). */
  reverseTransfer(
    id: string,
    by: string,
    rule: (t: TransferRecord, from: ProgressDoc, to: ProgressDoc) => PairOutcome & { recovered?: number; refunded?: number },
  ): Promise<{ ok: true; record: TransferRecord; from: ProgressDoc; to: ProgressDoc } | { ok: false; error: string }>;
  /** A Legend's transfers, newest first. */
  loadTransfers(uid: string, limit: number): Promise<TransferRecord[]>;

  /** A new payment: payments/{reference} and the Legend's receipt. */
  createPayment(p: PaymentRecord): Promise<void>;
  loadPayment(reference: string): Promise<PaymentRecord | null>;
  /** Changes a payment that isn't paid yet (paid is final), and its receipt. */
  updatePayment(reference: string, patch: Partial<Pick<PaymentRecord, "status" | "note">>): Promise<PaymentRecord | null>;
  /**
   * Credits a payment exactly once, atomically: if it isn't paid yet, `rule`
   * adds the Nexium (ledger entry under purchase-<reference>) and the payment
   * and receipt become paid. Already paid: nothing happens (credited: false).
   * The rule says how much it credited; the payment records that amount.
   */
  creditPayment(
    reference: string,
    rule: (current: ProgressDoc, payment: PaymentRecord) => CreditOutcome,
  ): Promise<{ ok: true; credited: boolean; payment: PaymentRecord; progress: ProgressDoc | null } | { ok: false; error: string }>;
  /** A Legend's receipts, newest first. */
  loadReceipts(uid: string, limit: number): Promise<PaymentRecord[]>;
  /** Has this Legend a paid purchase other than `except`? (First-purchase bonus, for purchases from before it was tracked.) */
  hasPaidPurchase(uid: string, except?: string): Promise<boolean>;
}

/** A payment credit: the progress after it, and the Nexium it added (with the first-purchase bonus in it, if any). */
export type CreditOutcome =
  | (Extract<Outcome, { ok: true }> & { credited: number; firstPurchaseBonus: number })
  | Extract<Outcome, { ok: false }>;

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
  /** When the sign-in account was created, epoch ms (null if unknown). */
  createdAt(uid: string): Promise<number | null>;
  /**
   * Accounts kept off the leaderboards: owner accounts (the `admin` claim),
   * closed accounts and banned ones (accounts/{uid}.banned, set by the owner).
   */
  excludedFromBoards(): Promise<string[]>;
}

/** The owner's insights (insights.ts): daily counters and players' crashes. Server only. */
export interface OpsStore {
  /** Adds to a day's counters and its falls-by-floor. */
  bump(day: string, counts: Partial<Record<InsightCounter, number>>, fellAt: Record<string, number>): Promise<void>;
  readDays(days: string[]): Promise<InsightsDay[]>;
  /** Keeps a crash, merged with earlier ones of the same fingerprint. */
  recordError(id: string, report: ClientErrorReport, at: number): Promise<void>;
  /** The most recent crashes first. */
  listErrors(limit: number): Promise<ClientErrorView[]>;
}

export interface Services {
  /** Checks an ID token; throws if it isn't valid. */
  verifyToken(token: string): Promise<VerifiedUser>;
  store: LegendStore;
  accounts: AccountStore;
  /** Insights for the owner; kept in memory when absent. */
  ops?: OpsStore;
}

let services: Services | null = null;
let factory: (() => Services) | null = null;

/** Called once at startup with the production services (lazily created). */
export function setServicesFactory(make: () => Services) {
  factory = make;
}

/** Tests replace the services directly. */
export function setServices(s: Services) {
  services = watched(s);
}

export function getServices(): Services {
  if (!services) {
    if (!factory) throw new Error("Game server services are not configured.");
    services = watched(factory());
  }
  return services;
}

/** Every progress change the server saves, after it's saved, with the Legend's class if it changed (the leaderboards keep up). */
export const progressWrites = new Set<(uid: string, progress: ProgressDoc, classId?: ClassId) => void>();

/**
 * The store as the rooms use it: every progress change dates the milestones
 * it reached (stampRecords, for leaderboard ties) inside the same write, and
 * is reported to progressWrites once saved.
 */
function watched(s: Services): Services {
  const store = s.store;
  const stamp =
    <A extends unknown[]>(rule: (current: ProgressDoc, ...rest: A) => Outcome) =>
    (current: ProgressDoc, ...rest: A): Outcome => {
      const out = rule(current, ...rest);
      return out.ok && out.changed ? { ...out, progress: stampRecords(current, out.progress, Date.now()) } : out;
    };
  const tell = (uid: string, progress: ProgressDoc, classId?: ClassId) => {
    for (const fn of progressWrites) {
      try {
        fn(uid, progress, classId);
      } catch (e) {
        console.error("progress listener failed", e);
      }
    }
  };
  return {
    ...s,
    store: {
      ...store,
      async mutate(uid, opId, rule) {
        const out = await store.mutate(uid, opId, stamp(rule));
        if (out.ok && !out.duplicate) tell(uid, out.progress);
        return out;
      },
      async changeClass(uid, opId, to, rule) {
        const out = await store.changeClass(uid, opId, to, stamp(rule));
        if (out.ok) tell(uid, out.progress, to);
        return out;
      },
    },
  };
}
