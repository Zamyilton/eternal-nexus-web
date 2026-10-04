// Private chat, blocking and parties (Phase 4). These work wherever both
// Legends are online, in Aetheria or a Terra run: every game room on the
// server shares one social hub (apps/server/src/social/hub.ts). The server is
// authoritative for all of it; clients only send requests.

import type { ClassId } from "./classes";
import { allowedStartFloors } from "./dungeon/floors";

/** Canon/CLAUDE.md: parties of up to 5. */
export const PARTY_MAX = 5;
/** An invite that isn't answered in this time lapses, ms. */
export const INVITE_TTL_MS = 60_000;
/** A party member who goes offline keeps their place this long, ms. */
export const OFFLINE_GRACE_MS = 3 * 60_000;
/** A party member who drops out of a run (closed tab, lost signal) can rejoin it within this time, seconds. */
export const REJOIN_SECONDS = 90;

/** Where a party member is right now. */
export type MemberLocation = "aetheria" | "terra" | "offline";

export interface PartyMemberView {
  name: string;
  classId: ClassId;
  level: number;
  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  /** False while fallen in the dungeon. */
  alive: boolean;
  location: MemberLocation;
  /** Dungeon floor when location is "terra". */
  floor: number;
  /** Deepest checkpoint reached (the party can start a run at any checkpoint every member has). */
  checkpoint: number;
  leader: boolean;
}

export interface PartyRunView {
  /** The party's dungeon room. */
  roomId: string;
  /** Members on this run (names). */
  members: string[];
  /** The run started on this floor. */
  start: number;
}

export interface PartyView {
  id: string;
  leader: string;
  members: PartyMemberView[];
  /** The party's current dungeon run, if one is going. */
  run: PartyRunView | null;
}

export interface PartyInviteView {
  id: string;
  /** Who invited you. */
  from: string;
  /** How many are in their party already (1 if they're on their own). */
  partySize: number;
  expiresAt: number;
}

/** Server → client: everything social about this Legend, sent on join and whenever it changes. */
export interface SocialState {
  party: PartyView | null;
  invites: PartyInviteView[];
  /** Legends this player blocked (names). */
  blocked: string[];
}

/** Server → client: the party's dungeon run is starting; go there. */
export interface PartyTravelMessage {
  roomId: string;
  start: number;
}

/** Server → client: something happened (an invite was declined, you were removed…). */
export interface SocialNotice {
  text: string;
}

/* ---------- Requests (room.request, answered with SocialResponse) ---------- */

export interface WhisperRequest {
  to: string;
  text: string;
}
export interface PartyChatRequest {
  text: string;
}
export interface NameRequest {
  name: string;
}
export interface InviteReplyRequest {
  id: string;
  accept: boolean;
}
export interface PartyRunRequest {
  start: number;
}

export type SocialResponse = { ok: true; note?: string } | { ok: false; error: string };

export const SOCIAL_MESSAGES = {
  /** Server → client. */
  state: "social:state",
  notice: "social:notice",
  travel: "social:travel",
  /** Client → server requests. */
  whisper: "social:whisper",
  partyChat: "social:partyChat",
  invite: "social:invite",
  inviteReply: "social:inviteReply",
  leave: "social:leave",
  kick: "social:kick",
  promote: "social:promote",
  block: "social:block",
  unblock: "social:unblock",
  /** Aetheria only: the leader starts the party's run from the Portal Gate. */
  partyRun: "social:partyRun",
} as const;

/** Floors a party may start a run on: floor 1, or a checkpoint every member has reached. */
export function partyStartFloors(checkpoints: number[]): number[] {
  return allowedStartFloors(checkpoints.length ? Math.min(...checkpoints) : 0);
}
