// Aetheria hub room — Phase 1 skeleton.
//
// Clients join with their Firebase ID token. The server verifies it, loads the
// Legend from Firestore and adds them to the shared state. Movement, NPCs and
// shops arrive in Phase 2.

import { Room, type AuthContext, type Client } from "@colyseus/core";
import { schema, t, type SchemaType } from "@colyseus/schema";
import { COLLECTIONS, isClassId, parseAppearance, type LegendDoc } from "@eternal-nexus/shared";
import { adminAuth, adminDb } from "../firebaseAdmin";

export const LegendPresence = schema(
  {
    uid: t.string(),
    name: t.string(),
    classId: t.string(),
    /** Compact appearance recipe, JSON-encoded. */
    appearance: t.string(),
    x: t.number(),
    z: t.number(),
  },
  "LegendPresence",
);
export type LegendPresence = SchemaType<typeof LegendPresence>;

export const AetheriaState = schema(
  {
    legends: t.map(LegendPresence),
  },
  "AetheriaState",
);
export type AetheriaState = SchemaType<typeof AetheriaState>;

interface AuthData {
  uid: string;
  legend: Pick<LegendDoc, "name" | "classId" | "appearance">;
}

export class AetheriaRoom extends Room<{ state: AetheriaState }> {
  override maxClients = 100;
  override state = new AetheriaState();

  override async onAuth(_client: Client, _options: unknown, context: AuthContext): Promise<AuthData> {
    if (!context.token) throw new Error("Missing auth token");
    const decoded = await adminAuth().verifyIdToken(context.token);
    const snap = await adminDb().collection(COLLECTIONS.legends).doc(decoded.uid).get();
    const data = snap.data();
    const appearance = parseAppearance(data?.appearance);
    if (!data || typeof data.name !== "string" || !isClassId(data.classId) || !appearance) {
      throw new Error("No Legend for this account yet");
    }
    return { uid: decoded.uid, legend: { name: data.name, classId: data.classId, appearance } };
  }

  override onJoin(client: Client, _options: unknown, auth: AuthData) {
    const presence = new LegendPresence();
    presence.uid = auth.uid;
    presence.name = auth.legend.name;
    presence.classId = auth.legend.classId;
    presence.appearance = JSON.stringify(auth.legend.appearance);
    presence.x = 0;
    presence.z = 0;
    this.state.legends.set(client.sessionId, presence);
  }

  override onLeave(client: Client) {
    this.state.legends.delete(client.sessionId);
  }
}
