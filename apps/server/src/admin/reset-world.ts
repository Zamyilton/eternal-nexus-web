// Owner-only: start the world over. Every account without the `admin` claim
// is closed and its data deleted; every admin keeps their sign-in and their
// Legend (name, look, class) but starts again from nothing (level 1, floor 1,
// no Nexium, gear, skills, house or friends). Guilds, server firsts (First
// Blood, Legendary Skill holders) and transfer records go too.
//
// Kept on purpose: payments/{reference} (Paystack records, for refunds and
// disputes), adminLog, and ageBlocks (under-18 sign-up blocks).
//
// Run from GitHub (Actions → "Reset the world") or locally:
//   FIREBASE_SERVICE_ACCOUNT='{…}' npm run reset-world -w @eternal-nexus/server
//       → shows what would happen (nothing is changed)
//   … -- --yes                  → does it (refused if anyone but an admin has paid)
//   … -- --yes --include-paid   → does it even if players have bought Nexium
// Prints counts only: no emails, names or UIDs (the repo's logs are public).

import { ADMIN_CLAIM, COLLECTIONS } from "@eternal-nexus/shared";
import { closeAccount } from "../firebaseAccounts";
import { adminAuth, adminDb } from "../firebaseAdmin";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);

/** Collections that hold shared world state (not tied to one kept account). */
const WORLD = [COLLECTIONS.guilds, COLLECTIONS.guildMembers, COLLECTIONS.guildNames, COLLECTIONS.firsts, COLLECTIONS.transfers, "decorGiftTransactions"] as const;
/** Per-Legend documents an admin loses (their Legend and sign-in stay). */
const ADMIN_RESET = [COLLECTIONS.friends, COLLECTIONS.whereabouts, COLLECTIONS.blocks] as const;

async function main() {
  const auth = adminAuth();
  const db = adminDb();

  // Everyone who can sign in, and who of them is an admin.
  const admins = new Set<string>();
  const others = new Set<string>();
  let page: string | undefined;
  do {
    const res = await auth.listUsers(1000, page);
    for (const u of res.users) (u.customClaims?.[ADMIN_CLAIM] === true ? admins : others).add(u.uid);
    page = res.pageToken;
  } while (page);
  // Legends and saves whose sign-in account is already gone.
  for (const col of [COLLECTIONS.legends, COLLECTIONS.progress, COLLECTIONS.accounts]) {
    for (const ref of await db.collection(col).listDocuments()) if (!admins.has(ref.id)) others.add(ref.id);
  }

  const paid = await db.collection(COLLECTIONS.payments).where("status", "==", "paid").get();
  const paidByPlayers = paid.docs.filter((d) => !admins.has(String(d.data().uid ?? ""))).length;
  const worldCounts = await Promise.all(WORLD.map(async (c) => [c, (await db.collection(c).listDocuments()).length] as const));

  console.log(`Admins kept (progress reset to the start): ${admins.size}`);
  console.log(`Accounts to close and delete: ${others.size}`);
  console.log(`Paid Nexium purchases by those accounts: ${paidByPlayers}`);
  for (const [c, n] of worldCounts) console.log(`  ${c}: ${n} document(s) to delete`);

  if (admins.size === 0) {
    console.error("\nNo account has the admin claim, so this would delete everyone, you included. Nothing was changed. Run \"Set an admin\" first.");
    process.exit(1);
  }
  if (!flag("yes")) {
    console.log("\nDry run: nothing was changed.");
    return;
  }
  if (paidByPlayers > 0 && !flag("include-paid")) {
    console.error(
      `\n${paidByPlayers} purchase(s) of Nexium with real money belong to accounts this would delete. Nothing was changed. ` +
        "If you're sure (for example they were test payments), run again with the paid option.",
    );
    process.exit(1);
  }

  let closed = 0;
  for (const uid of others) {
    await closeAccount(uid);
    closed++;
    if (closed % 25 === 0) console.log(`  closed ${closed}/${others.size}`);
  }
  console.log(`Closed ${closed} account(s).`);

  for (const uid of admins) {
    // Progress (with its ledger) goes; the game server makes a fresh one on the next sign-in.
    await db.recursiveDelete(db.collection(COLLECTIONS.progress).doc(uid));
    for (const c of ADMIN_RESET) await db.collection(c).doc(uid).delete();
  }
  console.log(`Reset ${admins.size} admin(s) to a fresh start.`);

  for (const c of WORLD) await db.recursiveDelete(db.collection(c));
  console.log("Cleared guilds, server firsts and transfer records.");
  console.log("\nDone. Restart the game server now so no one's old progress is still held in memory.");
}

main().catch((e) => {
  console.error("Failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
