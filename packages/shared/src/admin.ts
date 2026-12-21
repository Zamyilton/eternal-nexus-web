// Owner-only tools for testing (accounts with the `admin` custom claim).
// The game server checks the claim on every request and logs every use
// (adminLog, server only). Players without the claim never see these tools
// and the server answers their requests as if they didn't exist.

import type { ClassId } from "./classes";
import type { SkyPhase, SkyZone, Weather } from "./world/sky";
import type { ProgressDoc } from "./legend";
import type { TransferView } from "./transfers";

/** Firebase custom claim that marks an owner account. Set only with the Admin SDK (apps/server/src/admin/set-admin.ts). */
export const ADMIN_CLAIM = "admin";

/** Most Nexium one grant can add. */
export const ADMIN_GRANT_MAX = 100_000;

export const ADMIN_MESSAGES = {
  /** Aetheria: get a start floor to enter Terra on. Terra: move this run to that floor. */
  floor: "admin:floor",
  /** Add banked Nexium to yourself or another Legend (by name). */
  grant: "admin:grant",
  /** Terra: refill HP and mana. */
  refill: "admin:refill",
  /** Any Legend's transfer history (by name). */
  transfers: "admin:transfers",
  /** Undo a transfer (by id). */
  reverse: "admin:reverse",
  /** Move a Legend (by name) to another class: old-class skills refunded, class weapons converted, stat points released. */
  classChange: "admin:classChange",
  /** Aetheria: make yourself a test Legend of a level, with that level's typical points and gear (balance spot checks). */
  kit: "admin:kit",
  /** Change a zone's weather now, or move everyone's clock to the start of dawn, day, dusk or night (testing the sky). */
  sky: "admin:sky",
  /** The dragon (world/events.ts): a flyover, or a landing in the plains, now, in every zone (testing). */
  dragon: "admin:dragon",
  /** Set a Legend's Martial Arts rank (by name): testing, or putting right a mistake. */
  rank: "admin:rank",
  /** The wilds: monsters raid your loaded house now (testing house damage). */
  raid: "admin:raid",
  /** Force a capital Invasion Event for testing, never unilaterally enables PvP. */
  capitalInvasion: "admin:capitalInvasion",
  /** Grant a bound Legendary Grimoire, or bind/unbind a Mage grimoire by instance id. */
  grimoire: "admin:grimoire",
  /** Crashes on players' devices and the daily numbers (insights.ts). */
  insights: "admin:insights",
} as const;

export interface AdminGrimoireRequest {
  /** Offline Legends supported; name is resolved by the owner-only server. */
  name: string;
  action: "grant" | "bind" | "unbind";
  /** Required for bind/unbind when the player owns multiple grimoires. */
  gearId?: string;
  requestId: string;
}

export interface AdminRankRequest {
  name: string;
  /** 1–10. */
  tier: number;
  requestId: string;
}

export interface AdminDragonRequest {
  kind: "flyover" | "landing";
}

export interface AdminSkyRequest {
  zone: SkyZone;
  /** Change to this weather (over 20 s), holding it for 20 minutes. */
  weather?: Weather;
  /** Move the game clock forward to the start of this part of the day (or to midday), for everyone. */
  phase?: SkyPhase | "noon";
}

export interface AdminClassChangeRequest {
  name: string;
  classId: ClassId;
  /** Optional: the new class's subclass, and its branch, if their rank allows it (paths.ts). */
  subclass?: string;
  branch?: string;
  /** Client-made id; repeating it never changes the class twice. */
  requestId: string;
}

export interface AdminKitRequest {
  level: number;
  requestId: string;
}

/** Highest level the test kit sets. */
export const ADMIN_KIT_MAX_LEVEL = 120;

export interface AdminTransfersRequest {
  name: string;
}
export type AdminTransfersResponse = { ok: true; name: string; transfers: TransferView[] } | { ok: false; error: string };
export interface AdminReverseRequest {
  transferId: string;
}

export interface AdminFloorRequest {
  floor: number;
}

export interface AdminGrantRequest {
  amount: number;
  /** A Legend's name; yourself when empty. */
  to?: string;
  /** Client-made id; repeating it never grants twice. */
  requestId: string;
}

export type AdminResponse = { ok: true; note: string; progress?: ProgressDoc; start?: number } | { ok: false; error: string };

/** What every non-admin gets back: no hint that the tools exist. */
export const NOT_A_REQUEST = "Unknown request.";
