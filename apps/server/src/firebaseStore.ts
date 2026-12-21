// Firestore-backed LegendStore. Every change to progress runs in a Firestore
// transaction through the Admin SDK (which is exempt from security rules; the
// rules block clients from these documents entirely).

import { FieldPath, FieldValue } from "firebase-admin/firestore";
import {
  ADMIN_CLAIM,
  ADULT_CLAIM,
  COLLECTIONS,
  isClassId,
  normalizeControlPrefs,
  normalizeProgress,
  normalizeWhereabouts,
  parseAppearance,
  guildNameKey,
  parseGuild,
} from "@eternal-nexus/shared";
import { firestoreAccounts } from "./firebaseAccounts";
import { adminAuth, adminDb } from "./firebaseAdmin";
import { sameTransfer } from "./security/transfers";
import {
  parseFriends,
  type ChatReport,
  type LegendStore,
  type MutationResult,
  type OpsStore,
  type PaymentRecord,
  type Services,
  type TransferRecord,
} from "./services";

export function firebaseServices(): Services {
  return {
    async verifyToken(token) {
      // checkRevoked: a closed account's tokens stop working at once.
      const decoded = await adminAuth().verifyIdToken(token, true);
      // ID-token custom claims may remain stale until the client refreshes.
      const user = await adminAuth().getUser(decoded.uid);
      const account = await adminDb().collection(COLLECTIONS.accounts).doc(decoded.uid).get();
      if (account.data()?.closed === true) throw new Error("This account has been closed.");
      if (account.data()?.banned === true) throw new Error("This account has been banned.");
      return {
        uid: decoded.uid,
        email: decoded.email ?? null,
        adult: decoded[ADULT_CLAIM] === true && user.customClaims?.[ADULT_CLAIM] === true,
        admin: decoded[ADMIN_CLAIM] === true && user.customClaims?.[ADMIN_CLAIM] === true,
      };
    },
    store: firestoreStore(),
    accounts: firestoreAccounts(),
    ops: firestoreOps(),
  };
}

/** The owner's insights (insights.ts): insights/{day} counters and clientErrors/{fingerprint}. Server only. */
function firestoreOps(): OpsStore {
  const db = adminDb();
  return {
    async bump(day, counts, fellAt) {
      const update: Record<string, unknown> = { day, updatedAt: FieldValue.serverTimestamp() };
      for (const [k, n] of Object.entries(counts)) if (n) update[`counts.${k}`] = FieldValue.increment(n);
      for (const [f, n] of Object.entries(fellAt)) if (n) update[`fellAt.${f}`] = FieldValue.increment(n);
      const ref = db.collection(COLLECTIONS.insights).doc(day);
      // update() keeps the dotted paths as nested fields; a new day is created first.
      await ref.set({ day }, { merge: true });
      await ref.update(update);
    },
    async readDays(days) {
      const snaps = await db.getAll(...days.map((d) => db.collection(COLLECTIONS.insights).doc(d)));
      return snaps.map((snap, i) => {
        const d = snap.data() ?? {};
        const num = (o: unknown) =>
          Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([, v]) => typeof v === "number")) as Record<string, number>;
        return { day: days[i]!, counts: num(d.counts), fellAt: num(d.fellAt) };
      });
    },
    async recordError(id, r, at) {
      const ref = db.collection(COLLECTIONS.clientErrors).doc(id);
      await db.runTransaction(async (tx) => {
        const prev = (await tx.get(ref)).data();
        tx.set(ref, {
          message: r.message,
          stack: r.stack ?? prev?.stack ?? "",
          page: r.page,
          kind: r.kind,
          agent: r.agent ?? prev?.agent ?? "",
          count: (typeof prev?.count === "number" ? prev.count : 0) + 1,
          firstAt: typeof prev?.firstAt === "number" ? prev.firstAt : at,
          lastAt: at,
        });
      });
    },
    async listErrors(limit) {
      const snap = await db.collection(COLLECTIONS.clientErrors).orderBy("lastAt", "desc").limit(limit).get();
      return snap.docs.map((doc) => {
        const d = doc.data();
        return {
          id: doc.id,
          message: String(d.message ?? ""),
          stack: String(d.stack ?? ""),
          page: String(d.page ?? ""),
          kind: d.kind === "rejection" || d.kind === "boundary" ? d.kind : "error",
          agent: String(d.agent ?? ""),
          count: Number(d.count) || 0,
          firstAt: Number(d.firstAt) || 0,
          lastAt: Number(d.lastAt) || 0,
        };
      });
    },
  };
}

/** Paystack references this server makes (store/checkout.ts). */
const REFERENCE = /^EN-[A-Za-z0-9-]{6,60}$/;

function firestoreStore(): LegendStore {
  const db = adminDb();
  const receiptRef = (p: PaymentRecord) => db.collection(COLLECTIONS.receipts).doc(p.uid).collection("items").doc(p.reference);
  // What the Legend may read about their purchase (firestore.rules): no account ids or internal notes.
  const receipt = (p: PaymentRecord) => ({
    reference: p.reference,
    bundleId: p.bundleId,
    bundleName: p.bundleName,
    nexium: p.nexium,
    ...(p.firstPurchaseBonus ? { firstPurchaseBonus: p.firstPurchaseBonus } : {}),
    amountKobo: p.amountKobo,
    currency: p.currency,
    status: p.status,
    createdAt: p.createdAt,
    paidAt: p.paidAt,
    updatedAt: p.updatedAt,
  });
  return {
    async loadLegend(uid) {
      const data = (await db.collection(COLLECTIONS.legends).doc(uid).get()).data();
      const appearance = parseAppearance(data?.appearance);
      if (!data || typeof data.name !== "string" || !isClassId(data.classId) || !appearance) return null;
      return { name: data.name, classId: data.classId, appearance };
    },

    async saveAppearance(uid, appearance) {
      const validated = parseAppearance(appearance);
      if (!validated) return false;
      const ref = db.collection(COLLECTIONS.legends).doc(uid);
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.update({ appearance: validated, updatedAt: FieldValue.serverTimestamp() });
      return true;
    },

    async loadControls(uid) {
      const data = (await db.collection(COLLECTIONS.prefs).doc(uid).get()).data();
      return data?.controls ? normalizeControlPrefs(data.controls) : null;
    },

    async saveControls(uid, prefs) {
      const ref = db.collection(COLLECTIONS.prefs).doc(uid);
      // Across devices and room changes, requests can arrive out of order.
      // Never let an older browser copy roll back newer account controls.
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const raw = snap.data()?.controls;
        const saved = raw ? normalizeControlPrefs(raw) : null;
        if (saved && saved.updatedAt > prefs.updatedAt) return;
        tx.set(ref, { controls: prefs, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      });
    },

    async loadWhereabouts(uid) {
      return normalizeWhereabouts((await db.collection(COLLECTIONS.whereabouts).doc(uid).get()).data());
    },

    async saveWhereabouts(uid, change) {
      // Merge: fields not given stay as stored, and each zone's spot is kept unless this change has a new one.
      await db.collection(COLLECTIONS.whereabouts).doc(uid).set(change, { merge: true });
    },

    async loadBlocks(uid) {
      const list = (await db.collection(COLLECTIONS.blocks).doc(uid).get()).data()?.list;
      return Array.isArray(list)
        ? list.filter((b): b is { uid: string; name: string } => typeof b?.uid === "string" && typeof b?.name === "string")
        : [];
    },

    async saveBlocks(uid, list) {
      await db.collection(COLLECTIONS.blocks).doc(uid).set({ list, updatedAt: FieldValue.serverTimestamp() });
    },

    async loadFriends(uid) {
      return parseFriends((await db.collection(COLLECTIONS.friends).doc(uid).get()).data());
    },

    async updateFriends(a, b, change) {
      const refA = db.collection(COLLECTIONS.friends).doc(a);
      const refB = db.collection(COLLECTIONS.friends).doc(b);
      return db.runTransaction(async (tx) => {
        const [sa, sb] = await Promise.all([tx.get(refA), tx.get(refB)]);
        const out = change(parseFriends(sa.data()), parseFriends(sb.data()));
        if (!out.ok) return out;
        tx.set(refA, { ...out.a, updatedAt: FieldValue.serverTimestamp() });
        tx.set(refB, { ...out.b, updatedAt: FieldValue.serverTimestamp() });
        return out;
      });
    },

    async findLegend(name) {
      const key = name.trim().toLowerCase();
      if (!key || key.includes("/")) return null;
      const found = (await db.collection(COLLECTIONS.names).doc(key).get()).data();
      if (typeof found?.uid !== "string") return null;
      const legend = (await db.collection(COLLECTIONS.legends).doc(found.uid).get()).data();
      return typeof legend?.name === "string" ? { uid: found.uid, name: legend.name } : null;
    },

    async searchLegends(prefix, limit) {
      const key = prefix.trim().toLowerCase();
      if (!key || key.includes("/")) return [];
      // names/{lowercase name}: a range over the ids finds every name starting with the prefix.
      const snap = await db
        .collection(COLLECTIONS.names)
        .orderBy(FieldPath.documentId())
        .startAt(key)
        .endAt(`${key}\uf8ff`)
        .limit(limit)
        .get();
      const uids = snap.docs.map((d) => d.data().uid).filter((u): u is string => typeof u === "string");
      if (!uids.length) return [];
      const [legends, progress] = await Promise.all([
        db.getAll(...uids.map((u) => db.collection(COLLECTIONS.legends).doc(u))),
        db.getAll(...uids.map((u) => db.collection(COLLECTIONS.progress).doc(u)), { fieldMask: ["level"] }),
      ]);
      return uids.flatMap((uid, i) => {
        const l = legends[i]?.data();
        if (typeof l?.name !== "string" || !isClassId(l.classId)) return [];
        const level = progress[i]?.data()?.level;
        return [{ uid, name: l.name, classId: l.classId, level: typeof level === "number" && level >= 1 ? Math.floor(level) : 1 }];
      });
    },

    async loadStandings() {
      // Only what the boards rank by (select keeps each read small).
      const [legends, progress] = await Promise.all([
        db.collection(COLLECTIONS.legends).select("name", "classId").get(),
        db.collection(COLLECTIONS.progress).select("level", "xp", "martialRank", "deepestFloor", "records").get(),
      ]);
      const byUid = new Map(progress.docs.map((d) => [d.id, d.data()]));
      return legends.docs.flatMap((d) => {
        const l = d.data();
        if (typeof l.name !== "string" || !isClassId(l.classId)) return [];
        return [{ uid: d.id, name: l.name, classId: l.classId, progress: normalizeProgress(byUid.get(d.id)) }];
      });
    },

    async saveAdminLog(entry) {
      await db.collection(COLLECTIONS.adminLog).add({ ...entry, serverAt: FieldValue.serverTimestamp() });
    },

    async saveNpcChat(entry) {
      await db.collection(COLLECTIONS.npcChats).add({ ...entry, serverAt: FieldValue.serverTimestamp() });
    },

    async saveTransfer(t, rule) {
      const master = db.collection(COLLECTIONS.transfers).doc(t.id);
      const progress = (uid: string) => db.collection(COLLECTIONS.progress).doc(uid);
      return db.runTransaction(async (tx) => {
        const [m, pf, pt, lf, lt] = await Promise.all([
          tx.get(master),
          tx.get(progress(t.from)),
          tx.get(progress(t.to)),
          tx.get(db.collection(COLLECTIONS.legends).doc(t.from)),
          tx.get(db.collection(COLLECTIONS.legends).doc(t.to)),
        ]);
        const from = normalizeProgress(pf.data());
        const to = normalizeProgress(pt.data());
        if (m.exists) {
          const previous = m.data() as TransferRecord;
          if (!sameTransfer(previous, t)) return { ok: false as const, error: "That request was already used for a different transfer." };
          return { ok: true as const, duplicate: true, from, to };
        }
        if (t.from === t.to) return { ok: false as const, error: "You can't transfer to yourself." };
        if (!lf.exists || !lt.exists) return { ok: false as const, error: "That Legend's account is closed." };
        const out = rule(from, to);
        if (!out.ok) return out;
        const at = FieldValue.serverTimestamp();
        tx.set(progress(t.from), { ...out.from, updatedAt: at });
        tx.set(progress(t.to), { ...out.to, updatedAt: at });
        tx.create(progress(t.from).collection(COLLECTIONS.ledger).doc(`transfer-${t.id}-out`), { ...out.entryFrom, at });
        tx.create(progress(t.to).collection(COLLECTIONS.ledger).doc(`transfer-${t.id}-in`), { ...out.entryTo, at });
        tx.create(master, { ...t, serverAt: at });
        tx.set(progress(t.from).collection(COLLECTIONS.transfers).doc(t.id), t);
        tx.set(progress(t.to).collection(COLLECTIONS.transfers).doc(t.id), t);
        return { ok: true as const, duplicate: false, from: out.from, to: out.to };
      });
    },

    async sendDecorGift(gift, rule) {
      // Separate from Nexium transfers: decor gifts never create spendable currency or editable transfer ledgers.
      const marker = db.collection("decorGiftTransactions").doc(gift.id);
      const progressRef = (uid: string) => db.collection(COLLECTIONS.progress).doc(uid);
      return db.runTransaction(async (tx) => {
        const [done, sender, recipient, senderAccount, recipientAccount] = await Promise.all([
          tx.get(marker),
          tx.get(progressRef(gift.from)),
          tx.get(progressRef(gift.to)),
          tx.get(db.collection(COLLECTIONS.legends).doc(gift.from)),
          tx.get(db.collection(COLLECTIONS.legends).doc(gift.to)),
        ]);
        if (gift.from === gift.to) return { ok: false as const, error: "You cannot gift yourself furniture." };
        if (done.exists) {
          const previous = done.data();
          if (previous?.from !== gift.from || previous?.to !== gift.to || previous?.kind !== gift.kind)
            return { ok: false as const, error: "That gift request was already used for a different item." };
          return {
            ok: true as const, duplicate: true,
            from: normalizeProgress(sender.data()), to: normalizeProgress(recipient.data()),
          };
        }
        if (!senderAccount.exists || !recipientAccount.exists)
          return { ok: false as const, error: "One of these accounts has closed." };
        const outcome = rule(normalizeProgress(sender.data()), normalizeProgress(recipient.data()));
        if (!outcome.ok) return outcome;
        const at = FieldValue.serverTimestamp();
        tx.set(progressRef(gift.from), { ...outcome.from, updatedAt: at });
        tx.set(progressRef(gift.to), { ...outcome.to, updatedAt: at });
        tx.create(marker, { ...gift, at });
        return { ok: true as const, duplicate: false, from: outcome.from, to: outcome.to };
      });
    },

    async reverseTransfer(id, by, rule) {
      const master = db.collection(COLLECTIONS.transfers).doc(id);
      const progress = (uid: string) => db.collection(COLLECTIONS.progress).doc(uid);
      return db.runTransaction(async (tx) => {
        const m = await tx.get(master);
        const t = m.data() as TransferRecord | undefined;
        if (!t) return { ok: false as const, error: "No transfer with that id." };
        if (t.reversed) return { ok: false as const, error: "That transfer was already reversed." };
        const [pf, pt] = await Promise.all([tx.get(progress(t.from)), tx.get(progress(t.to))]);
        const out = rule(t, normalizeProgress(pf.data()), normalizeProgress(pt.data()));
        if (!out.ok) return out;
        const at = FieldValue.serverTimestamp();
        const reversed = { at: Date.now(), by, recovered: out.recovered ?? 0, refunded: out.refunded ?? 0 };
        tx.set(progress(t.from), { ...out.from, updatedAt: at });
        tx.set(progress(t.to), { ...out.to, updatedAt: at });
        tx.create(progress(t.from).collection(COLLECTIONS.ledger).doc(`transfer-${id}-reverse`), { ...out.entryFrom, at });
        tx.create(progress(t.to).collection(COLLECTIONS.ledger).doc(`transfer-${id}-reverse`), { ...out.entryTo, at });
        tx.update(master, { reversed });
        tx.set(progress(t.from).collection(COLLECTIONS.transfers).doc(id), { reversed }, { merge: true });
        tx.set(progress(t.to).collection(COLLECTIONS.transfers).doc(id), { reversed }, { merge: true });
        return { ok: true as const, record: { ...t, reversed }, from: out.from, to: out.to };
      });
    },

    async loadTransfers(uid, limit) {
      const snap = await db
        .collection(COLLECTIONS.progress)
        .doc(uid)
        .collection(COLLECTIONS.transfers)
        .orderBy("at", "desc")
        .limit(limit)
        .get();
      return snap.docs.map((d) => d.data() as TransferRecord);
    },

    async createPayment(p) {
      const batch = db.batch();
      batch.create(db.collection(COLLECTIONS.payments).doc(p.reference), { ...p, serverAt: FieldValue.serverTimestamp() });
      batch.create(receiptRef(p), receipt(p));
      await batch.commit();
    },

    async loadPayment(reference) {
      if (!REFERENCE.test(reference)) return null;
      const data = (await db.collection(COLLECTIONS.payments).doc(reference).get()).data();
      return data ? (data as PaymentRecord) : null;
    },

    async updatePayment(reference, patch) {
      if (!REFERENCE.test(reference)) return null;
      const ref = db.collection(COLLECTIONS.payments).doc(reference);
      return db.runTransaction(async (tx) => {
        const p = (await tx.get(ref)).data() as PaymentRecord | undefined;
        if (!p) return null;
        if (p.status === "paid") return p;
        const next: PaymentRecord = { ...p, ...patch, updatedAt: Date.now() };
        tx.set(ref, next);
        tx.set(receiptRef(next), receipt(next));
        return next;
      });
    },

    async creditPayment(reference, rule) {
      if (!REFERENCE.test(reference)) return { ok: false, error: "Unknown payment." };
      const payRef = db.collection(COLLECTIONS.payments).doc(reference);
      return db.runTransaction(async (tx) => {
        const p = (await tx.get(payRef)).data() as PaymentRecord | undefined;
        if (!p) return { ok: false as const, error: "Unknown payment." };
        if (p.status === "paid") return { ok: true as const, credited: false, payment: p, progress: null };
        const progressRef = db.collection(COLLECTIONS.progress).doc(p.uid);
        const ledgerRef = progressRef.collection(COLLECTIONS.ledger).doc(`purchase-${reference}`);
        const [snap, done, legend] = await Promise.all([
          tx.get(progressRef),
          tx.get(ledgerRef),
          tx.get(db.collection(COLLECTIONS.legends).doc(p.uid)),
        ]);
        if (!legend.exists) return { ok: false as const, error: "This account has been closed." };
        const now = Date.now();
        const paid: PaymentRecord = { ...p, status: "paid", paidAt: now, updatedAt: now };
        delete paid.note;
        // Belt and braces: a ledger entry for this reference means it was credited already.
        if (done.exists) {
          tx.set(payRef, paid);
          tx.set(receiptRef(paid), receipt(paid));
          return { ok: true as const, credited: false, payment: paid, progress: null };
        }
        const out = rule(normalizeProgress(snap.data()), p);
        if (!out.ok) return { ok: false as const, error: out.error };
        const credited: PaymentRecord = { ...paid, nexium: out.credited };
        if (out.firstPurchaseBonus > 0) credited.firstPurchaseBonus = out.firstPurchaseBonus;
        const at = FieldValue.serverTimestamp();
        tx.set(progressRef, { ...out.progress, updatedAt: at });
        if (out.entry) tx.create(ledgerRef, { ...out.entry, at });
        tx.set(payRef, credited);
        tx.set(receiptRef(credited), receipt(credited));
        return { ok: true as const, credited: true, payment: credited, progress: out.progress };
      });
    },

    async loadReceipts(uid, limit) {
      const snap = await db.collection(COLLECTIONS.receipts).doc(uid).collection("items").orderBy("createdAt", "desc").limit(limit).get();
      return snap.docs.map((d) => ({ ...(d.data() as Omit<PaymentRecord, "uid" | "legendName">), uid, legendName: "" }));
    },

    async hasPaidPurchase(uid, except) {
      const snap = await db.collection(COLLECTIONS.receipts).doc(uid).collection("items").where("status", "==", "paid").limit(2).get();
      return snap.docs.some((d) => d.id !== except);
    },

    async saveReport(report: ChatReport) {
      await db
        .collection(COLLECTIONS.reports)
        .add({ ...report, sentAt: new Date(report.sentAt), reportedAt: FieldValue.serverTimestamp() });
    },

    async changeClass(uid, opId, to, rule) {
      const ref = db.collection(COLLECTIONS.progress).doc(uid);
      const ledgerRef = ref.collection(COLLECTIONS.ledger).doc(opId);
      const legendRef = db.collection(COLLECTIONS.legends).doc(uid);
      return db.runTransaction(async (tx) => {
        const [snap, done, legend] = await Promise.all([tx.get(ref), tx.get(ledgerRef), tx.get(legendRef)]);
        const current = normalizeProgress(snap.data());
        const from = legend.data()?.classId;
        if (!legend.exists || !isClassId(from)) return { ok: false, error: "There's no Legend by that name.", progress: current };
        if (done.exists) return { ok: true, progress: current, from };
        const out = rule(current, from);
        if (!out.ok) return { ok: false, error: out.error, progress: current };
        tx.update(legendRef, { classId: to, updatedAt: FieldValue.serverTimestamp() });
        tx.set(ref, { ...out.progress, updatedAt: FieldValue.serverTimestamp() });
        tx.create(ledgerRef, {
          ...(out.entry ?? { kind: "class-change", ref: `${from}->${to}`, quantity: 1, nexium: 0, balanceAfter: out.progress.nexium }),
          at: FieldValue.serverTimestamp(),
        });
        return { ok: true, progress: out.progress, from };
      });
    },

    async claimFirst(key, holder) {
      if (!/^[a-z0-9:-]{1,80}$/.test(key)) return false;
      try {
        // create() fails if the document exists: exactly one claim wins.
        await db.collection(COLLECTIONS.firsts).doc(key).create({ uid: holder.uid, name: holder.name, party: holder.party ?? [], at: Date.now() });
        return true;
      } catch {
        return false;
      }
    },
    async loadFirsts() {
      const snap = await db.collection(COLLECTIONS.firsts).limit(200).get();
      return snap.docs.map((d) => {
        const v = d.data() as { uid?: unknown; name?: unknown; at?: unknown };
        return { key: d.id, uid: String(v.uid ?? ""), name: String(v.name ?? ""), at: typeof v.at === "number" ? v.at : 0 };
      });
    },
    async loadGuild(id) {
      if (!id || id.includes("/")) return null;
      return parseGuild((await db.collection(COLLECTIONS.guilds).doc(id).get()).data());
    },
    async guildIdOf(uid) {
      const d = (await db.collection(COLLECTIONS.guildMembers).doc(uid).get()).data();
      return typeof d?.guildId === "string" ? d.guildId : null;
    },
    async createGuild(guild, founderUid, opId, charge) {
      const guildRef = db.collection(COLLECTIONS.guilds).doc(guild.id);
      const nameRef = db.collection(COLLECTIONS.guildNames).doc(guildNameKey(guild.name));
      const memberRefs = guild.members.map((m) => db.collection(COLLECTIONS.guildMembers).doc(m.uid));
      const progressRef = db.collection(COLLECTIONS.progress).doc(founderUid);
      const ledgerRef = progressRef.collection(COLLECTIONS.ledger).doc(opId);
      const legendRef = db.collection(COLLECTIONS.legends).doc(founderUid);
      return db.runTransaction(async (tx) => {
        const [name, done, snap, legend, ...members] = await Promise.all([
          tx.get(nameRef), tx.get(ledgerRef), tx.get(progressRef), tx.get(legendRef), ...memberRefs.map((r) => tx.get(r)),
        ]);
        if (name.exists) return { ok: false as const, error: "A guild already has that name." };
        if (done.exists) return { ok: false as const, error: "That guild was already registered." };
        if (!legend.exists) return { ok: false as const, error: "This account has been closed." };
        const taken = members.findIndex((m) => m.exists);
        if (taken >= 0) return { ok: false as const, error: `${guild.members[taken]!.name} is already in a guild.` };
        const out = charge(normalizeProgress(snap.data()));
        if (!out.ok) return { ok: false as const, error: out.error };
        tx.set(progressRef, { ...out.progress, updatedAt: FieldValue.serverTimestamp() });
        tx.create(ledgerRef, { ...(out.entry ?? { marker: true }), at: FieldValue.serverTimestamp() });
        tx.create(guildRef, { ...guild, updatedAt: FieldValue.serverTimestamp() });
        tx.create(nameRef, { guildId: guild.id });
        memberRefs.forEach((r) => tx.set(r, { guildId: guild.id }));
        return { ok: true as const, progress: out.progress };
      });
    },
    async updateGuild(id, change) {
      const ref = db.collection(COLLECTIONS.guilds).doc(id);
      return db.runTransaction(async (tx) => {
        const g = parseGuild((await tx.get(ref)).data());
        if (!g) return { ok: false as const, error: "That guild no longer exists." };
        const out = change(g);
        if (!out || !out.ok) return out;
        const before = new Set(g.members.map((m) => m.uid));
        const added = out.guild.members.filter((m) => !before.has(m.uid));
        const addedRefs = added.map((m) => db.collection(COLLECTIONS.guildMembers).doc(m.uid));
        const removedRefs = (out.removed ?? []).map((uid) => db.collection(COLLECTIONS.guildMembers).doc(uid));
        const [addedSnaps, removedSnaps] = await Promise.all([Promise.all(addedRefs.map((r) => tx.get(r))), Promise.all(removedRefs.map((r) => tx.get(r)))]);
        const clash = addedSnaps.findIndex((s) => s.exists && s.data()?.guildId !== id);
        if (clash >= 0) return { ok: false as const, error: `${added[clash]!.name} is already in a guild.` };
        addedRefs.forEach((r) => tx.set(r, { guildId: id }));
        removedRefs.forEach((r, i) => {
          if (removedSnaps[i]!.data()?.guildId === id) tx.delete(r);
        });
        if (out.disband) {
          tx.delete(ref);
          tx.delete(db.collection(COLLECTIONS.guildNames).doc(guildNameKey(g.name)));
        } else tx.set(ref, { ...out.guild, updatedAt: FieldValue.serverTimestamp() });
        return out;
      });
    },
    async mutate(uid, opId, rule): Promise<MutationResult> {
      const ref = db.collection(COLLECTIONS.progress).doc(uid);
      const ledgerRef = opId ? ref.collection(COLLECTIONS.ledger).doc(opId) : null;
      const legendRef = db.collection(COLLECTIONS.legends).doc(uid);
      return db.runTransaction(async (tx) => {
        const [snap, done, legend] = await Promise.all([
          tx.get(ref),
          ledgerRef ? tx.get(ledgerRef) : Promise.resolve(null),
          tx.get(legendRef),
        ]);
        const current = normalizeProgress(snap.data());
        // A closed account (no Legend any more) never gets progress written back.
        if (!legend.exists) return { ok: false, error: "This account has been closed.", progress: current };
        if (done?.exists) return { ok: true, progress: current, duplicate: true };
        const out = rule(current);
        if (!out.ok) return { ok: false, error: out.error, progress: current };
        if (out.changed) {
          // A full overwrite: normalizeProgress carries every known field.
          tx.set(ref, { ...out.progress, updatedAt: FieldValue.serverTimestamp() });
          // Even gear-only/checkpoint mutations need a durable replay marker.
          if (ledgerRef) tx.create(ledgerRef, { ...(out.entry ?? { marker: true }), at: FieldValue.serverTimestamp() });
        }
        return { ok: true, progress: out.progress };
      });
    },
  };
}
