// Messages between the wilds rooms (apps/server WildsRoom), the capital and
// clients, on top of the combat messages Terra already uses (dungeon/protocol.ts
// DUNGEON_MESSAGES: move, attack, skill, potion, dodge, emote, chat…): the
// wilds speak the same combat protocol, so the same client draws both.

import type { ProgressDoc } from "../legend";
import type { ChatLine } from "../protocol";
import type { ControlPrefs } from "../controls";
import type { BountyNotice, Standing } from "./pvp";
import type { GateTarget, WildsZoneId } from "./zones";

/** Colyseus room name; one room type, `zone` picks the zone. Several copies of a zone open as players fill them. */
export const WILDS_ROOM = "wilds";

/** Players in one copy of a zone (another copy opens when it's full). Placeholders. */
export const WILDS_PLAYER_CAP: Record<WildsZoneId, number> = { forest: 40, plains: 40, arcadia: 40 };

export interface WildsJoinOptions {
  zone: WildsZoneId;
  /** The travel ticket the server gave at the gate (single use). */
  ticket: string;
}

/** Safe or not: the capital is a Safe Zone, the wilds are Contested Zones (canon). */
export type ZoneKind = "safe" | "contested";
export const ZONE_KIND: Record<GateTarget, ZoneKind> = { aetheria: "safe", forest: "contested", plains: "contested", arcadia: "contested" };
export const ZONE_NAME: Record<GateTarget, string> = { aetheria: "The Capital", forest: "The Old Forest", plains: "The Open Plains", arcadia: "Planet Arcadia" };

export const WILDS_MESSAGES = {
  /** Client → server (request), in the capital or the wilds: use the gate you stand at (GateRequest → GateResponse). */
  gate: "world:gate",
  /** Client → server (request): the bounty board (BoardResponse). */
  board: "bounty:board",
  /** Client → server (request), in the capital at the Enforcers' Bureau: pay the Redemption Fee (RedeemResponse). */
  redeem: "bounty:redeem",
  /** Server → one client: your standing changed (StandingMessage). */
  standing: "pvp:standing",
  /** Server → one client: you fell in the wilds and wake in the capital (FellInWilds). */
  fell: "wilds:fell",
  /** Server → one client: an attack on a Legend was nullified, and why (PvpBlockedMessage). */
  blocked: "pvp:blocked",
  /** Client → server (request): challenge a Legend in this copy of the zone to a duel (DuelChallengeRequest → SocialResponse). */
  duelChallenge: "duel:challenge",
  /** Client → server (request): answer a challenge (DuelReplyRequest → SocialResponse). */
  duelReply: "duel:reply",
  /** Client → server (request): give up the duel you're in (→ SocialResponse). */
  duelYield: "duel:yield",
  /** Server → one client: a Legend challenges you (DuelOffer). */
  duelOffer: "duel:offer",
  /** Server → one client: your duel began, or ended and how (DuelState). */
  duelState: "duel:state",
  /** Server → client (the capital): your duel's bubble is ready; join it with this ticket (DuelGo). */
  duelGo: "duel:go",
} as const;

/*
 * Duels (canon: a mutually agreed fight; either Legend may challenge, the
 * other must accept; a bubble isolates it from outside interference; no
 * karma, no loot, nothing lost). Anywhere: in the wilds and Terra where the
 * two stand, in the capital inside a bubble of its own (duel/bubble.ts;
 * decisions.md). The loser isn't felled: the blow that would fell them
 * leaves them on 1 HP and ends the duel.
 */
export const DUEL = {
  /** An unanswered challenge lapses after this (ms). */
  offerMs: 30_000,
  /** Both must be this close (m) when it's accepted. */
  startRange: 25,
  /** Walking this far apart (m) ends it with no winner. */
  leaveRange: 45,
  /** It ends with no winner after this long (s). */
  maxSeconds: 180,
  /** Seconds of "3, 2, 1" before blows land. */
  countdown: 3,
  /** The bubble drawn around a duel in the wilds and Terra (m; it follows the two). */
  bubbleRadius: 9,
  /** The capital's duel bubble (duel/bubble.ts): its radius, and the smallest it may be where space is tight (m). */
  capitalRadius: 7,
  capitalMinRadius: 4.5,
} as const;

export interface DuelChallengeRequest {
  /** A Legend's name, or the start of it (names.ts). */
  name: string;
}
export interface DuelReplyRequest {
  id: string;
  accept: boolean;
}

export interface DuelOffer {
  id: string;
  from: string;
  expiresAt: number;
}

export type DuelState =
  | {
      kind: "started";
      opponent: string;
      startsAt: number;
      endsAt: number;
      /** The two bodies' keys in the room's state (the bubble is drawn around them). */
      ids?: [string, string];
    }
  | { kind: "ended"; opponent: string; outcome: "won" | "lost" | "draw"; why: "defeated" | "yielded" | "time" | "apart" | "left" };

export interface GateRequest {
  gateId: string;
}
export type GateResponse =
  | { ok: true; to: GateTarget; /** Single-use, for the next room's join. */ ticket: string; banked?: number }
  | { ok: false; error: string };

/** Sent once the Legend is in the zone. */
export interface WildsWelcome {
  zone: WildsZoneId;
  /** This Legend's key in the room state's `legends`. */
  playerId: string;
  progress: ProgressDoc;
  skills: string[];
  inventory: Record<string, number>;
  recentChat: ChatLine[];
  controls?: ControlPrefs | null;
  standing: Standing;
  bounty: number;
  /** Where they arrived. */
  spot: { x: number; z: number; rotY: number };
  /** Shown to the client as Terra's welcome fields, so the shared combat UI works. */
  runId: string;
  startFloor: number;
  portalFee: number;
  party: boolean;
  rejoined: boolean;
}

export interface StandingMessage {
  standing: Standing;
  bounty: number;
  /** What changed, for a toast ("A bounty of 150 Nexium is on your head."). */
  note?: string;
}

/** What a fall in the wilds cost (the rest of what they carried is banked as they wake in the capital). */
export interface FellInWilds {
  zone: WildsZoneId;
  by: string;
  droppedNexium: number;
  droppedItems: number;
  banked: number;
}

export interface PvpBlockedMessage {
  text: string;
}

export type BoardResponse = { ok: true; bounties: BountyNotice[]; mine: { amount: number; fee: number } | null } | { ok: false; error: string };
export type RedeemResponse = { ok: true; progress: ProgressDoc; paid: number } | { ok: false; error: string };
