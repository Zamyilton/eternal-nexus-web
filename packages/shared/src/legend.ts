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

import { normalizeHouse, type OwnedHouse } from "./housing/protocol";
import { normalizeHomeBuffs, normalizeRest, type HomeBuffs, type RestPoint } from "./housing/decor";
import type { AppearanceRecipe } from "./appearance";
import { CLASSES, type BranchId, type ClassId, type SubclassId } from "./classes";
import { BAG_UPGRADE, ITEMS, SKILLS } from "./economy";
import { GEAR, GEAR_SLOTS, MATERIALS, MAX_UPGRADE, isRarity, type GearInstance, type GearSlot } from "./growth/gear";
import { emptyAlloc } from "./growth/statMath";
import type { MartialRankTier } from "./ranks";
import type { RaceId } from "./races";
import type { StatBlock } from "./stats";
import { createBaseStats, STAT_IDS } from "./stats";
import { normalizeApprentice } from "./apprentices";
import { isCivilianId } from "./town/civilians";
import { normalizeDaily, type DailyMissions } from "./missions";
import { normalizeLogin, type LoginState } from "./dailyLogin";
import { normalizePowers, type PowerProgress } from "./powers";
import { normalizeSkillUses } from "./skillLevels";
import { normalizeBooks } from "./skillBooks";
import { normalizeFragments } from "./skillFragments";
import { normalizeMagic, type MagicProgress } from "./magic";
import { normalizeSkillBar } from "./skillBar";
import { normalizePurchaseLots, normalizeTransferDay, type PurchaseLot, type TransferDay } from "./transfers";
import { clampKarma, type BountyState } from "./wilds/pvp";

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
  /** guilds/{id}: a guild and its roster (server only, guilds.ts). */
  guilds: "guilds",
  /** guildMembers/{uid}: which guild a Legend is in (server only). */
  guildMembers: "guildMembers",
  /** guildNames/{lowercase name}: unique guild names (server only). */
  guildNames: "guildNames",
  /** firsts/{key}: server-wide firsts (a Legendary Skill's one holder, a boss's First Blood); server only. */
  firsts: "firsts",
  /** adminLog: every use of the owner tools, who, what and when (server only). */
  adminLog: "adminLog",
  /** transfers/{id}: every Nexium transfer (server only); each side's copy is progress/{uid}/transfers/{id}. */
  transfers: "transfers",
  /** payments/{reference}: Nexium store payments, for the webhook (server only). */
  payments: "payments",
  /** receipts/{uid}/items/{reference}: a Legend's purchase receipts (they can read their own; only the server writes). */
  receipts: "receipts",
  /** npcChats: questions typed to Denizens and the answers given, for review (server only). */
  npcChats: "npcChats",
  /** prefs/{uid}: the player's controls (key bindings, sprint and crouch modes), so they follow them across devices (server only). */
  prefs: "prefs",
  /** whereabouts/{uid}: the zone a Legend was last in and their saved spot in the capital (server only, world/zones.ts). */
  whereabouts: "whereabouts",
  /** insights/{YYYY-MM-DD}: the day's counters for the owner (server only, insights.ts). */
  insights: "insights",
  /** clientErrors/{fingerprint}: crashes on players' devices, merged by kind (server only). */
  clientErrors: "clientErrors",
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
  /** Nexus Grimoire has been purchased; cannot be bought again after unbinding or sale. */
  grimoirePurchased?: true;
  /** Staff focus can compact to a wand without replacing weapon stats. */
  focusForm?: "wand";
  /** Level 2–4 of the Mage-only, one-off Disintegration spell (server-trainer upgrades). */
  disintegrationTier?: number;
  /** Paid aura output suppression, validated server-side. */
  aura?: import("./aura").AuraVeil;
  level: number;
  /** Total XP ever earned (growth/leveling.ts turns it into a level). */
  xp: number;
  martialRank: MartialRankTier;
  /** Unspent stat points. */
  statPoints: number;
  /** The Legend's own stats: base, level growth and placed points (growth/statMath.ts deriveStats). Gear is added on top. */
  stats: StatBlock;
  /** Points placed in each stat by hand (canon: allocation is entirely manual). */
  alloc: StatBlock;
  /** Banked Nexium. Never written by the client. */
  nexium: number;
  /** Highest checkpoint floor reached on the Terra dungeon (0 = none yet; runs start on floor 1). */
  checkpointFloor: number;
  /** Learned skill ids (economy.ts SKILLS). */
  skills: string[];
  /** Stackables carried: potions (economy.ts ITEMS) and upgrade materials (growth/gear.ts MATERIALS), id → count. */
  inventory: Record<string, number>;
  /** Every piece of gear owned (growth/gear.ts). */
  gear: GearInstance[];
  /** Gear slot → equipped gear instance id. */
  equipped: Partial<Record<GearSlot, string>>;
  /** Next number for a new gear instance id. */
  gearSeq: number;
  /** Deepest Terra floor ever cleared (first clears pay a discovery bonus). */
  deepestFloor: number;
  /** One-time grants already paid out, so they are never paid twice. levelGrant: levels for checkpoints reached before levels existed. */
  /**
   * One-time things. controlsCard: false while a brand-new Legend's
   * first-visit controls card is still to be closed, true once it has been
   * (absent for Legends from before the card existed: they never see it).
   * firstPurchase: true once a store purchase has been credited (the first one is doubled: store.ts FIRST_PURCHASE).
   * guide: false while a brand-new Legend's First Steps guide (firstSteps.ts) is
   * still showing, true once finished or put away (absent: Legends from before it).
   * firstBank: a run's finds were banked while the guide was showing.
   */
  grants: { initialSpawn?: boolean; levelGrant?: boolean; controlsCard?: boolean; firstPurchase?: boolean; guide?: boolean; firstBank?: boolean };
  /** Extra gear bag slots bought with Nexium (economy.ts BAG_UPGRADE). */
  bagSlots?: number;
  /** A Mage's elemental affinities and mastery (magic.ts). */
  magic?: MagicProgress;
  /** The skill bar: what sits in each slot (skillBar.ts); absent until the Legend arranges it. */
  skillBar?: string[];
  /** Today's daily missions (missions.ts); written by the server only. */
  daily?: DailyMissions;
  /** Daily sign-in rewards (dailyLogin.ts); written by the server only. */
  login?: LoginState;
  /** Special Powers (powers.ts): shards held and abilities awakened; written by the server only. */
  powers?: PowerProgress;
  /** Canon's Grace of the Boundless (economy.ts skillAllowed): bestowed at random, never bought. Server only. */
  grace?: true;
  /** The Red Room (redRoom.ts): when access came and how (a referrer's uid and name, or "reputation"); written by the server only. */
  redRoom?: { at: number; by: string; from?: string };
  /** Legends this one has referred to the Red Room (redRoom.ts RED_ROOM.referrals); written by the server only. */
  redRoomReferrals?: number;
  /** Uses of each skill (skillLevels.ts: a skill's level grows with use); written by the server only. */
  skillUses?: Record<string, number>;
  /** Skill Books, Scrolls and skill cores held (skillBooks.ts): skill id → count; written by the server only. */
  books?: Record<string, number>;
  /** Skill fragments held (skillFragments.ts): core skill id → count; bound; written by the server only. */
  fragments?: Record<string, number>;
  /** Bosses whose first server-wide fall this Legend shared (canon First Blood: ×1.2 XP there for good). Server only. */
  firstBlood?: string[];
  /** Monster kinds this Legend has defeated (the bestiary); written by the server only. */
  bestiary?: string[];
  /** Zones and planets discovered (a one-time exploration bonus each); written by the server only. */
  discovered?: string[];
  /** One independent resident commission, not part of the daily board. */
  civicQuest?: import("./civicQuests").CivicQuestState;
  /** Last claimed time for each resident, prevents repeated instant payouts. */
  civicQuestClaims?: Partial<Record<import("./town/civilians").CivilianId, number>>;
  /** Nexium sent and received today (transfers.ts), for the daily limits. */
  transfers?: TransferDay;
  /** Nexium bought with real money that can't be sent on yet (transfers.ts). */
  purchaseLots?: PurchaseLot[];
  /**
   * Karma (wilds/pvp.ts): hidden (canon), never shown as a number; absent means
   * neutral (0). Written by the server only.
   */
  karma?: number;
  /** Karma gained today from positive actions (capped, wilds/pvp.ts KARMA.dailyGainCap): WAT day and amount. */
  karmaDay?: { day: string; gained: number };
  /** An active bounty (wilds/pvp.ts), absent when there's none. */
  bounty?: BountyState;
  /** The subclass chosen (paths.ts), absent until the Legend reaches its rank and chooses. Server only. */
  subclass?: SubclassId;
  /** The branch of that subclass, absent until chosen. Server only. */
  branch?: BranchId;
  /** Rank trials (trials.ts): failures in a row at the next rank, the retry cooldown, an attempt under way. Server only. */
  rankTrial?: RankTrialState;
  /** A rank passed and not yet presented by the trainer (the ceremony plays when the Legend is back in the capital). */
  ceremony?: { tier: MartialRankTier; at: number };
  /** Invasion-exclusive seals from defending the capital; no spending path yet. */
  invasionSeals?: number;
  /** Hired Denizen companion, with real-world expiry and permanent death. Server only. */
  apprentice?: import("./apprentices").ApprenticeState;
  /** Their house (housing/protocol.ts), absent until they buy one. Server only. */
  house?: OwnedHouse;
  /** What the leaderboards count and when milestones were reached (leaderboards.ts). Server only. */
  records?: LegendRecords;
  /** The bed they last slept in (their checkpoint: housing/decor.ts). Server only. */
  rest?: RestPoint;
  /** Well rested, well fed (housing/decor.ts). Server only. */
  homeBuffs?: HomeBuffs;
  /** Decor gifts sent this game day. Server only. */
  decorGifts?: { day: number; sent: number };
}

/**
 * Counts and dates for the leaderboards. The counts start when this was added
 * (earlier kills aren't known); a missing date means "before dates were kept",
 * which ranks ahead of any dated tie (it was reached earlier).
 */
export interface LegendRecords {
  /** Monsters slain (Terra and the wilds; a kill counts for every Legend credited with it). */
  kills?: number;
  /** Bounties collected (canon: bringing in a Legend with a bounty). */
  bounties?: number;
  /** Times this Legend helped slay the dragon (present when it fell). */
  dragons?: number;
  /** When the current level, Martial Arts rank, deepest floor and last dragon were reached (epoch ms). */
  levelAt?: number;
  rankAt?: number;
  deepestAt?: number;
  dragonAt?: number;
}

const RECORD_KEYS = ["kills", "bounties", "dragons", "levelAt", "rankAt", "deepestAt", "dragonAt"] as const;

function normalizeRecords(v: unknown): LegendRecords | null {
  const r = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  if (!r) return null;
  const out: LegendRecords = {};
  for (const k of RECORD_KEYS) {
    const n = nonNegativeInt(r[k], 0);
    if (n > 0) out[k] = n;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Dates the milestones a progress change reached (a higher level, rank or
 * deepest floor), so leaderboard ties go to whoever got there first. The
 * server runs it on every progress write.
 */
export function stampRecords(before: ProgressDoc, after: ProgressDoc, now: number): ProgressDoc {
  const rise = {
    levelAt: after.level > before.level,
    rankAt: after.martialRank > before.martialRank,
    deepestAt: after.deepestFloor > before.deepestFloor,
  };
  if (!rise.levelAt && !rise.rankAt && !rise.deepestAt) return after;
  const records: LegendRecords = { ...after.records };
  for (const [k, up] of Object.entries(rise) as Array<[keyof typeof rise, boolean]>) if (up) records[k] = now;
  return { ...after, records };
}

/** Where a Legend stands with the trial for their next rank. */
export interface RankTrialState {
  /** The rank being tried for. */
  tier: MartialRankTier;
  /** Failed attempts in a row at this rank (canon: each one lengthens the cooldown). */
  failures: number;
  /** No new attempt before this (epoch ms). */
  retryAt: number;
  /** The attempt under way, fee paid (canon: non-refundable): its id and when it began. */
  active?: { id: string; startedAt: number };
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
    | "purchase"
    | "sell"
    | "upgrade"
    | "realloc"
    | "class-change"
    | "bag"
    | "revive"
    | "reroll"
    | "refund"
    /** Nexium carried out of the wilds and banked at the capital. */
    | "wilds"
    /** A bounty collected, or a Redemption Fee paid at the Enforcers' Bureau. */
    | "bounty"
    | "redemption"
    /** A rank trial's fee (canon: paid to register, non-refundable). */
    | "rank-trial"
    /** A house bought, upgraded, registered in the capital or repaired. */
    | "house"
    /** Furniture bought from the decor catalogue, or sold back. */
    | "decor"
    | "apprentice"
    | "invasion"
    /** The daily sign-in reward (dailyLogin.ts). */
    | "login"
    /** A guild's registration fee (guilds.ts). */
    | "guild"
    /** Power Shards attuned into an ability (powers.ts; no Nexium moves). */
    | "power"
    /** A Skill Book read, sold to the Grand Library or a skill core absorbed (skillBooks.ts). */
    | "book"
    /** A Legendary Skill granted for a server-first killing blow (rareSkills.ts). */
    | "legendary";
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
    alloc: emptyAlloc(),
    nexium: 0,
    checkpointFloor: 0,
    skills: [],
    inventory: {},
    gear: [],
    equipped: {},
    gearSeq: 1,
    deepestFloor: 0,
    grants: {},
  };
}

/** Id a piece of pre-rarity gear gets when it's moved into `gear`. */
export const legacyGearId = (baseId: string) => `g-${baseId}`;

const normalizeAuraDoc = (raw: unknown): import("./aura").AuraVeil | undefined => {
  const a = raw && typeof raw === "object" ? raw as Record<string, unknown> : null;
  if (a && (a.mode === "dampen" || a.mode === "conceal") && typeof a.until === "number" &&
      Number.isSafeInteger(a.until) && a.until > 0) return { mode: a.mode, until: a.until };
  return undefined;
};

const nonNegativeInt = (v: unknown, fallback: number) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : fallback);
const importApprentice = (v: unknown) => normalizeApprentice(v);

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
  const alloc = emptyAlloc();
  const rawAlloc = (d.alloc && typeof d.alloc === "object" ? d.alloc : {}) as Record<string, unknown>;
  for (const id of STAT_IDS) alloc[id] = nonNegativeInt(rawAlloc[id], 0);

  const gear: GearInstance[] = [];
  const seen = new Set<string>();
  const addGear = (g: GearInstance) => {
    if (seen.has(g.id) || !GEAR[g.base]) return;
    seen.add(g.id);
    gear.push(g);
  };
  if (Array.isArray(d.gear)) {
    for (const raw of d.gear as unknown[]) {
      const g = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      if (typeof g.id !== "string" || !/^[a-z0-9-]{1,40}$/.test(g.id) || typeof g.base !== "string") continue;
      addGear({
        id: g.id,
        base: g.base,
        rarity: isRarity(g.rarity) ? g.rarity : "common",
        plus: Math.min(MAX_UPGRADE, nonNegativeInt(g.plus, 0)),
        ...(g.bound === true ? { bound: true as const } : {}),
      });
    }
  }
  const inventory: Record<string, number> = {};
  if (d.inventory && typeof d.inventory === "object") {
    for (const [id, n] of Object.entries(d.inventory as Record<string, unknown>)) {
      const count = nonNegativeInt(n, 0);
      if (count <= 0) continue;
      if (id in ITEMS || id in MATERIALS) inventory[id] = count;
      // Gear bought before gear had rarity and upgrades: becomes a Common +0 piece.
      else if (GEAR[id]) addGear({ id: legacyGearId(id), base: id, rarity: "common", plus: 0 });
    }
  }
  const equipped: Partial<Record<GearSlot, string>> = {};
  if (d.equipped && typeof d.equipped === "object") {
    const raw = d.equipped as Record<string, unknown>;
    for (const slot of GEAR_SLOTS) {
      const v = raw[slot];
      if (typeof v !== "string") continue;
      const inst = gear.find((g) => g.id === v) ?? gear.find((g) => g.id === legacyGearId(v));
      if (inst && GEAR[inst.base]?.slot === slot) equipped[slot] = inst.id;
    }
  }
  const grants = (d.grants && typeof d.grants === "object" ? d.grants : {}) as Record<string, unknown>;
  const daily = normalizeDaily(d.daily);
  const login = normalizeLogin(d.login);
  const powers = normalizePowers(d.powers);
  const skillUses = normalizeSkillUses(d.skillUses);
  const strList = (v: unknown, max: number) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length <= 40))].slice(0, max) : undefined);
  const bestiary = strList(d.bestiary, 500);
  const books = normalizeBooks(d.books);
  const fragments = normalizeFragments(d.fragments);
  const firstBlood = strList(d.firstBlood, 20);
  const discovered = strList(d.discovered, 100);
  const transfers = normalizeTransferDay(d.transfers);
  const purchaseLots = normalizePurchaseLots(d.purchaseLots);
  const magic = normalizeMagic(d.magic);
  const skillBar = normalizeSkillBar(d.skillBar, skills);
  const karma = typeof d.karma === "number" && Number.isFinite(d.karma) ? clampKarma(d.karma) : 0;
  const kd = d.karmaDay && typeof d.karmaDay === "object" ? (d.karmaDay as Record<string, unknown>) : null;
  const karmaDay = kd && typeof kd.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(kd.day) ? { day: kd.day, gained: nonNegativeInt(kd.gained, 0) } : null;
  const rankTrial = normalizeRankTrial(d.rankTrial);
  const ceremony = normalizeCeremony(d.ceremony);
  const house = normalizeHouse(d.house);
  const records = normalizeRecords(d.records);
  const rest = normalizeRest(d.rest);
  const homeBuffs = normalizeHomeBuffs(d.homeBuffs);
  const dg = d.decorGifts && typeof d.decorGifts === "object" ? (d.decorGifts as Record<string, unknown>) : null;
  const decorGifts = dg && typeof dg.day === "number" && Number.isInteger(dg.day) ? { day: dg.day, sent: nonNegativeInt(dg.sent, 0) } : null;
  const b = d.bounty && typeof d.bounty === "object" ? (d.bounty as Record<string, unknown>) : null;
  const bounty =
    b && nonNegativeInt(b.amount, 0) > 0
      ? { amount: nonNegativeInt(b.amount, 0), kills: Math.max(1, nonNegativeInt(b.kills, 1)), since: nonNegativeInt(b.since, 0), lastKillAt: nonNegativeInt(b.lastKillAt, 0) }
      : null;

  return {
    level: Math.max(1, nonNegativeInt(d.level, 1)),
    xp: nonNegativeInt(d.xp, 0),
    martialRank: (rank >= 1 && rank <= 10 ? rank : 1) as MartialRankTier,
    statPoints: nonNegativeInt(d.statPoints, 0),
    stats,
    alloc,
    nexium: nonNegativeInt(d.nexium, 0),
    checkpointFloor: nonNegativeInt(d.checkpointFloor, 0),
    skills,
    inventory,
    gear,
    equipped,
    gearSeq: Math.max(1, nonNegativeInt(d.gearSeq, 1)),
    deepestFloor: nonNegativeInt(d.deepestFloor, 0),
    grants: {
      ...(grants.initialSpawn === true ? { initialSpawn: true } : {}),
      ...(grants.levelGrant === true ? { levelGrant: true } : {}),
      ...(typeof grants.controlsCard === "boolean" ? { controlsCard: grants.controlsCard } : {}),
      ...(grants.firstPurchase === true ? { firstPurchase: true } : {}),
      ...(typeof grants.guide === "boolean" ? { guide: grants.guide } : {}),
      ...(grants.firstBank === true ? { firstBank: true } : {}),
    },
    ...(magic ? { magic } : {}),
    ...(d.focusForm === "wand" ? { focusForm: "wand" as const } : {}),
    ...(d.grimoirePurchased === true ? { grimoirePurchased: true as const } : {}),
    ...(nonNegativeInt(d.disintegrationTier, 1) > 1 ? { disintegrationTier: Math.min(4, nonNegativeInt(d.disintegrationTier, 1)) } : {}),
    ...(normalizeAuraDoc(d.aura) ? { aura: normalizeAuraDoc(d.aura) } : {}),
    ...(skillBar ? { skillBar } : {}),
    ...(nonNegativeInt(d.bagSlots, 0) > 0 ? { bagSlots: Math.min(BAG_UPGRADE.maxExtra, nonNegativeInt(d.bagSlots, 0)) } : {}),
    ...(daily ? { daily } : {}),
    ...(login ? { login } : {}),
    ...(powers ? { powers } : {}),
    ...(skillUses ? { skillUses } : {}),
    ...(bestiary?.length ? { bestiary } : {}),
    ...(books ? { books } : {}),
    ...(fragments ? { fragments } : {}),
    ...(firstBlood?.length ? { firstBlood } : {}),
    ...(d.grace === true ? { grace: true as const } : {}),
    ...(d.redRoom && typeof d.redRoom === "object" &&
      typeof (d.redRoom as Record<string, unknown>).by === "string" &&
      typeof (d.redRoom as Record<string, unknown>).at === "number"
      ? {
          redRoom: {
            at: (d.redRoom as { at: number }).at,
            by: (d.redRoom as { by: string }).by.slice(0, 64),
            ...(typeof (d.redRoom as Record<string, unknown>).from === "string"
              ? { from: ((d.redRoom as Record<string, unknown>).from as string).slice(0, 32) }
              : {}),
          },
        }
      : {}),
    ...(nonNegativeInt(d.redRoomReferrals, 0) > 0 ? { redRoomReferrals: nonNegativeInt(d.redRoomReferrals, 0) } : {}),
    ...(discovered?.length ? { discovered } : {}),
    ...(d.civicQuest && typeof d.civicQuest === "object" &&
      typeof (d.civicQuest as Record<string, unknown>).id === "string" &&
      isCivilianId((d.civicQuest as Record<string, unknown>).id) &&
      Number.isSafeInteger((d.civicQuest as Record<string, unknown>).startedAt) &&
      Number.isSafeInteger((d.civicQuest as Record<string, unknown>).baseline)
      ? { civicQuest: {
        id: (d.civicQuest as { id: import("./town/civilians").CivilianId }).id,
        startedAt: (d.civicQuest as { startedAt: number }).startedAt,
        baseline: Math.max(0, (d.civicQuest as { baseline: number }).baseline),
      } } : {}),
    ...(d.civicQuestClaims && typeof d.civicQuestClaims === "object"
      ? { civicQuestClaims: Object.fromEntries(Object.entries(d.civicQuestClaims)
          .filter(([id, time]) => isCivilianId(id) && Number.isSafeInteger(time) && typeof time === "number" && time >= 0)) } : {}),
    ...(transfers ? { transfers } : {}),
    ...(purchaseLots ? { purchaseLots } : {}),
    ...(karma !== 0 ? { karma } : {}),
    ...(karmaDay ? { karmaDay } : {}),
    ...(bounty ? { bounty } : {}),
    ...normalizePath(d.subclass, d.branch),
    ...(rankTrial ? { rankTrial } : {}),
    ...(ceremony ? { ceremony } : {}),
    ...(house ? { house } : {}),
    ...(importApprentice(d.apprentice) ? { apprentice: importApprentice(d.apprentice) } : {}),
    ...(nonNegativeInt(d.invasionSeals, 0) ? { invasionSeals: nonNegativeInt(d.invasionSeals, 0) } : {}),
    ...(records ? { records } : {}),
    ...(rest ? { rest } : {}),
    ...(homeBuffs ? { homeBuffs } : {}),
    ...(decorGifts ? { decorGifts } : {}),
  };
}

const isTier = (v: unknown): v is MartialRankTier => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 10;

/** A subclass and a branch that belongs to it (either can be absent). */
function normalizePath(subclass: unknown, branch: unknown): { subclass?: SubclassId; branch?: BranchId } {
  for (const c of Object.values(CLASSES))
    for (const s of c.subclasses) {
      if (s.id !== subclass) continue;
      const b = s.branches.find((x) => x.id === branch);
      return b ? { subclass: s.id, branch: b.id } : { subclass: s.id };
    }
  return {};
}

function normalizeRankTrial(v: unknown): RankTrialState | null {
  const r = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  if (!r || !isTier(r.tier)) return null;
  const a = r.active && typeof r.active === "object" ? (r.active as Record<string, unknown>) : null;
  const active = a && typeof a.id === "string" && a.id.length <= 80 ? { id: a.id, startedAt: nonNegativeInt(a.startedAt, 0) } : null;
  return {
    tier: r.tier,
    failures: nonNegativeInt(r.failures, 0),
    retryAt: nonNegativeInt(r.retryAt, 0),
    ...(active ? { active } : {}),
  };
}

function normalizeCeremony(v: unknown): { tier: MartialRankTier; at: number } | null {
  const c = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  return c && isTier(c.tier) ? { tier: c.tier, at: nonNegativeInt(c.at, 0) } : null;
}
