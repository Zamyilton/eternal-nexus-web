// The 18+ age check and account closure, in Firestore and Firebase Auth.
//
//   accounts/{uid}           self-declared date of birth + server time of the declaration
//   ageBlocks/{sha256(email)} stops an under-18 from signing straight back up; expires
//   custom claim `adult`      what the Firestore rules and game rooms check
//
// Clients can't read or write any of it (firestore.rules); only the game
// server (Admin SDK) and the owner's close-account script use this file.

import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { ADMIN_CLAIM, ADULT_CLAIM, COLLECTIONS, type AgeDeclarationMethod } from "@eternal-nexus/shared";
import { adminAuth, adminDb } from "./firebaseAdmin";
import { parseFriends, type AccountStore, type CloseSummary, type FriendEntry } from "./services";

export function firestoreAccounts(): AccountStore {
  const db = adminDb();
  const auth = adminAuth();

  const setAdultClaim = async (uid: string) => {
    const user = await auth.getUser(uid);
    await auth.setCustomUserClaims(uid, { ...(user.customClaims ?? {}), [ADULT_CLAIM]: true });
  };

  return {
    async getDeclaration(uid) {
      const data = (await db.collection(COLLECTIONS.accounts).doc(uid).get()).data();
      return typeof data?.dateOfBirth === "string" ? { dateOfBirth: data.dateOfBirth } : null;
    },

    async recordAdult(uid, dateOfBirth, method: AgeDeclarationMethod) {
      // create(): a date of birth is declared once and never overwritten.
      await db.collection(COLLECTIONS.accounts).doc(uid).create({ dateOfBirth, method, declaredAt: FieldValue.serverTimestamp() });
      await setAdultClaim(uid);
    },

    confirmAdultClaim: setAdultClaim,

    async isEmailBlocked(emailHash) {
      const ref = db.collection(COLLECTIONS.ageBlocks).doc(emailHash);
      const until = (await ref.get()).data()?.until;
      if (!(until instanceof Timestamp)) return false;
      if (until.toMillis() > Date.now()) return true;
      await ref.delete(); // expired: keep nothing longer than needed
      return false;
    },

    async blockEmail(emailHash, until) {
      await db
        .collection(COLLECTIONS.ageBlocks)
        .doc(emailHash)
        .set({ until: Timestamp.fromDate(until) });
    },

    closeAccount: (uid) => closeAccount(uid),
    async excludedFromBoards() {
      const out = new Set<string>();
      const [closed, banned] = await Promise.all([
        db.collection(COLLECTIONS.accounts).where("closed", "==", true).select().get(),
        db.collection(COLLECTIONS.accounts).where("banned", "==", true).select().get(),
      ]);
      for (const d of [...closed.docs, ...banned.docs]) out.add(d.id);
      // Owner accounts carry the `admin` claim in Firebase Auth (set-admin.ts), a page of a thousand at a time.
      let page: string | undefined;
      do {
        const res = await auth.listUsers(1000, page);
        for (const u of res.users) if (u.customClaims?.[ADMIN_CLAIM] === true || u.disabled) out.add(u.uid);
        page = res.pageToken;
      } while (page);
      return [...out];
    },
    async createdAt(uid) {
      try {
        const t = Date.parse((await auth.getUser(uid)).metadata.creationTime);
        return Number.isFinite(t) ? t : null;
      } catch {
        return null;
      }
    },
  };
}

/** Deletes expired under-18 email blocks (the privacy policy promises they go after AGE_BLOCK_DAYS). */
export async function purgeExpiredAgeBlocks(): Promise<number> {
  const db = adminDb();
  const snap = await db.collection(COLLECTIONS.ageBlocks).where("until", "<", Timestamp.now()).limit(500).get();
  await Promise.all(snap.docs.map((d) => d.ref.delete()));
  return snap.size;
}

/**
 * Deletes a Legend's account and everything tied to it: the sign-in account,
 * their Legend and name, progress and its ledger, their age declaration, their
 * conversations with Denizens, and chat reports they sent or that quote them.
 * Safe to run twice.
 */
export async function closeAccount(uid: string): Promise<CloseSummary> {
  const db = adminDb();
  const auth = adminAuth();

  // Deny stale-token Firestore access before deleting any identity/progress.
  await db.collection(COLLECTIONS.accounts).doc(uid).set({ closed: true }, { merge: true });
  try {
    await auth.updateUser(uid, { disabled: true });
    await auth.revokeRefreshTokens(uid);
  } catch (e) {
    if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
  }

  const legendRef = db.collection(COLLECTIONS.legends).doc(uid);
  const legend = (await legendRef.get()).data();
  const legendName = typeof legend?.name === "string" ? legend.name : null;
  if (legendName) {
    const nameRef = db.collection(COLLECTIONS.names).doc(legendName.toLowerCase());
    if ((await nameRef.get()).data()?.uid === uid) await nameRef.delete();
  }
  await legendRef.delete();
  // Progress and its ledger subcollection.
  await db.recursiveDelete(db.collection(COLLECTIONS.progress).doc(uid));
  await db.collection(COLLECTIONS.accounts).doc(uid).delete();
  await db.collection(COLLECTIONS.blocks).doc(uid).delete();
  await db.collection(COLLECTIONS.prefs).doc(uid).delete();
  await db.collection(COLLECTIONS.whereabouts).doc(uid).delete();
  // Friends: off everyone else's list and requests too, then their own document.
  const friendsRef = db.collection(COLLECTIONS.friends).doc(uid);
  const mine = parseFriends((await friendsRef.get()).data());
  const others = new Set([...mine.friends, ...mine.incoming, ...mine.outgoing].map((f) => f.uid));
  for (const other of others) {
    const ref = db.collection(COLLECTIONS.friends).doc(other);
    await db.runTransaction(async (tx) => {
      const doc = parseFriends((await tx.get(ref)).data());
      const keep = (list: FriendEntry[]) => list.filter((f) => f.uid !== uid);
      tx.set(ref, {
        friends: keep(doc.friends),
        incoming: keep(doc.incoming),
        outgoing: keep(doc.outgoing),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
  }
  await friendsRef.delete();
  // Purchase receipts (the server-only payments records stay, for refunds and disputes).
  await db.recursiveDelete(db.collection(COLLECTIONS.receipts).doc(uid));

  // Questions they typed to Denizens.
  const talks = await db.collection(COLLECTIONS.npcChats).where("uid", "==", uid).get();
  await Promise.all(talks.docs.map((d) => d.ref.delete()));

  let reportsDeleted = 0;
  for (const field of ["senderUid", "reporterUid"] as const) {
    const snap = await db.collection(COLLECTIONS.reports).where(field, "==", uid).get();
    await Promise.all(snap.docs.map((d) => d.ref.delete()));
    reportsDeleted += snap.size;
  }

  let authUserDeleted = false;
  try {
    await auth.deleteUser(uid);
    authUserDeleted = true;
  } catch (e) {
    if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
  }
  return { uid, legendName, reportsDeleted, authUserDeleted };
}
