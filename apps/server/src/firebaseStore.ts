// Firestore-backed LegendStore. Every change to progress runs in a Firestore
// transaction through the Admin SDK (which is exempt from security rules; the
// rules block clients from these documents entirely).

import { FieldValue } from "firebase-admin/firestore";
import { ADMIN_CLAIM, ADULT_CLAIM, COLLECTIONS, isClassId, normalizeProgress, parseAppearance } from "@eternal-nexus/shared";
import { firestoreAccounts } from "./firebaseAccounts";
import { adminAuth, adminDb } from "./firebaseAdmin";
import { parseFriends, type ChatReport, type LegendStore, type MutationResult, type Services } from "./services";

export function firebaseServices(): Services {
  return {
    async verifyToken(token) {
      // checkRevoked: a closed account's tokens stop working at once.
      const decoded = await adminAuth().verifyIdToken(token, true);
      return {
        uid: decoded.uid,
        email: decoded.email ?? null,
        adult: decoded[ADULT_CLAIM] === true,
        admin: decoded[ADMIN_CLAIM] === true,
      };
    },
    store: firestoreStore(),
    accounts: firestoreAccounts(),
  };
}

function firestoreStore(): LegendStore {
  const db = adminDb();
  return {
    async loadLegend(uid) {
      const data = (await db.collection(COLLECTIONS.legends).doc(uid).get()).data();
      const appearance = parseAppearance(data?.appearance);
      if (!data || typeof data.name !== "string" || !isClassId(data.classId) || !appearance) return null;
      return { name: data.name, classId: data.classId, appearance };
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

    async saveAdminLog(entry) {
      await db.collection(COLLECTIONS.adminLog).add({ ...entry, serverAt: FieldValue.serverTimestamp() });
    },

    async saveReport(report: ChatReport) {
      await db
        .collection(COLLECTIONS.reports)
        .add({ ...report, sentAt: new Date(report.sentAt), reportedAt: FieldValue.serverTimestamp() });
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
        if (done?.exists) return { ok: true, progress: current };
        const out = rule(current);
        if (!out.ok) return { ok: false, error: out.error, progress: current };
        if (out.changed) {
          // A full overwrite: normalizeProgress carries every known field.
          tx.set(ref, { ...out.progress, updatedAt: FieldValue.serverTimestamp() });
          if (ledgerRef && out.entry) tx.create(ledgerRef, { ...out.entry, at: FieldValue.serverTimestamp() });
        }
        return { ok: true, progress: out.progress };
      });
    },
  };
}
