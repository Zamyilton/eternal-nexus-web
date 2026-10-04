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
