// Owner-only tools for testing (accounts with the `admin` custom claim).
// The game server checks the claim on every request and logs every use
// (adminLog, server only). Players without the claim never see these tools
// and the server answers their requests as if they didn't exist.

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
} as const;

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
