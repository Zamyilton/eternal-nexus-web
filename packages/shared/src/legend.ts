// Legend (player character) records as stored in Firestore.
//
// Two documents per Legend, split by who may write them:
//   legends/{uid}   — identity + look. The client may create it once and later
//                     update only `appearance`. Class and name are fixed.
//   progress/{uid}  — level, rank, stats, Nexium, skills, inventory, equipped
//                     gear, floor checkpoint. Written ONLY by the game server
//                     (Firebase Admin SDK). Clients read it.
//   progress/{uid}/ledger/{id} — server-written record of every Nexium credit
//                     and charge (also makes purchases idempotent).
//   names/{lower}   — name reservation so Legend names are unique.
//   accounts/{uid}  — self-declared date of birth (18+ only). Server only.
// firestore.rules enforces all of this.

import type { AppearanceRecipe } from "./appearance";
import type { ClassId } from "./classes";
import { GEAR_SLOTS, ITEMS, SKILLS, type GearSlot } from "./economy";
import type { MartialRankTier } from "./ranks";
import type { RaceId } from "./races";
import type { StatBlock } from "./stats";
import { createBaseStats, STAT_IDS } from "./stats";
import { normalizeDaily, type DailyMissions } from "./missions";
import { normalizePurchaseLots, normalizeTransferDay, type PurchaseLot, type TransferDay } from "./transfers";

export const COLLECTIONS = {
  legends: "legends",
  progress: "progress",
  names: "names",
  /** Subcollection of progress/{uid}. */
  ledger: "ledger",
  /** Chat reports, written by the game server for moderators. */
  reports: "reports",
  /** accounts/{uid}: the self-declared date of birth and when it was declared (server only, age.ts). */
  accounts: "accounts",
  /** ageBlocks/{sha256 of email}: stops an under-18 signing straight back up (server only, expires). */
  ageBlocks: "ageBlocks",
  /** blocks/{uid}: who this player blocked (server only; whispers, invites and chat check it). */
  blocks: "blocks",
  /** friends/{uid}: friends and pending friend requests (server only). */
  friends: "friends",
  /** adminLog: every use of the owner tools, who, what and when (server only). */
  adminLog: "adminLog",
  /** transfers/{id}: every Nexium transfer (server only); each side's copy is progress/{uid}/transfers/{id}. */
  transfers: "transfers",
  /** payments/{reference}: Nexium store payments, for the webhook (server only). */
  payments: "payments",
  /** receipts/{uid}/items/{reference}: a Legend's purchase receipts (they can read their own; only the server writes). */
  receipts: "receipts",
  /** npcChats: every question asked of a Denizen and the answer given, for review (server only). */
  npcChats: "npcChats",
  /** npcTalkUsage/{day} and npcTalkUsage/{day}_{uid}: questions asked today, for the daily caps (server only). */
  npcTalkUsage: "npcTalkUsage",
} as const;

/** 3–16 characters, starts with a letter, then letters, digits, _ or -. Mirrored in firestore.rules. */
export const LEGEND_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{2,15}$/;
export const LEGEND_NAME_HINT = "3–16 characters. Start with a letter; then letters, numbers, _ or -.";

export function isValidLegendName(name: string): boolean {
  return LEGEND_NAME_PATTERN.test(name);
}

export function nameKey(name: string): string {
  return name.toLowerCase();
}

export interface LegendDoc {
  uid: string;
  name: string;
  classId: ClassId;
  /** Every Legend starts human (canon). Race changes are server-only. */
  race: RaceId;
  appearance: AppearanceRecipe;
  /** Firestore server timestamps; typed loosely so this file has no Firebase dependency. */
  createdAt: unknown;
  updatedAt: unknown;
}

export interface NameDoc {
  uid: string;
}

export interface ProgressDoc {
  level: number;
  xp: number;
  martialRank: MartialRankTier;
  /** Unspent stat points. */
  statPoints: number;
  stats: StatBlock;
  /** Banked Nexium. Never written by the client. */
  nexium: number;
  /** Highest checkpoint floor reached on the Terra dungeon (0 = none yet; runs start on floor 1). */
  checkpointFloor: number;
  /** Learned skill ids (economy.ts SKILLS). */
  skills: string[];
  /** Item id → count carried (economy.ts ITEMS). */
  inventory: Record<string, number>;
  /** Gear slot → equipped item id. */
  equipped: Partial<Record<GearSlot, string>>;
  /** One-time grants already paid out, so they are never paid twice. */
  grants: { initialSpawn?: boolean };
  /** Today's daily missions (missions.ts); written by the server only. */
  daily?: DailyMissions;
  /** Nexium sent and received today (transfers.ts), for the daily limits. */
  transfers?: TransferDay;
  /** Nexium bought with real money that can't be sent on yet (transfers.ts). */
  purchaseLots?: PurchaseLot[];
}

/** One entry of progress/{uid}/ledger: every Nexium credit or charge, written by the server. */
export interface LedgerEntry {
  kind:
    | "grant"
    | "skill"
    | "item"
    | "portal"
    | "run"
    | "mission"
    | "admin"
    | "transfer-out"
    | "transfer-in"
    | "transfer-reversal"
    | "purchase";
  /** Grant name, skill id, item id, portal route or run id. */
  ref: string;
  quantity: number;
  /** Positive for credits, negative for charges. */
  nexium: number;
  balanceAfter: number;
  at: unknown;
}

/** What a brand-new Legend's progress looks like before the server has written anything. */
export function defaultProgress(): ProgressDoc {
  return {
    level: 1,
    xp: 0,
    martialRank: 1,
    statPoints: 0,
    stats: createBaseStats(),
    nexium: 0,
    checkpointFloor: 0,
    skills: [],
    inventory: {},
    equipped: {},
    grants: {},
  };
}

const nonNegativeInt = (v: unknown, fallback: number) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : fallback);

/**
 * Reads a progress document defensively: missing or malformed fields fall back
 * to defaults, and unknown skill/item ids are dropped. Used by the server before
 * every write and by the client for display.
 */
export function normalizeProgress(data: unknown): ProgressDoc {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const base = defaultProgress();
  const stats = { ...base.stats };
  const rawStats = (d.stats && typeof d.stats === "object" ? d.stats : {}) as Record<string, unknown>;
  for (const id of STAT_IDS) stats[id] = nonNegativeInt(rawStats[id], base.stats[id]);

  const rank = nonNegativeInt(d.martialRank, 1);
  const skills = Array.isArray(d.skills) ? [...new Set(d.skills.filter((s): s is string => typeof s === "string" && s in SKILLS))] : [];
  const inventory: Record<string, number> = {};
  if (d.inventory && typeof d.inventory === "object") {
    for (const [id, n] of Object.entries(d.inventory as Record<string, unknown>)) {
      const count = nonNegativeInt(n, 0);
      if (id in ITEMS && count > 0) inventory[id] = count;
    }
  }
  const equipped: Partial<Record<GearSlot, string>> = {};
  if (d.equipped && typeof d.equipped === "object") {
    const raw = d.equipped as Record<string, unknown>;
    for (const slot of GEAR_SLOTS) {
      const id = raw[slot];
      const item = typeof id === "string" ? ITEMS[id] : undefined;
      if (item?.kind === "gear" && item.slot === slot && inventory[item.id]) equipped[slot] = item.id;
    }
  }
  const grants = (d.grants && typeof d.grants === "object" ? d.grants : {}) as Record<string, unknown>;
  const daily = normalizeDaily(d.daily);
  const transfers = normalizeTransferDay(d.transfers);
  const purchaseLots = normalizePurchaseLots(d.purchaseLots);

  return {
    level: Math.max(1, nonNegativeInt(d.level, 1)),
    xp: nonNegativeInt(d.xp, 0),
    martialRank: (rank >= 1 && rank <= 10 ? rank : 1) as MartialRankTier,
    statPoints: nonNegativeInt(d.statPoints, 0),
    stats,
    nexium: nonNegativeInt(d.nexium, 0),
    checkpointFloor: nonNegativeInt(d.checkpointFloor, 0),
    skills,
    inventory,
    equipped,
    grants: grants.initialSpawn === true ? { initialSpawn: true } : {},
    ...(daily ? { daily } : {}),
    ...(transfers ? { transfers } : {}),
    ...(purchaseLots ? { purchaseLots } : {}),
  };
}
