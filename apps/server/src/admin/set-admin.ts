// Owner-only: give an account the `admin` custom claim (the in-game owner
// tools: jump to a floor, grant Nexium, refill HP and mana), or take it away.
// Uses the Firebase Admin key, so only someone holding FIREBASE_SERVICE_ACCOUNT
// can run it. Run from GitHub (Actions → "Set an admin", see docs/setup.md) or locally:
//
//   FIREBASE_SERVICE_ACCOUNT='{…}' npm run set-admin -w @eternal-nexus/server -- --account <uid | email | Legend name>
//       → shows whether the account is an admin now (nothing is changed)
//   … -- --account <…> --yes            → makes it an admin
//   … -- --account <…> --remove --yes   → takes admin away
//   add --quiet to print no Legend name (the GitHub workflow uses this: the repo's logs are public)
//
// Custom claims sit in the sign-in token, so the change takes effect the next
// time that account signs in (sign out and back in), or within the hour.
// Other claims (the 18+ `adult` claim) are kept.

import { ADMIN_CLAIM, COLLECTIONS } from "@eternal-nexus/shared";
import { adminAuth, adminDb } from "../firebaseAdmin";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1]?.trim() : undefined;
};

async function findUid(account: string): Promise<string | null> {
  const auth = adminAuth();
  const get = async (fn: () => Promise<{ uid: string }>) => {
    try {
      return (await fn()).uid;
    } catch (e) {
      if ((e as { code?: string }).code === "auth/user-not-found") return null;
      throw e;
    }
  };
  if (account.includes("@")) return get(() => auth.getUserByEmail(account));
  const byUid = await get(() => auth.getUser(account));
  if (byUid) return byUid;
  const name = (await adminDb().collection(COLLECTIONS.names).doc(account.toLowerCase()).get()).data();
  return typeof name?.uid === "string" ? get(() => auth.getUser(name.uid)) : null;
}

async function main() {
  const account = value("account");
  if (!account) {
    console.error("Usage: set-admin --account <uid | email | Legend name> [--remove] [--yes] [--quiet]");
    process.exit(2);
  }
  const uid = await findUid(account);
  if (!uid) {
    console.error("No sign-in account found for that uid, email or Legend name. Nothing was changed.");
    process.exit(1);
  }
  const auth = adminAuth();
  const user = await auth.getUser(uid);
  const claims = { ...(user.customClaims ?? {}) };
  const legend = (await adminDb().collection(COLLECTIONS.legends).doc(uid).get()).data();
  const isAdmin = claims[ADMIN_CLAIM] === true;
  const remove = flag("remove");
  console.log(`Account ${uid}`);
  console.log(`  Legend: ${typeof legend?.name !== "string" ? "(none yet)" : flag("quiet") ? "(yes)" : legend.name}`);
  console.log(`  Admin now: ${isAdmin ? "yes" : "no"}`);

  if (!flag("yes")) {
    console.log(`\nDry run: nothing was changed. Run again with --yes to ${remove ? "remove admin from" : "make admin"} this account.`);
    return;
  }
  if (remove) delete claims[ADMIN_CLAIM];
  else claims[ADMIN_CLAIM] = true;
  await auth.setCustomUserClaims(uid, claims);
  console.log(
    `\nDone: admin ${remove ? "removed" : "granted"}. Sign out of the game and sign back in on that account for it to take effect (or wait up to an hour).`,
  );
}

main().catch((e) => {
  console.error("Failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
