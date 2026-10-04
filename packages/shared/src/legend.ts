// Legend (player character) records as stored in Firestore.
//
// Two documents per Legend, split by who may write them:
//   legends/{uid}   — identity + look. The client may create it once and later
//                     update only `appearance`. Class and name are fixed.
//   progress/{uid}  — level, rank, stats, Nexium, floor checkpoint. Written ONLY
//                     by the game server (Firebase Admin SDK). Clients read it.
//   names/{lower}   — name reservation so Legend names are unique.
// firestore.rules enforces all of this.

import type { AppearanceRecipe } from "./appearance";
import type { ClassId } from "./classes";
import type { MartialRankTier } from "./ranks";
import type { RaceId } from "./races";
import type { StatBlock } from "./stats";
import { createBaseStats } from "./stats";

export const COLLECTIONS = {
  legends: "legends",
  progress: "progress",
  names: "names",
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
  };
}
