// Messages between the web client and the Aetheria hub room (apps/server).
// The server is authoritative: it checks every request against the Legend's
// class, position and saved progress before anything is charged or granted.

import type { GearSlot, NpcId } from "./economy";
import type { ProgressDoc } from "./legend";

export const AETHERIA_ROOM = "aetheria";

/** Fastest a Legend walks, metres per second. The server rejects faster movement. */
export const WALK_SPEED = 2.6;

/** How often the client sends its position while moving, per second. */
export const MOVE_SEND_RATE = 10;

/** Client → server: where the Legend is now (fire-and-forget, ~10/s while moving). */
export interface MoveMessage {
  x: number;
  z: number;
  rotY: number;
  moving: boolean;
}

/** Client → server requests (sent with room.request, answered with a {@link HubResponse}). */
export interface LearnSkillRequest {
  skillId: string;
  /** Client-generated id; repeating it never charges twice. */
  requestId: string;
}

export interface BuyItemRequest {
  itemId: string;
  quantity: number;
  requestId: string;
}

export type EquipRequest = { itemId: string } | { slot: GearSlot; itemId: null };

export interface TravelRequest {
  npcId: NpcId;
}

export type HubResponse = { ok: true; progress: ProgressDoc } | { ok: false; error: string; progress?: ProgressDoc };

/** Answer to the "hello" request the client makes right after joining. */
export interface WelcomeMessage {
  x: number;
  z: number;
  rotY: number;
  progress: ProgressDoc;
}

/** Sent when the server rejected a move; the client jumps back to this spot. */
export interface SnapMessage {
  x: number;
  z: number;
}

export const HUB_MESSAGES = {
  move: "move",
  learn: "learn",
  buy: "buy",
  equip: "equip",
  travel: "travel",
  hello: "hello",
  snap: "snap",
} as const;

/** Request ids: 8–64 URL-safe characters. */
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
