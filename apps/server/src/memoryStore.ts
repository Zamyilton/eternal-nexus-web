// In-memory LegendStore and token check, for automated tests only.
// Never wired up by index.ts, so a deployed server can't fall back to it.

import { normalizeProgress, type AgeDeclarationMethod, type ProgressDoc } from "@eternal-nexus/shared";
import {
  emptyFriends,
  type AccountStore,
  type AdminLogEntry,
  type BlockEntry,
  type ChatReport,
  type FriendsDoc,
  type LegendIdentity,
  type LegendStore,
  type MutationResult,
  type Services,
} from "./services";

export interface MemoryServices extends Services {
  legends: Map<string, LegendIdentity>;
  progress: Map<string, ProgressDoc>;
  ledger: Map<string, Set<string>>;
  reports: ChatReport[];
  /** accounts/{uid}. */
  declarations: Map<string, { dateOfBirth: string; method: AgeDeclarationMethod; declaredAt: number }>;
  /** ageBlocks: email hash → until (epoch ms). */
  ageBlocks: Map<string, number>;
  /** Accounts that haven't confirmed their age (everyone else is treated as adult). */
  unconfirmed: Set<string>;
  /** Sign-in accounts that were deleted (their tokens stop working). */
  closed: Set<string>;
  /** blocks/{uid}. */
  blocks: Map<string, BlockEntry[]>;
  /** friends/{uid}. */
  friends: Map<string, FriendsDoc>;
  adminLog: AdminLogEntry[];
  /** Accounts with the `admin` claim. */
  admins: Set<string>;
}

/** Tokens look like "test:<uid>"; the account's email is "<uid>@test.example". */
export function memoryServices(): MemoryServices {
  const legends = new Map<string, LegendIdentity>();
  const progress = new Map<string, ProgressDoc>();
  const ledger = new Map<string, Set<string>>();
  const reports: ChatReport[] = [];
  const declarations: MemoryServices["declarations"] = new Map();
  const ageBlocks = new Map<string, number>();
  const unconfirmed = new Set<string>();
  const closed = new Set<string>();
  const blocks = new Map<string, BlockEntry[]>();
  const friends = new Map<string, FriendsDoc>();
  const adminLog: AdminLogEntry[] = [];
  const admins = new Set<string>();
  const store: LegendStore = {
    async loadFriends(uid) {
      return structuredClone(friends.get(uid) ?? emptyFriends());
    },
    async updateFriends(a, b, change) {
      const out = change(structuredClone(friends.get(a) ?? emptyFriends()), structuredClone(friends.get(b) ?? emptyFriends()));
      if (!out.ok) return out;
      friends.set(a, structuredClone(out.a));
      friends.set(b, structuredClone(out.b));
      return out;
    },
    async findLegend(name) {
      const key = name.trim().toLowerCase();
      for (const [uid, l] of legends) if (l.name.toLowerCase() === key) return { uid, name: l.name };
      return null;
    },
    async saveAdminLog(entry) {
      adminLog.push(structuredClone(entry));
    },
    async loadBlocks(uid) {
      return structuredClone(blocks.get(uid) ?? []);
    },
    async saveBlocks(uid, list) {
      blocks.set(uid, structuredClone(list));
    },
    async saveReport(report) {
      reports.push(report);
    },
    async loadLegend(uid) {
      return legends.get(uid) ?? null;
    },
    async mutate(uid, opId, rule): Promise<MutationResult> {
      const current = normalizeProgress(progress.get(uid));
      const done = ledger.get(uid) ?? new Set<string>();
      if (!legends.has(uid)) return { ok: false, error: "This account has been closed.", progress: current };
      if (opId && done.has(opId)) return { ok: true, progress: current };
      const out = rule(current);
      if (!out.ok) return { ok: false, error: out.error, progress: current };
      if (out.changed) {
        progress.set(uid, structuredClone(out.progress));
        if (opId) done.add(opId);
        ledger.set(uid, done);
      }
      return { ok: true, progress: out.progress };
    },
  };
  const accounts: AccountStore = {
    async getDeclaration(uid) {
      const d = declarations.get(uid);
      return d ? { dateOfBirth: d.dateOfBirth } : null;
    },
    async recordAdult(uid, dateOfBirth, method) {
      if (declarations.has(uid)) throw new Error("already declared");
      declarations.set(uid, { dateOfBirth, method, declaredAt: Date.now() });
      unconfirmed.delete(uid);
    },
    async confirmAdultClaim(uid) {
      unconfirmed.delete(uid);
    },
    async isEmailBlocked(hash) {
      const until = ageBlocks.get(hash);
      if (until === undefined) return false;
      if (until > Date.now()) return true;
      ageBlocks.delete(hash);
      return false;
    },
    async blockEmail(hash, until) {
      ageBlocks.set(hash, until.getTime());
    },
    async closeAccount(uid) {
      const legendName = legends.get(uid)?.name ?? null;
      legends.delete(uid);
      progress.delete(uid);
      ledger.delete(uid);
      declarations.delete(uid);
      blocks.delete(uid);
      friends.delete(uid);
      const before = reports.length;
      for (let i = reports.length - 1; i >= 0; i--) {
        if (reports[i]!.senderUid === uid || reports[i]!.reporterUid === uid) reports.splice(i, 1);
      }
      const authUserDeleted = !closed.has(uid);
      closed.add(uid);
      return { uid, legendName, reportsDeleted: before - reports.length, authUserDeleted };
    },
  };
  return {
    legends,
    progress,
    ledger,
    reports,
    declarations,
    ageBlocks,
    unconfirmed,
    closed,
    blocks,
    friends,
    adminLog,
    admins,
    store,
    accounts,
    async verifyToken(token) {
      if (!token.startsWith("test:")) throw new Error("Invalid token");
      const uid = token.slice(5);
      if (closed.has(uid)) throw new Error("This account has been closed");
      return { uid, email: `${uid}@test.example`, adult: !unconfirmed.has(uid), admin: admins.has(uid) };
    },
  };
}
