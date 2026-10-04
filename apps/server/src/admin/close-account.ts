// Owner-only: close a Legend's account and delete its data (for example when
// you learn the player is under 18). Uses the Firebase Admin key, so only
// someone holding FIREBASE_SERVICE_ACCOUNT can run it. Run from GitHub
// (Actions → "Close an account", see docs/setup.md) or locally:
//
//   FIREBASE_SERVICE_ACCOUNT='{…}' npm run close-account -w @eternal-nexus/server -- --account <uid | email | Legend name>
//       → shows what would be deleted (nothing is changed)
//   … -- --account <…> --yes
//       → deletes it
//   add --no-block to skip the 30-day block on the email address signing up again
//   add --quiet to print no Legend name (the GitHub workflow uses this: the repo's logs are public)
//
// Deletes: the sign-in account, legends/{uid}, the name reservation,
// progress/{uid} with its ledger, accounts/{uid} (date of birth), and chat
// reports sent by or about them. Prints no email addresses.

import { AGE_BLOCK_DAYS, COLLECTIONS } from "@eternal-nexus/shared";
import { emailHash } from "../account/age";
import { closeAccount, firestoreAccounts } from "../firebaseAccounts";
import { adminAuth, adminDb } from "../firebaseAdmin";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1]?.trim() : undefined;
};

async function findUid(account: string): Promise<{ uid: string; email: string | null } | null> {
  const auth = adminAuth();
  const get = async (fn: () => Promise<{ uid: string; email?: string }>) => {
    try {
      const u = await fn();
      return { uid: u.uid, email: u.email ?? null };
    } catch (e) {
      if ((e as { code?: string }).code === "auth/user-not-found") return null;
      throw e;
    }
  };
  if (account.includes("@")) return get(() => auth.getUserByEmail(account));
  const byUid = await get(() => auth.getUser(account));
  if (byUid) return byUid;
  // A Legend name: names/{lower} → uid (the sign-in account may already be gone).
  const name = (await adminDb().collection(COLLECTIONS.names).doc(account.toLowerCase()).get()).data();
  if (typeof name?.uid !== "string") return null;
  return (await get(() => auth.getUser(name.uid))) ?? { uid: name.uid, email: null };
}

async function main() {
  const account = value("account");
  if (!account) {
    console.error("Usage: close-account --account <uid | email | Legend name> [--yes] [--no-block]");
    process.exit(2);
  }
  const found = await findUid(account);
  if (!found) {
    console.error("No account found for that uid, email or Legend name. Nothing was changed.");
    process.exit(1);
  }
  const db = adminDb();
  const quiet = flag("quiet");
  const legend = (await db.collection(COLLECTIONS.legends).doc(found.uid).get()).data();
  const declared = (await db.collection(COLLECTIONS.accounts).doc(found.uid).get()).exists;
  console.log(`Account ${found.uid}`);
  console.log(`  Legend: ${typeof legend?.name !== "string" ? "(none)" : quiet ? "(yes)" : legend.name}`);
  console.log(`  Age declared: ${declared ? "yes" : "no"}`);
  console.log(`  Has an email: ${found.email ? "yes" : "no"}`);

  if (!flag("yes")) {
    console.log("\nDry run: nothing was changed. Run again with --yes to close this account and delete its data.");
    return;
  }

  if (found.email && !flag("no-block")) {
    const until = new Date(Date.now() + AGE_BLOCK_DAYS * 24 * 60 * 60 * 1000);
    await firestoreAccounts().blockEmail(emailHash(found.email), until);
    console.log(`  Email blocked from signing up again until ${until.toISOString().slice(0, 10)} (only a hash is stored).`);
  }
  const summary = await closeAccount(found.uid);
  const legendNote = !summary.legendName ? "(none)" : quiet ? "yes" : summary.legendName;
  console.log(
    `\nClosed. Legend deleted: ${legendNote}; chat reports deleted: ${summary.reportsDeleted}; sign-in account deleted: ${summary.authUserDeleted ? "yes" : "already gone"}.`,
  );
}

main().catch((e) => {
  console.error("Failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
