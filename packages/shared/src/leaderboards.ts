// Leaderboards: the top Legends by deepest floor, level, Martial Arts rank,
// each class, monsters slain, bounties collected and dragons slain. The game
// server ranks everyone every few minutes from what it saved (never live on
// each view) and serves the cached boards: in the game (the boards beside the
// Portal Gate and the trainers, the Main Menu's dashboard) and on the website.
// Owner accounts, closed accounts and banned players are left out.

import { CLASSES, type ClassId } from "./classes";
import type { NpcId } from "./economy";
import type { ProgressDoc } from "./legend";
import { getMartialRank, type MartialRankTier } from "./ranks";

export type BoardId = "floor" | "level" | "rank" | "swordsman" | "mage" | "merchant" | "kills" | "bounties" | "dragons";

export const BOARD_IDS: readonly BoardId[] = ["floor", "level", "rank", "swordsman", "mage", "merchant", "kills", "bounties", "dragons"];

export function isBoardId(v: unknown): v is BoardId {
  return typeof v === "string" && (BOARD_IDS as readonly string[]).includes(v);
}

export const LEADERBOARD = {
  /** Legends listed on a board. */
  size: 100,
  /** The boards are ranked again this often (ms). */
  refreshMs: 5 * 60_000,
  /** Names shown on a board standing in the world (walk up and interact for the full list). */
  worldRows: 5,
} as const;

export interface BoardInfo {
  /** Tab and heading. */
  title: string;
  /** A few words on what it ranks. */
  about: string;
  /** The column heading for what it ranks by. */
  metric: string;
}

export const BOARDS: Record<BoardId, BoardInfo> = {
  floor: { title: "Deepest floor", about: "The deepest floor of Terra each Legend has cleared. Ties go to whoever got there first.", metric: "Floor" },
  level: { title: "Highest level", about: "Level, then experience. Ties go to whoever reached the level first.", metric: "Level" },
  rank: { title: "Highest rank", about: "Martial Arts rank. Ties go to whoever reached it first.", metric: "Rank" },
  swordsman: { title: "Swordsmen", about: "Swordsmen by level, then Martial Arts rank. Shown at Kaelan's Swordmaster's Guild.", metric: "Level · rank" },
  mage: { title: "Mages", about: "Mages by level, then Martial Arts rank. Shown at Thalorin's Mage Tower.", metric: "Level · rank" },
  merchant: { title: "Merchants", about: "Merchants by level, then Martial Arts rank. Shown at Commander Rorik's training ground.", metric: "Level · rank" },
  kills: { title: "Monsters slain", about: "Monsters slain in Terra and the wilds (counted since the boards opened).", metric: "Slain" },
  bounties: { title: "Bounties claimed", about: "Bounties collected by bringing in a Legend with a price on their head.", metric: "Bounties" },
  dragons: { title: "Dragon slayers", about: "Times each Legend stood in the fight when the dragon fell.", metric: "Dragons" },
};

/** The boards standing in the capital, and where. */
export const WORLD_BOARDS: ReadonlyArray<{ id: string; board: BoardId; title: string; npc?: NpcId }> = [
  { id: "gate", board: "floor", title: "The Hall of Depths" },
  { id: "kaelan", board: "swordsman", title: "Swordsmen of Aetheria", npc: "kaelan" },
  { id: "thalorin", board: "mage", title: "Mages of Aetheria", npc: "thalorin" },
  { id: "rorik", board: "merchant", title: "Merchants of Aetheria", npc: "rorik" },
];

/** The board a trainer keeps (their class's), if any. */
export function trainerBoard(npc: NpcId): BoardId | null {
  return WORLD_BOARDS.find((b) => b.npc === npc)?.board ?? null;
}

/** What the server ranks a Legend by (from their saved progress). */
export interface BoardStanding {
  uid: string;
  name: string;
  classId: ClassId;
  level: number;
  xp: number;
  rank: MartialRankTier;
  deepest: number;
  kills: number;
  bounties: number;
  dragons: number;
  /** When each was reached (0: before dates were kept, which counts as first). */
  levelAt: number;
  rankAt: number;
  deepestAt: number;
  dragonAt: number;
}

export function boardStandingOf(uid: string, legend: { name: string; classId: ClassId }, p: ProgressDoc): BoardStanding {
  const r = p.records ?? {};
  return {
    uid,
    name: legend.name,
    classId: legend.classId,
    level: p.level,
    xp: p.xp,
    rank: p.martialRank,
    deepest: p.deepestFloor,
    kills: r.kills ?? 0,
    bounties: r.bounties ?? 0,
    dragons: r.dragons ?? 0,
    levelAt: r.levelAt ?? 0,
    rankAt: r.rankAt ?? 0,
    deepestAt: r.deepestAt ?? 0,
    dragonAt: r.dragonAt ?? 0,
  };
}

/** Whether a Legend appears on a board at all (nothing to show for none slain, no floor cleared…). */
function listed(board: BoardId, s: BoardStanding): boolean {
  switch (board) {
    case "floor":
      return s.deepest > 0;
    case "swordsman":
    case "mage":
    case "merchant":
      return s.classId === board;
    case "kills":
      return s.kills > 0;
    case "bounties":
      return s.bounties > 0;
    case "dragons":
      return s.dragons > 0;
    default:
      return true;
  }
}

/** Negative when `a` ranks above `b`. Ties fall through to the name, so the order never wobbles. */
function compare(board: BoardId, a: BoardStanding, b: BoardStanding): number {
  const byName = a.name.localeCompare(b.name);
  switch (board) {
    case "floor":
      return b.deepest - a.deepest || a.deepestAt - b.deepestAt || byName;
    case "level":
      return b.level - a.level || b.xp - a.xp || a.levelAt - b.levelAt || byName;
    case "rank":
      return b.rank - a.rank || a.rankAt - b.rankAt || b.level - a.level || byName;
    case "swordsman":
    case "mage":
    case "merchant":
      return b.level - a.level || b.rank - a.rank || b.xp - a.xp || a.levelAt - b.levelAt || byName;
    case "kills":
      return b.kills - a.kills || byName;
    case "bounties":
      return b.bounties - a.bounties || byName;
    case "dragons":
      return b.dragons - a.dragons || a.dragonAt - b.dragonAt || byName;
  }
}

/** Everyone on a board, best first (not cut to the top 100: the rest still have a place). */
export function rankBoard(board: BoardId, all: Iterable<BoardStanding>): BoardStanding[] {
  return [...all].filter((s) => listed(board, s)).sort((a, b) => compare(board, a, b));
}

/** One line of a board. */
export interface BoardRow {
  place: number;
  name: string;
  classId: ClassId;
  level: number;
  rank: MartialRankTier;
  /** What it ranks by, as a number (floor, level, rank tier, count). */
  value: number;
}

export function boardRow(board: BoardId, s: BoardStanding, place: number): BoardRow {
  const value =
    board === "floor"
      ? s.deepest
      : board === "rank"
        ? s.rank
        : board === "kills"
          ? s.kills
          : board === "bounties"
            ? s.bounties
            : board === "dragons"
              ? s.dragons
              : s.level;
  return { place, name: s.name, classId: s.classId, level: s.level, rank: s.rank, value };
}

/** A board as the server serves it. */
export interface LeaderboardView {
  board: BoardId;
  rows: BoardRow[];
  /** Legends on the whole board (beyond the top 100 too). */
  total: number;
  /** When the server last ranked everyone (epoch ms; 0: not yet). */
  updatedAt: number;
  /** The asking Legend's own line, wherever they stand (null: not on this board, or not signed in). */
  you: BoardRow | null;
}

/** What a row ranks by, in words ("Floor 34", "12 bounties"). */
export function boardValueLabel(board: BoardId, row: Pick<BoardRow, "value" | "level" | "rank">): string {
  const n = row.value.toLocaleString("en-US");
  switch (board) {
    case "floor":
      return `Floor ${n}`;
    case "level":
      return `Level ${n}`;
    case "rank":
      return getMartialRank(row.rank)?.name ?? `Rank ${row.rank}`;
    case "swordsman":
    case "mage":
    case "merchant":
      // Ranked by level, then rank (the rank shows beside the name).
      return `Lv ${row.level}`;
    case "kills":
      return `${n} slain`;
    case "bounties":
      return `${n} ${row.value === 1 ? "bounty" : "bounties"}`;
    case "dragons":
      return `${n} ${row.value === 1 ? "dragon" : "dragons"}`;
  }
}

export const className = (id: ClassId) => CLASSES[id].name;

/** "Updated 3 minutes ago". */
export function updatedLabel(updatedAt: number, now: number): string {
  if (!updatedAt) return "Being ranked for the first time…";
  const min = Math.max(0, Math.round((now - updatedAt) / 60_000));
  return min < 1 ? "Updated just now" : `Updated ${min} minute${min === 1 ? "" : "s"} ago`;
}

/* ---------- Protocol ---------- */

export const LEADERBOARD_MESSAGES = {
  /** Client → server (request), in any room: one board (LeaderboardRequest → LeaderboardResponse). */
  get: "leaderboard:get",
} as const;

export interface LeaderboardRequest {
  board: BoardId;
  /** How many rows (at most LEADERBOARD.size; the boards in the world ask for a few). */
  top?: number;
}

export type LeaderboardResponse = { ok: true; view: LeaderboardView } | { ok: false; error: string };

/** The game server's public HTTP route for a board (the website's page): GET /leaderboards/<board>?top=N. */
export const LEADERBOARD_HTTP_PATH = "/leaderboards";
