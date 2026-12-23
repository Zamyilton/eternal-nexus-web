// Skill Books & Scrolls (canon "Skills & Abilities Acquisition → Skill Books
// & Scrolls"): "physical items that can be … found in dungeons, won in
// events, or traded between Legends. A Legend simply reads the book or
// unrolls the scroll to absorb the knowledge within — instantly granting the
// skill if they meet the class and rank requirements. Skill Books range from
// common to legendary in rarity." Reading another class's book fails: "the
// skill being rejected by the Legend's mana circuit" (canon), and the book is
// kept.
//
// Skill cores (rareSkills.ts, canon "Monster Skill Drops") ride the same path:
// found in a fight, absorbed like a book, but bound to the Legend who won
// them and only ever for their own class.
//
// Held in progress/{uid}.books: skill id → count, written only by the server.
// Drop chances, rarity bands and the Library's buying price are placeholders
// (docs/decisions.md, "Skill books, cores and Legendary Skills").

import type { ClassId } from "./classes";
import { SKILLS, SKILL_LIST, skillForClass, type SkillDefinition } from "./economy";
import { rollRarity, type LootSource } from "./growth/loot";
import type { Rarity } from "./growth/gear";
import { coresAt } from "./rareSkills";

/** A book's rarity, from what its skill is worth. */
export function bookRarity(skill: SkillDefinition): Rarity {
  if (skill.rare) return "legendary";
  if (skill.price <= 600) return "common";
  if (skill.price <= 2500) return "rare";
  if (skill.price <= 12000) return "elite";
  return "legendary";
}

/** "Book" for most, "Scroll" for spells (any element) and the rarest; "Core" for a skill core. */
export function bookName(skillId: string): string {
  const s = SKILLS[skillId];
  if (!s) return skillId;
  if (s.rare === "core") return `${s.name} Core`;
  return s.element || bookRarity(s) === "legendary" ? `Scroll of ${s.name}` : `Book of ${s.name}`;
}

/** Skills a book can hold: anything a trainer teaches (never Special Powers, cores or Legendary Skills). */
export function canBeBook(skill: SkillDefinition | undefined): boolean {
  // The Red Room's arts are never found in loot: only Tyrian teaches them (redRoom.ts).
  return Boolean(skill && !skill.retired && !skill.power && !skill.rare && !skill.secret && skill.price > 0);
}
const BOOKABLE = SKILL_LIST.filter((s) => canBeBook(s));

/** A skill core is bound to the Legend who won it; books can be given (with the gift fee and limits). */
export const isBoundBook = (skillId: string) => SKILLS[skillId]?.rare === "core";

export const BOOK_DROP = {
  /** Chance of a book per source, before Luck. */
  chance: { kill: 0, heavy: 0.006, chest: 0.06, boss: 0.15, bonus: 0.25 } as Record<LootSource, number>,
  /** Chance of a skill core (elite monsters, bosses). */
  core: { kill: 0, heavy: 0.004, chest: 0, boss: 0.03, bonus: 0.05 } as Record<LootSource, number>,
  /** Share of found books for the Legend's own class (the rest: another class's, for the Library or a friend). */
  ownClass: 0.75,
} as const;

/** The Grand Library buys books back for this share of the skill's training fee. */
export const BOOK_SELL_SHARE = 0.3;
export const bookSellPrice = (skillId: string) => Math.max(15, Math.round((SKILLS[skillId]?.price ?? 0) * BOOK_SELL_SHARE));

/** Most of one book a Legend keeps. */
export const BOOK_MAX_STACK = 9;

/**
 * One Legend's book or core roll from a source (null: nothing). Luck helps
 * (canon: Luck influences "rare skill drop rates"): `luckTilt` 0..1 raises
 * both chances by up to half and lifts the rarity.
 */
export function rollSkillDrop(source: LootSource, floor: number, classId: ClassId, luckTilt: number, rng: () => number): string | null {
  const luck = 1 + 0.5 * Math.max(0, Math.min(1, luckTilt));
  const cores = coresAt(floor, classId);
  if (cores.length && rng() < BOOK_DROP.core[source] * luck) return cores[Math.floor(rng() * cores.length)]!.id;
  if (rng() >= BOOK_DROP.chance[source] * luck) return null;
  const boss = source === "boss" || source === "bonus";
  const want = rollRarity(floor, luckTilt, boss, rng);
  const own = rng() < BOOK_DROP.ownClass;
  const pool = (r: Rarity) => BOOKABLE.filter((s) => bookRarity(s) === r && (own ? skillForClass(s, classId) : s.classId !== classId));
  const order: Rarity[] = ["legendary", "elite", "rare", "common"];
  for (const r of order.slice(order.indexOf(want))) {
    const list = pool(r);
    if (list.length) return list[Math.floor(rng() * list.length)]!.id;
  }
  return null;
}

export function normalizeBooks(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const s = SKILLS[k];
    if (!s || (!canBeBook(s) && s.rare !== "core")) continue;
    if (typeof v === "number" && Number.isInteger(v) && v > 0) out[k] = Math.min(BOOK_MAX_STACK, v);
  }
  return Object.keys(out).length ? out : undefined;
}

/* ---------- Messages ---------- */

export const BOOK_MESSAGES = {
  /** Client → server (room.request): { skill, requestId } → BookResponse. Read a book / absorb a core. */
  read: "books:read",
  /** Client → server: { skill, requestId } → BookResponse. Sell one to the Grand Library. */
  sell: "books:sell",
} as const;
export type BookResponse = { ok: true; progress: import("./legend").ProgressDoc; note: string } | { ok: false; error: string };
