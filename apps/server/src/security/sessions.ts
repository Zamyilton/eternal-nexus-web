import type { Client, Room } from "@colyseus/core";
import { getServices } from "../services";

export interface SessionIdentity {
  uid: string;
  token: string;
}

/** Revocation, deletion, expiry and removed adult claims end live sessions too. */
export async function sessionValid(identity: SessionIdentity): Promise<boolean> {
  try {
    const user = await getServices().verifyToken(identity.token);
    return user.uid === identity.uid && user.adult;
  } catch {
    return false;
  }
}

/** Use the room clock so disposal cancels the timer. Never overlap checks. */
export function monitorSessions(room: Room, identityOf: (client: Client) => SessionIdentity | undefined) {
  const checking = new Set<string>();
  room.clock.setInterval(() => {
    for (const client of room.clients) {
      const identity = identityOf(client);
      if (!identity || checking.has(client.sessionId)) continue;
      checking.add(client.sessionId);
      void sessionValid(identity).then((valid) => {
        if (!valid && identityOf(client) === identity) client.leave(4003, "Sign in again");
      }).finally(() => checking.delete(client.sessionId));
    }
  }, 60_000);
}
