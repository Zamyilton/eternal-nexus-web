import { flushInsights } from "./insights";
import { purgeExpiredAgeBlocks } from "./firebaseAccounts";
import { firebaseServices } from "./firebaseStore";
import { isFirebaseConfigured } from "./firebaseAdmin";
import { makeServer, originPatterns } from "./server";
import { setServicesFactory } from "./services";

const port = Number(process.env.PORT ?? 2567);

setServicesFactory(firebaseServices);
const server = makeServer();
await server.listen(port);
console.log(`Eternal Nexus game server listening on :${port}`);
if (!isFirebaseConfigured()) console.warn("Firebase Admin is not configured: players can't join until FIREBASE_SERVICE_ACCOUNT is set.");
if (originPatterns.length === 0) console.warn("ALLOWED_ORIGINS is empty: any website may connect (sign-in is still required).");

// Expired under-18 email blocks are deleted on start and twice a day.
if (isFirebaseConfigured()) {
  const purge = () =>
    purgeExpiredAgeBlocks()
      .then((n) => n > 0 && console.log(`Removed ${n} expired age block(s).`))
      .catch((e: unknown) => console.warn("Couldn't purge expired age blocks:", e instanceof Error ? e.message : e));
  void purge();
  setInterval(purge, 12 * 60 * 60 * 1000).unref();
}

// The host stops the server when it sleeps or redeploys: save the insights counted since the last minute's write.
server.onBeforeShutdown(() => flushInsights());
