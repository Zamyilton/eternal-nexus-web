// Messages between the web client and the Aetheria hub room (apps/server).
// The server is authoritative: it checks every request against the Legend's
// class, position and saved progress before anything is charged or granted.

import type { NpcId } from "./economy";
import type { GearSlot } from "./growth/gear";
import type { ProgressDoc } from "./legend";
import type { ControlPrefs } from "./controls";
import type { Arrival } from "./world/zones";

export const AETHERIA_ROOM = "aetheria";

/** Join options for the hub: Legends coming back from Terra arrive at the Portal Gate. */
export interface HubJoinOptions {
  arrive?: "portal";
}

/** Walking speed, metres per second. */
export const WALK_SPEED = 2.6;
/** Sprinting speed (Shift held, or the Sprint toggle on phones). The server refuses anything faster. */
export const SPRINT_SPEED = 4.6;
/** Jump: upward speed at take-off (m/s) and gravity (m/s²). About 1 m high, 0.65 s in the air. */
export const JUMP_VELOCITY = 6.5;
export const GRAVITY = 20;
export const JUMP_HEIGHT = (JUMP_VELOCITY * JUMP_VELOCITY) / (2 * GRAVITY);
export const JUMP_AIR_TIME = (2 * JUMP_VELOCITY) / GRAVITY;

/** How often the client sends its position while moving, per second (faster mid-jump). */
export const MOVE_SEND_RATE = 10;
export const MOVE_SEND_RATE_AIR = 15;

/*
 * Interest management in Aetheria (mobile data is expensive): each player is
 * sent only the Legends near them. Within NEAR metres their movement arrives
 * every patch; between NEAR and FAR only a coarse position, every
 * FAR_UPDATE_MS; beyond FAR nothing (just the count online). A Legend leaves
 * a range a few metres further out than they enter it, so nobody flickers at
 * the edge.
 */
export const AETHERIA_PATCH_MS = 100;
export const AETHERIA_NEAR = 22;
/** At most this many Legends get full-rate movement (the nearest); in a crowd the rest are coarse. */
export const AETHERIA_NEAR_MAX = 16;
export const AETHERIA_FAR = 64;
export const AETHERIA_FAR_UPDATE_MS = 500;
export const INTEREST_HYSTERESIS = 6;
/** Seconds a dropped connection keeps its place in Aetheria (the Legend stays standing meanwhile). */
export const HUB_RECONNECT_SECONDS = 60;

/** 0 standing, 1 walking, 2 sprinting. */
export type Gait = 0 | 1 | 2;

/** Client → server: where the Legend is now (fire-and-forget, ~10/s while moving). */
export interface MoveMessage {
  x: number;
  z: number;
  /** Height above the ground (jumping). */
  y: number;
  rotY: number;
  gait: Gait;
  /** In the air (jumping or falling). */
  air: boolean;
  /** Crouched (standing or sneaking). */
  crouch?: boolean;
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

/** Equip an owned piece (its slot comes from the piece), or empty a slot. */
export type EquipRequest = { gearId: string } | { slot: GearSlot; gearId: null };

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
  /** The last few chat lines, so a new arrival sees the conversation. */
  recentChat: ChatLine[];
  /** Why they're standing here: back where they left off, the plaza, or the Portal Gate. */
  arrival?: Arrival["kind"];
  /** Their controls saved to the account (null: never saved). */
  controls?: ControlPrefs | null;
}

/* ---------- Chat ---------- */

/** Longest chat message, in characters. The server refuses longer ones. */
export const CHAT_MAX_LENGTH = 150;

/** Client → server (room.request): say something. Answered with {@link ChatResponse}. */
export interface ChatSendRequest {
  text: string;
}
export type ChatResponse = { ok: true } | { ok: false; error: string };

/**
 * Where a chat line belongs (its tab):
 *  room    said aloud in the room you're in (Aetheria, or your dungeon run), and system lines;
 *  whisper a private message between two Legends;
 *  party   your party's chat, wherever its members are.
 */
export type ChatChannel = "room" | "whisper" | "party";

/** Server → everyone: one line of chat, already filtered by the server. */
export interface ChatLine {
  /** Server-made id (used to report a message). */
  id: string;
  kind: "say" | "system";
  /** Missing means "room" (older servers). */
  channel?: ChatChannel;
  /** Whispers: who it was sent to (the sender is `name`). */
  to?: string;
  /** Speaker's session, for the speech bubble (absent for system lines). */
  sessionId?: string;
  /** Speaker's Legend name (names are unique; muting uses it). */
  name?: string;
  text: string;
  /** Server time, epoch ms. */
  at: number;
}

/** Client → server (room.request): report a chat line. */
export interface ReportRequest {
  messageId: string;
  reason?: string;
}
export type ReportResponse = { ok: true } | { ok: false; error: string };

/** How long a speech bubble stays above a Legend's head, ms. */
export const BUBBLE_MS = 6000;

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
  chat: "chat",
  chatLine: "chatLine",
  report: "report",
  /** A new Legend closed their first-visit controls card: never show it again. */
  controlsSeen: "controlsSeen",
  /** Start an emote (emotes.ts EmoteRequest). */
  emote: "emote",
  /** Sit on a bench seat (SitRequest), or get up ("stand"). */
  sit: "sit",
  stand: "stand",
  /** A dodge roll (DodgeMessage). */
  dodge: "dodge",
  /** The light orb on or off (LightRequest, answered with LightResponse). */
  light: "light",
} as const;

/** Light orb (the Church's Light Orb skill): on or off. Everyone nearby sees it. */
export interface LightRequest {
  on: boolean;
}
export type LightResponse = { ok: true; on: boolean } | { ok: false; error: string };

/** Request ids: 8–64 URL-safe characters. */
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
