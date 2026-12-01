// Guilds (canon "Guild System"): founding, the five-tier hierarchy, guild XP,
// levels and the member cap. The game server decides everything; the client
// only shows it. Numbers marked "placeholder" are ours (docs/decisions.md,
// "Guilds"); everything else follows canon.
//
// Canon, in short:
//  - founding needs, at once: a founder of at least Trium Ascendant (Martial
//    rank 4; the Alchemy path isn't in the web edition), five Legends signing
//    the charter (founder included), and a significant Nexium fee paid at a
//    Guild Hall;
//  - founding members become Veterans and can't be demoted below Veteran for
//    the guild's first thirty days;
//  - Guild Master (one), Officers (at most five, appointed and removed only by
//    the Master), Veterans, Members, Recruits;
//  - Recruits inactive for more than seven days are removed automatically;
//  - members' activities feed a guild XP pool; levels raise the member cap
//    (twenty at first) and unlock perks.

import type { MartialRankTier } from "./ranks";

export const GUILD_RANKS = ["master", "officer", "veteran", "member", "recruit"] as const;
export type GuildRank = (typeof GUILD_RANKS)[number];

export const GUILD_RANK_NAMES: Record<GuildRank, string> = {
  master: "Guild Master",
  officer: "Officer",
  veteran: "Veteran",
  member: "Member",
  recruit: "Recruit",
};

/** Higher is more senior. */
export const RANK_ORDER: Record<GuildRank, number> = { master: 4, officer: 3, veteran: 2, member: 1, recruit: 0 };

export const GUILD_RULES = {
  founderMinRank: 4 as MartialRankTier,
  /** Legends on the charter, founder included. */
  foundingMembers: 5,
  /** Registration fee (placeholder: about two rank-5 trial fees). */
  fee: 5_000,
  maxOfficers: 5,
  baseCap: 20,
  /** Members added per guild level past 1 (placeholder). */
  capPerLevel: 5,
  maxLevel: 20,
  foundingProtectDays: 30,
  recruitInactiveDays: 7,
  /** A charter waits this long for its signatures (placeholder). */
  charterMinutes: 30,
  /** An invitation to join waits this long (placeholder). */
  inviteMinutes: 10,
  /** Share of a member's earned XP that also feeds the guild pool (placeholder). */
  xpShare: 0.1,
  nameMin: 3,
  nameMax: 24,
  tagMin: 2,
  tagMax: 4,
} as const;

const DAY_MS = 86_400_000;

export interface GuildMember {
  uid: string;
  name: string;
  rank: GuildRank;
  joinedAt: number;
  /** Last time the member was seen online (for the Recruit inactivity rule). */
  lastSeen: number;
  /** A founding member: can't be demoted below Veteran until `protectedUntil`. */
  founding?: boolean;
  /** Guild XP this member has contributed. */
  xp?: number;
}

/** guilds/{id}: server only. */
export interface GuildDoc {
  id: string;
  name: string;
  tag: string;
  createdAt: number;
  /** Founding members' protection ends then. */
  protectedUntil: number;
  xp: number;
  members: GuildMember[];
}

/* ---------- Names ---------- */

export function validGuildName(v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.length >= GUILD_RULES.nameMin &&
    v.length <= GUILD_RULES.nameMax &&
    /^[A-Za-z][A-Za-z0-9' -]*[A-Za-z0-9]$/.test(v) &&
    !/ {2}|--|''/.test(v)
  );
}
export function validGuildTag(v: unknown): v is string {
  return typeof v === "string" && new RegExp(`^[A-Za-z0-9]{${GUILD_RULES.tagMin},${GUILD_RULES.tagMax}}$`).test(v);
}
export const guildNameKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");

/* ---------- Levels ---------- */

/** Total guild XP to reach `level` (placeholder curve). */
export function guildXpForLevel(level: number): number {
  const l = Math.max(1, Math.min(GUILD_RULES.maxLevel, Math.floor(level)));
  return l <= 1 ? 0 : Math.round(20_000 * (l - 1) ** 1.7);
}
export function guildLevel(xp: number): number {
  let l = 1;
  while (l < GUILD_RULES.maxLevel && xp >= guildXpForLevel(l + 1)) l++;
  return l;
}
export function memberCap(level: number): number {
  return GUILD_RULES.baseCap + GUILD_RULES.capPerLevel * (Math.max(1, level) - 1);
}

/** Canon perks: more XP from dungeon runs (built), cheaper Guild Hall services and guild quests (later). */
export function guildPerks(level: number): { dungeonXp: number } {
  // +1% per level past the first, up to +15% (placeholder).
  return { dungeonXp: Math.min(0.15, 0.01 * (Math.max(1, level) - 1)) };
}

/* ---------- Permissions ---------- */

export type GuildAction = "invite" | "promote" | "demote" | "kick" | "appoint-officer" | "transfer";

/** Can `actor` do `action` to a member of rank `target` (and, for promote/demote, to which rank)? */
export function canAct(actor: GuildRank, action: GuildAction, target?: GuildRank): boolean {
  switch (action) {
    case "invite":
      // Veterans and up invite Recruits (canon).
      return RANK_ORDER[actor] >= RANK_ORDER.veteran;
    case "promote":
      if (!target) return false;
      // Recruit → Member: any Officer or Veteran (canon); Member → Veteran: Officers and the Master (adaptation).
      if (target === "recruit") return RANK_ORDER[actor] >= RANK_ORDER.veteran;
      if (target === "member") return RANK_ORDER[actor] >= RANK_ORDER.officer;
      return false;
    case "demote":
      if (!target) return false;
      // Officers demote Members (and Veterans, adaptation); Officers are removed only by the Master.
      if (target === "officer") return actor === "master";
      if (target === "veteran" || target === "member") return RANK_ORDER[actor] >= RANK_ORDER.officer && RANK_ORDER[actor] > RANK_ORDER[target];
      return false;
    case "kick":
      // Officers remove Members and Recruits; the Master removes anyone else.
      if (!target || target === "master") return false;
      if (actor === "master") return true;
      return actor === "officer" && RANK_ORDER[target] <= RANK_ORDER.member;
    case "appoint-officer":
      return actor === "master";
    case "transfer":
      // To an Officer or Veteran (canon).
      return actor === "master" && (target === "officer" || target === "veteran");
  }
}

const nextUp: Partial<Record<GuildRank, GuildRank>> = { recruit: "member", member: "veteran" };
const nextDown: Partial<Record<GuildRank, GuildRank>> = { officer: "veteran", veteran: "member" };

export type GuildChange = { ok: true; guild: GuildDoc; removed?: string[] } | { ok: false; error: string };

function member(g: GuildDoc, uid: string) {
  return g.members.find((m) => m.uid === uid);
}
function withMember(g: GuildDoc, uid: string, patch: Partial<GuildMember>): GuildDoc {
  return { ...g, members: g.members.map((m) => (m.uid === uid ? { ...m, ...patch } : m)) };
}

/** One step up the ladder (Recruit → Member → Veteran), or to Officer with `toOfficer`. */
export function promote(g: GuildDoc, actorUid: string, targetUid: string, toOfficer = false): GuildChange {
  const a = member(g, actorUid);
  const t = member(g, targetUid);
  if (!a || !t) return { ok: false, error: "They're not in your guild." };
  if (toOfficer) {
    if (!canAct(a.rank, "appoint-officer")) return { ok: false, error: "Only the Guild Master appoints Officers." };
    if (t.rank === "officer" || t.rank === "master") return { ok: false, error: `${t.name} already outranks that.` };
    if (g.members.filter((m) => m.rank === "officer").length >= GUILD_RULES.maxOfficers)
      return { ok: false, error: `A guild has at most ${GUILD_RULES.maxOfficers} Officers.` };
    return { ok: true, guild: withMember(g, targetUid, { rank: "officer" }) };
  }
  const up = nextUp[t.rank];
  if (!up) return { ok: false, error: `${t.name} can't be promoted further that way.` };
  if (!canAct(a.rank, "promote", t.rank)) return { ok: false, error: "Your rank can't promote them." };
  return { ok: true, guild: withMember(g, targetUid, { rank: up }) };
}

export function demote(g: GuildDoc, actorUid: string, targetUid: string, now: number): GuildChange {
  const a = member(g, actorUid);
  const t = member(g, targetUid);
  if (!a || !t) return { ok: false, error: "They're not in your guild." };
  const down = nextDown[t.rank];
  if (!down) return { ok: false, error: `${t.name} can't be demoted further.` };
  if (!canAct(a.rank, "demote", t.rank)) return { ok: false, error: "Your rank can't demote them." };
  if (t.founding && now < g.protectedUntil && RANK_ORDER[down] < RANK_ORDER.veteran)
    return { ok: false, error: `${t.name} is a founding member: not below Veteran in the guild's first ${GUILD_RULES.foundingProtectDays} days.` };
  return { ok: true, guild: withMember(g, targetUid, { rank: down }) };
}

export function kick(g: GuildDoc, actorUid: string, targetUid: string, now: number): GuildChange {
  const a = member(g, actorUid);
  const t = member(g, targetUid);
  if (!a || !t) return { ok: false, error: "They're not in your guild." };
  if (actorUid === targetUid) return { ok: false, error: "Use Leave to leave your guild." };
  if (!canAct(a.rank, "kick", t.rank)) return { ok: false, error: "Your rank can't remove them." };
  if (t.founding && now < g.protectedUntil) return { ok: false, error: `${t.name} is a founding member, protected for the guild's first ${GUILD_RULES.foundingProtectDays} days.` };
  return { ok: true, guild: { ...g, members: g.members.filter((m) => m.uid !== targetUid) }, removed: [targetUid] };
}

export function transferLeadership(g: GuildDoc, actorUid: string, targetUid: string): GuildChange {
  const a = member(g, actorUid);
  const t = member(g, targetUid);
  if (!a || !t) return { ok: false, error: "They're not in your guild." };
  if (!canAct(a.rank, "transfer", t.rank)) return { ok: false, error: "Leadership passes only from the Guild Master to an Officer or Veteran." };
  const next = withMember(withMember(g, targetUid, { rank: "master" }), actorUid, { rank: "officer" });
  // Stepping down into a full Officer list: become a Veteran instead.
  if (next.members.filter((m) => m.rank === "officer").length > GUILD_RULES.maxOfficers) return { ok: true, guild: withMember(next, actorUid, { rank: "veteran" }) };
  return { ok: true, guild: next };
}

/** A member leaves. The Master must hand over leadership first, unless they're the last one (the guild disbands). */
export function leave(g: GuildDoc, uid: string): GuildChange & { disband?: boolean } {
  const m = member(g, uid);
  if (!m) return { ok: false, error: "You're not in that guild." };
  if (m.rank === "master" && g.members.length > 1) return { ok: false, error: "Pass leadership to an Officer or Veteran before you leave." };
  const members = g.members.filter((x) => x.uid !== uid);
  return { ok: true, guild: { ...g, members }, removed: [uid], ...(members.length === 0 ? { disband: true } : {}) };
}

export function addRecruit(g: GuildDoc, uid: string, name: string, now: number): GuildChange {
  if (member(g, uid)) return { ok: false, error: `${name} is already in the guild.` };
  if (g.members.length >= memberCap(guildLevel(g.xp))) return { ok: false, error: "The guild is full. A higher guild level raises the cap." };
  return { ok: true, guild: { ...g, members: [...g.members, { uid, name, rank: "recruit", joinedAt: now, lastSeen: now }] } };
}

/** Canon: Recruits inactive for more than seven days are removed. */
export function sweepInactive(g: GuildDoc, now: number): GuildChange | null {
  const gone = g.members.filter((m) => m.rank === "recruit" && now - m.lastSeen > GUILD_RULES.recruitInactiveDays * DAY_MS);
  if (!gone.length) return null;
  return { ok: true, guild: { ...g, members: g.members.filter((m) => !gone.includes(m)) }, removed: gone.map((m) => m.uid) };
}

/** A new guild from a signed charter: the founder is Master, the signers founding Veterans. */
export function foundGuild(
  id: string,
  name: string,
  tag: string,
  founder: { uid: string; name: string },
  signers: Array<{ uid: string; name: string }>,
  now: number,
): GuildDoc {
  const at = (u: { uid: string; name: string }, rank: GuildRank): GuildMember => ({ uid: u.uid, name: u.name, rank, joinedAt: now, lastSeen: now, founding: true });
  return {
    id,
    name,
    tag: tag.toUpperCase(),
    createdAt: now,
    protectedUntil: now + GUILD_RULES.foundingProtectDays * DAY_MS,
    xp: 0,
    members: [at(founder, "master"), ...signers.map((s) => at(s, "veteran"))],
  };
}

export function parseGuild(raw: unknown): GuildDoc | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || typeof r.name !== "string" || typeof r.tag !== "string" || !Array.isArray(r.members)) return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const members: GuildMember[] = [];
  for (const m of r.members as Array<Record<string, unknown>>) {
    if (!m || typeof m.uid !== "string" || typeof m.name !== "string" || !GUILD_RANKS.includes(m.rank as GuildRank)) continue;
    members.push({
      uid: m.uid,
      name: m.name,
      rank: m.rank as GuildRank,
      joinedAt: num(m.joinedAt),
      lastSeen: num(m.lastSeen),
      ...(m.founding === true ? { founding: true } : {}),
      ...(num(m.xp) ? { xp: num(m.xp) } : {}),
    });
  }
  return { id: r.id, name: r.name, tag: r.tag, createdAt: num(r.createdAt), protectedUntil: num(r.protectedUntil), xp: num(r.xp), members };
}

/* ---------- What the client sees ---------- */

export interface GuildMemberView {
  name: string;
  rank: GuildRank;
  online: boolean;
  founding: boolean;
  xp: number;
}
export interface GuildView {
  name: string;
  tag: string;
  level: number;
  xp: number;
  /** XP at this level's start and the next level's. */
  levelXp: [number, number];
  cap: number;
  perks: { dungeonXp: number };
  you: GuildRank;
  members: GuildMemberView[];
  protectedUntil: number;
}
export interface CharterView {
  name: string;
  tag: string;
  founder: string;
  signed: string[];
  /** Names invited who haven't answered. */
  waiting: string[];
  expiresAt: number;
  fee: number;
  /** This player started it. */
  mine: boolean;
}
export interface GuildInviteView {
  id: string;
  /** "join": an established guild; "charter": a founding charter to co-sign. */
  kind: "join" | "charter";
  guild: string;
  tag: string;
  from: string;
  expiresAt: number;
}
export interface GuildState {
  guild: GuildView | null;
  charter: CharterView | null;
  invites: GuildInviteView[];
}

export function guildView(g: GuildDoc, uid: string, online: (uid: string) => boolean): GuildView {
  const level = guildLevel(g.xp);
  const sorted = [...g.members].sort((a, b) => RANK_ORDER[b.rank] - RANK_ORDER[a.rank] || a.name.localeCompare(b.name));
  return {
    name: g.name,
    tag: g.tag,
    level,
    xp: g.xp,
    levelXp: [guildXpForLevel(level), guildXpForLevel(Math.min(GUILD_RULES.maxLevel, level + 1))],
    cap: memberCap(level),
    perks: guildPerks(level),
    you: g.members.find((m) => m.uid === uid)?.rank ?? "recruit",
    members: sorted.map((m) => ({ name: m.name, rank: m.rank, online: online(m.uid), founding: m.founding === true, xp: Math.round(m.xp ?? 0) })),
    protectedUntil: g.protectedUntil,
  };
}

/* ---------- Messages ---------- */

export const GUILD_MESSAGES = {
  /** Server → client: GuildState, on join and whenever it changes. */
  state: "guild:state",
  /** Client → server (room.request), all answered with GuildResponse: */
  get: "guild:get",
  /** Start a charter at the Guild Hall: { name, tag }. */
  charter: "guild:charter",
  /** Ask a Legend to sign your charter, or to join your guild: { name }. */
  invite: "guild:invite",
  /** Answer an invite: { id, accept }. */
  reply: "guild:reply",
  /** Register the signed charter and pay the fee: { requestId }. */
  found: "guild:found",
  /** Drop your unregistered charter. */
  cancelCharter: "guild:cancel-charter",
  /** { name, officer? } */
  promote: "guild:promote",
  demote: "guild:demote",
  kick: "guild:kick",
  transfer: "guild:transfer",
  leave: "guild:leave",
  /** Guild chat: { text }. */
  chat: "guild:chat",
} as const;

export type GuildResponse = { ok: true; state: GuildState; note?: string } | { ok: false; error: string };
