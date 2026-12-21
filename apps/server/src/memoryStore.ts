// In-memory LegendStore and token check, for automated tests only.
// Never wired up by index.ts, so a deployed server can't fall back to it.

import { setXpEventsEnabled } from "./world/xpEvents";
import {
  emptyWhereabouts,
  guildNameKey,
  type GuildDoc,
  normalizeControlPrefs,
  normalizeProgress,
  normalizeWhereabouts,
  type AgeDeclarationMethod,
  type ControlPrefs,
  type ProgressDoc,
  type Whereabouts,
} from "@eternal-nexus/shared";
import {
  type FirstRecord,
  emptyFriends,
  type AccountStore,
  type AdminLogEntry,
  type NpcChatLog,
  type BlockEntry,
  type ChatReport,
  type FriendsDoc,
  type LegendIdentity,
  type LegendStore,
  type MutationResult,
  type PaymentRecord,
  type Services,
  type TransferRecord,
} from "./services";
import type { LedgerDraft } from "./economy/rules";
import { sameTransfer } from "./security/transfers";
import { memoryOps } from "./insights";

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
  /** Banned accounts (accounts/{uid}.banned): can't sign in, kept off the leaderboards. */
  banned: Set<string>;
  /** blocks/{uid}. */
  blocks: Map<string, BlockEntry[]>;
  /** friends/{uid}. */
  friends: Map<string, FriendsDoc>;
  adminLog: AdminLogEntry[];
  npcChats: NpcChatLog[];
  /** Accounts with the `admin` claim. */
  admins: Set<string>;
  /** Every ledger entry written, by account (the opId is the entry's id). */
  ledgerEntries: Map<string, Array<LedgerDraft & { opId: string }>>;
  transfers: Map<string, TransferRecord>;
  payments: Map<string, PaymentRecord>;
  /** When each sign-in account was created (missing: long ago). */
  createdAt: Map<string, number>;
  /** whereabouts/{uid}. */
  whereabouts: Map<string, Whereabouts>;
  guilds: Map<string, GuildDoc>;
  guildMembers: Map<string, string>;
  guildNames: Map<string, string>;
}

/** Tokens look like "test:<uid>"; the account's email is "<uid>@test.example". */
export function memoryServices(): MemoryServices {
  // Tests: XP sums mustn't depend on whether today is a Nexus Surge.
  setXpEventsEnabled(false);
  const legends = new Map<string, LegendIdentity>();
  const progress = new Map<string, ProgressDoc>();
  const ledger = new Map<string, Set<string>>();
  const reports: ChatReport[] = [];
  const declarations: MemoryServices["declarations"] = new Map();
  const ageBlocks = new Map<string, number>();
  const unconfirmed = new Set<string>();
  const closed = new Set<string>();
  const banned = new Set<string>();
  const blocks = new Map<string, BlockEntry[]>();
  const friends = new Map<string, FriendsDoc>();
  const adminLog: AdminLogEntry[] = [];
  const npcChats: NpcChatLog[] = [];
  const controls = new Map<string, ControlPrefs>();
  const whereabouts = new Map<string, Whereabouts>();
  const admins = new Set<string>();
  const ledgerEntries = new Map<string, Array<LedgerDraft & { opId: string }>>();
  const transfers = new Map<string, TransferRecord>();
  const decorGiftTransactions = new Map<string, { from: string; to: string; kind: string }>();
  const payments = new Map<string, PaymentRecord>();
  const createdAt = new Map<string, number>();
  const guilds = new Map<string, GuildDoc>();
  const firsts = new Map<string, FirstRecord>();
  const guildMembers = new Map<string, string>();
  const guildNames = new Map<string, string>();
  const writeEntry = (uid: string, opId: string, entry: LedgerDraft) => {
    const list = ledgerEntries.get(uid) ?? [];
    list.push({ ...entry, opId });
    ledgerEntries.set(uid, list);
    const done = ledger.get(uid) ?? new Set<string>();
    done.add(opId);
    ledger.set(uid, done);
  };
  const store: LegendStore = {
    async saveAppearance(uid, appearance) {
      const legend = legends.get(uid);
      if (!legend) return false;
      legends.set(uid, { ...legend, appearance: structuredClone(appearance) });
      return true;
    },
    async saveTransfer(t, rule) {
      if (transfers.has(t.id)) {
        if (!sameTransfer(transfers.get(t.id)!, t)) return { ok: false, error: "That request was already used for a different transfer." };
        return { ok: true, duplicate: true, from: normalizeProgress(progress.get(t.from)), to: normalizeProgress(progress.get(t.to)) };
      }
      if (t.from === t.to) return { ok: false, error: "You can't transfer to yourself." };
      if (!legends.has(t.from) || !legends.has(t.to)) return { ok: false, error: "That Legend's account is closed." };
      const out = rule(normalizeProgress(progress.get(t.from)), normalizeProgress(progress.get(t.to)));
      if (!out.ok) return out;
      progress.set(t.from, structuredClone(out.from));
      progress.set(t.to, structuredClone(out.to));
      writeEntry(t.from, `transfer-${t.id}-out`, out.entryFrom);
      writeEntry(t.to, `transfer-${t.id}-in`, out.entryTo);
      transfers.set(t.id, structuredClone(t));
      return { ok: true, duplicate: false, from: out.from, to: out.to };
    },
    async sendDecorGift(gift, rule) {
      const done = decorGiftTransactions.get(gift.id);
      if (done) {
        if (done.from !== gift.from || done.to !== gift.to || done.kind !== gift.kind)
          return { ok: false, error: "That gift request was already used for a different item." };
        return { ok: true, duplicate: true, from: normalizeProgress(progress.get(gift.from)), to: normalizeProgress(progress.get(gift.to)) };
      }
      if (gift.from === gift.to) return { ok: false, error: "You cannot gift yourself furniture." };
      if (!legends.has(gift.from) || !legends.has(gift.to)) return { ok: false, error: "One of these accounts has closed." };
      const out = rule(normalizeProgress(progress.get(gift.from)), normalizeProgress(progress.get(gift.to)));
      if (!out.ok) return out;
      progress.set(gift.from, structuredClone(out.from));
      progress.set(gift.to, structuredClone(out.to));
      decorGiftTransactions.set(gift.id, { from: gift.from, to: gift.to, kind: gift.kind });
      return { ok: true, duplicate: false, from: out.from, to: out.to };
    },
    async reverseTransfer(id, by, rule) {
      const t = transfers.get(id);
      if (!t) return { ok: false, error: "No transfer with that id." };
      if (t.reversed) return { ok: false, error: "That transfer was already reversed." };
      const out = rule(structuredClone(t), normalizeProgress(progress.get(t.from)), normalizeProgress(progress.get(t.to)));
      if (!out.ok) return out;
      progress.set(t.from, structuredClone(out.from));
      progress.set(t.to, structuredClone(out.to));
      writeEntry(t.from, `transfer-${id}-reverse`, out.entryFrom);
      writeEntry(t.to, `transfer-${id}-reverse`, out.entryTo);
      t.reversed = { at: Date.now(), by, recovered: out.recovered ?? 0, refunded: out.refunded ?? 0 };
      return { ok: true, record: structuredClone(t), from: out.from, to: out.to };
    },
    async loadTransfers(uid, limit) {
      return [...transfers.values()]
        .filter((t) => t.from === uid || t.to === uid)
        .sort((a, b) => b.at - a.at)
        .slice(0, limit)
        .map((t) => structuredClone(t));
    },
    async createPayment(p) {
      if (payments.has(p.reference)) throw new Error("duplicate reference");
      payments.set(p.reference, structuredClone(p));
    },
    async loadPayment(reference) {
      const p = payments.get(reference);
      return p ? structuredClone(p) : null;
    },
    async updatePayment(reference, patch) {
      const p = payments.get(reference);
      if (!p) return null;
      if (p.status !== "paid") Object.assign(p, patch, { updatedAt: Date.now() });
      return structuredClone(p);
    },
    async creditPayment(reference, rule) {
      const p = payments.get(reference);
      if (!p) return { ok: false, error: "Unknown payment." };
      if (p.status === "paid") return { ok: true, credited: false, payment: structuredClone(p), progress: null };
      if (!legends.has(p.uid)) return { ok: false, error: "This account has been closed." };
      const out = rule(normalizeProgress(progress.get(p.uid)), structuredClone(p));
      if (!out.ok) return { ok: false, error: out.error };
      progress.set(p.uid, structuredClone(out.progress));
      if (out.entry) writeEntry(p.uid, `purchase-${reference}`, out.entry);
      const now = Date.now();
      Object.assign(p, { status: "paid", paidAt: now, updatedAt: now, nexium: out.credited });
      if (out.firstPurchaseBonus > 0) p.firstPurchaseBonus = out.firstPurchaseBonus;
      delete p.note;
      return { ok: true, credited: true, payment: structuredClone(p), progress: out.progress };
    },
    async loadReceipts(uid, limit) {
      return [...payments.values()]
        .filter((p) => p.uid === uid)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, limit)
        .map((p) => structuredClone(p));
    },
    async hasPaidPurchase(uid, except) {
      return [...payments.values()].some((p) => p.uid === uid && p.status === "paid" && p.reference !== except);
    },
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
    async searchLegends(prefix, limit) {
      const key = prefix.trim().toLowerCase();
      if (!key) return [];
      return [...legends]
        .filter(([, l]) => l.name.toLowerCase().startsWith(key))
        .sort(([, a], [, b]) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
        .slice(0, limit)
        .map(([uid, l]) => ({ uid, name: l.name, classId: l.classId, level: normalizeProgress(progress.get(uid)).level }));
    },
    async loadStandings() {
      return [...legends].map(([uid, l]) => ({ uid, name: l.name, classId: l.classId, progress: normalizeProgress(progress.get(uid)) }));
    },
    async saveAdminLog(entry) {
      adminLog.push(structuredClone(entry));
    },
    async saveNpcChat(entry) {
      npcChats.push(structuredClone(entry));
    },
    async loadControls(uid) {
      const c = controls.get(uid);
      return c ? normalizeControlPrefs(structuredClone(c)) : null;
    },
    async saveControls(uid, prefs) {
      const old = controls.get(uid);
      if (old && old.updatedAt > prefs.updatedAt) return;
      controls.set(uid, structuredClone(prefs));
    },
    async loadWhereabouts(uid) {
      return normalizeWhereabouts(structuredClone(whereabouts.get(uid) ?? emptyWhereabouts()));
    },
    async saveWhereabouts(uid, change) {
      const cur = whereabouts.get(uid) ?? emptyWhereabouts();
      whereabouts.set(uid, structuredClone({ ...cur, ...change, spots: { ...cur.spots, ...change.spots } }));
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
    async changeClass(uid, opId, to, rule) {
      const legend = legends.get(uid);
      const current = normalizeProgress(progress.get(uid));
      if (!legend) return { ok: false, error: "There's no Legend by that name.", progress: current };
      const done = ledger.get(uid) ?? new Set<string>();
      if (done.has(opId)) return { ok: true, progress: current, from: legend.classId };
      const from = legend.classId;
      const out = rule(current, from);
      if (!out.ok) return { ok: false, error: out.error, progress: current };
      legends.set(uid, { ...legend, classId: to });
      progress.set(uid, structuredClone(out.progress));
      done.add(opId);
      ledger.set(uid, done);
      if (out.entry) writeEntry(uid, opId, out.entry);
      return { ok: true, progress: out.progress, from };
    },
    async claimFirst(key, holder) {
      if (firsts.has(key)) return false;
      firsts.set(key, { key, uid: holder.uid, name: holder.name, at: Date.now() });
      return true;
    },
    async loadFirsts() {
      return [...firsts.values()].map((f) => ({ ...f }));
    },
    async loadGuild(id) {
      const g = guilds.get(id);
      return g ? structuredClone(g) : null;
    },
    async guildIdOf(uid) {
      return guildMembers.get(uid) ?? null;
    },
    async createGuild(guild, founderUid, opId, charge) {
      const key = guildNameKey(guild.name);
      if (guildNames.has(key)) return { ok: false, error: "A guild already has that name." };
      const taken = guild.members.find((m) => guildMembers.has(m.uid));
      if (taken) return { ok: false, error: `${taken.name} is already in a guild.` };
      const out = await store.mutate(founderUid, opId, charge);
      if (!out.ok) return { ok: false, error: out.error };
      if (out.duplicate) return { ok: false, error: "That guild was already registered." };
      guilds.set(guild.id, structuredClone(guild));
      guildNames.set(key, guild.id);
      for (const m of guild.members) guildMembers.set(m.uid, guild.id);
      return { ok: true, progress: out.progress };
    },
    async updateGuild(id, change) {
      const g = guilds.get(id);
      if (!g) return { ok: false, error: "That guild no longer exists." };
      const out = change(structuredClone(g));
      if (!out || !out.ok) return out;
      const before = new Set(g.members.map((m) => m.uid));
      for (const m of out.guild.members) if (!before.has(m.uid)) {
        if (guildMembers.has(m.uid) && guildMembers.get(m.uid) !== id) return { ok: false, error: `${m.name} is already in a guild.` };
        guildMembers.set(m.uid, id);
      }
      for (const uid of out.removed ?? []) if (guildMembers.get(uid) === id) guildMembers.delete(uid);
      if (out.disband) {
        guilds.delete(id);
        guildNames.delete(guildNameKey(g.name));
      } else guilds.set(id, structuredClone(out.guild));
      return out;
    },
    async mutate(uid, opId, rule): Promise<MutationResult> {
      const current = normalizeProgress(progress.get(uid));
      const done = ledger.get(uid) ?? new Set<string>();
      if (!legends.has(uid)) return { ok: false, error: "This account has been closed.", progress: current };
      if (opId && done.has(opId)) return { ok: true, progress: current, duplicate: true };
      const out = rule(current);
      if (!out.ok) return { ok: false, error: out.error, progress: current };
      if (out.changed) {
        progress.set(uid, structuredClone(out.progress));
        if (opId) done.add(opId);
        ledger.set(uid, done);
        if (opId && out.entry) writeEntry(uid, opId, out.entry);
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
    async createdAt(uid) {
      return createdAt.get(uid) ?? Date.UTC(2020, 0, 1);
    },
    async excludedFromBoards() {
      return [...new Set([...admins, ...closed, ...banned])];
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
      controls.delete(uid);
      whereabouts.delete(uid);
      friends.delete(uid);
      for (const [ref, p] of payments) if (p.uid === uid) payments.delete(ref);
      for (let i = npcChats.length - 1; i >= 0; i--) if (npcChats[i]!.uid === uid) npcChats.splice(i, 1);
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
    banned,
    blocks,
    friends,
    adminLog,
    npcChats,
    admins,
    ledgerEntries,
    transfers,
    payments,
    createdAt,
    whereabouts,
    guilds,
    guildMembers,
    guildNames,
    store,
    accounts,
    ops: memoryOps(),
    async verifyToken(token) {
      if (!token.startsWith("test:")) throw new Error("Invalid token");
      const uid = token.slice(5);
      if (closed.has(uid)) throw new Error("This account has been closed");
      if (banned.has(uid)) throw new Error("This account has been banned");
      return { uid, email: `${uid}@test.example`, adult: !unconfirmed.has(uid), admin: admins.has(uid) };
    },
  };
}
