// Name shortcuts: a player types the start of a Legend's name ("debb") instead
// of all of it ("debbielichythebest"), for party invites, whispers, duel
// challenges and friend requests. Matching is case-insensitive on the start of
// the name. The game server does the matching (it knows who is where and who
// blocked whom); these are the shared rules and the shapes it answers with.

import type { ClassId } from "./classes";

/** What a name is being looked up for. */
export type NamePurpose = "invite" | "whisper" | "duel" | "friend";

/** Looking beyond the player's own copy of the zone (friend requests) needs at least this many letters. */
export const NAME_SEARCH_WIDE_MIN = 3;
/** Most Legends listed in a picker. */
export const NAME_CHOICES_MAX = 8;

/** Where a matching Legend is, from the searcher's side. */
export type NameWhere =
  /** Online in the searcher's copy of the zone (or the same dungeon run). */
  | "here"
  /** Online in another copy or another zone. */
  | "online"
  | "offline";

/** One Legend offered in a name picker. */
export interface NameChoice {
  name: string;
  classId: ClassId;
  level: number;
  where: NameWhere;
}

/** True if `name` starts with what was typed (case-insensitive; surrounding spaces ignored). */
export function nameMatches(name: string, typed: string): boolean {
  const q = typed.trim().toLowerCase();
  return q.length > 0 && name.toLowerCase().startsWith(q);
}

/** The typed text as a name prefix: trimmed, at most a name's length, or "" if it can't be the start of a name. */
export function cleanNameQuery(typed: unknown): string {
  if (typeof typed !== "string") return "";
  const q = typed.trim().slice(0, 16);
  return /^[A-Za-z0-9_-]+$/.test(q) ? q : "";
}

/**
 * Orders matching Legends for a picker: here first, then elsewhere online,
 * then offline; an exact name first within each; then the shortest names
 * (the closest to what was typed), then alphabetically.
 */
export function sortChoices<T extends { name: string; where: NameWhere }>(list: T[], typed: string): T[] {
  const q = typed.trim().toLowerCase();
  const rank: Record<NameWhere, number> = { here: 0, online: 1, offline: 2 };
  return [...list].sort(
    (a, b) =>
      rank[a.where] - rank[b.where] ||
      Number(b.name.toLowerCase() === q) - Number(a.name.toLowerCase() === q) ||
      a.name.length - b.name.length ||
      a.name.localeCompare(b.name),
  );
}

/** Client → server: names starting with `query`, for a picker as the player types. */
export interface NameSearchRequest {
  query: string;
  purpose: NamePurpose;
}

export type NameSearchResponse =
  | {
      ok: true;
      choices: NameChoice[];
      /** A short note under the list ("Type 3 letters to look beyond this place"). */
      hint?: string;
    }
  | { ok: false; error: string };

/** Where a picker's Legend is, in a few words. */
export function nameWhereLabel(where: NameWhere): string {
  return where === "here" ? "Here" : where === "online" ? "Online elsewhere" : "Offline";
}
