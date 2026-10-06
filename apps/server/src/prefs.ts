// A player's controls (key bindings, sprint and crouch modes), saved to their
// account so they follow them to any device. Clients ask the game server to
// save them (prefs/{uid} is closed to clients like everything else the server
// keeps); the server cleans them first (shared controls.ts).

import type { Client, Room } from "@colyseus/core";
import { CONTROLS_MESSAGES, normalizeControlPrefs, type SaveControlsRequest, type SaveControlsResponse } from "@eternal-nexus/shared";
import { getServices } from "./services";

/** Least time between two saves from one connection, ms. */
const SAVE_GAP_MS = 1500;
/** Bigger than any real set of bindings: refuse anything larger before reading it. */
const MAX_JSON = 2000;

const lastSave = new WeakMap<Client, number>();

export function registerControlsHandlers(room: Room, uidOf: (client: Client) => string | undefined) {
  room.onMessage(CONTROLS_MESSAGES.save, async (client, m: SaveControlsRequest): Promise<SaveControlsResponse> => {
    const uid = uidOf(client);
    if (!uid) return { ok: false, error: "Not signed in." };
    const now = Date.now();
    if (now - (lastSave.get(client) ?? 0) < SAVE_GAP_MS) return { ok: false, error: "Saving too often; try again in a moment." };
    let size = 0;
    try {
      size = JSON.stringify(m?.prefs ?? null).length;
    } catch {
      return { ok: false, error: "Bad request." };
    }
    if (!m?.prefs || size > MAX_JSON) return { ok: false, error: "Bad request." };
    lastSave.set(client, now);
    const prefs = normalizeControlPrefs(m.prefs);
    try {
      await getServices().store.saveControls(uid, prefs);
      return { ok: true, prefs };
    } catch (e) {
      console.error("saving controls failed", e);
      return { ok: false, error: "The server couldn't save your controls. They're kept in this browser for now." };
    }
  });
}

/** The saved controls, or null (never saved, or the store couldn't be read: the browser's copy is used). */
export async function loadControls(uid: string) {
  try {
    return await getServices().store.loadControls(uid);
  } catch (e) {
    console.error("loading controls failed", e);
    return null;
  }
}
