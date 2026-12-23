// Skill Books, Scrolls and skill cores (shared skillBooks.ts), Legendary
// Skills and First Blood (shared rareSkills.ts). Every rule runs inside the
// store's transaction; the server alone writes books, skills and firsts.

import {
  bindBlock,
  FRAGMENTS,
  bookName,
  bookSellPrice,
  isBoundBook,
  learnBlock,
  SKILLS,
  type ClassId,
  type MonsterKind,
  type ProgressDoc,
  legendaryFor,
} from "@eternal-nexus/shared";
import { getServices } from "../services";
import type { Outcome } from "./rules";

/** Puts a new skill on an arranged skill bar's first free slot. */
function slotIn(p: ProgressDoc, skillId: string) {
  if (p.skillBar && !p.skillBar.includes(skillId)) {
    const at = p.skillBar.indexOf("");
    if (at >= 0) p.skillBar[at] = skillId;
  }
}

/** Read a book or unroll a scroll (or absorb a skill core): the skill is learned at once if the Legend meets its requirements (canon). */
export function readBookRule(skillId: unknown, classId: ClassId) {
  return (current: ProgressDoc): Outcome => {
    const skill = typeof skillId === "string" ? SKILLS[skillId] : undefined;
    if (!skill || !(current.books?.[skill.id] ?? 0)) return { ok: false, error: "You don't have that book." };
    // Canon: a skill from another class "being rejected by the Legend's mana circuit". The book is kept.
    const block = learnBlock(skill, classId, current, "book");
    if (block) return { ok: false, error: block };
    const p = structuredClone(current);
    p.books![skill.id]! -= 1;
    if (p.books![skill.id]! <= 0) delete p.books![skill.id];
    if (!Object.keys(p.books!).length) delete p.books;
    p.skills.push(skill.id);
    slotIn(p, skill.id);
    return { ok: true, progress: p, changed: true, entry: { kind: "book", ref: `read:${skill.id}`, quantity: 1, nexium: 0, balanceAfter: p.nexium } };
  };
}

/** Bind a set of skill fragments into their core (skillFragments.ts); the core is then absorbed like any other. */
export function bindFragmentsRule(skillId: unknown, classId: ClassId) {
  return (current: ProgressDoc): Outcome => {
    const id = typeof skillId === "string" ? skillId : "";
    const block = bindBlock(id, classId, current);
    if (block) return { ok: false, error: block };
    const p = structuredClone(current);
    const left = (p.fragments![id] ?? 0) - FRAGMENTS.perCore;
    if (left > 0) p.fragments![id] = left;
    else delete p.fragments![id];
    if (!Object.keys(p.fragments!).length) delete p.fragments;
    p.books ??= {};
    p.books[id] = 1;
    return { ok: true, progress: p, changed: true, entry: { kind: "book", ref: `bind:${id}`, quantity: FRAGMENTS.perCore, nexium: 0, balanceAfter: p.nexium } };
  };
}

/** Sell one book to the Grand Library (never a bound skill core). */
export function sellBookRule(skillId: unknown) {
  return (current: ProgressDoc): Outcome => {
    const id = typeof skillId === "string" ? skillId : "";
    if (!SKILLS[id] || !(current.books?.[id] ?? 0)) return { ok: false, error: "You don't have that book." };
    // Skill cores are bound to the Legend who won them: the Library won't take them (owner's request).
    if (isBoundBook(id)) return { ok: false, error: "A skill core is bound to you. The Grand Library won't take it." };
    const price = bookSellPrice(id);
    const p = structuredClone(current);
    p.books![id]! -= 1;
    if (p.books![id]! <= 0) delete p.books![id];
    if (!Object.keys(p.books!).length) delete p.books;
    p.nexium += price;
    return { ok: true, progress: p, changed: true, entry: { kind: "book", ref: `sell:${id}`, quantity: 1, nexium: price, balanceAfter: p.nexium } };
  };
}

/** A Legendary Skill, bound for good (canon: "cannot be traded, transferred, stolen, or lost"). */
export function legendaryRule(skillId: string) {
  return (current: ProgressDoc): Outcome => {
    if (current.skills.includes(skillId)) return { ok: true, progress: current, changed: false };
    const p = structuredClone(current);
    p.skills.push(skillId);
    slotIn(p, skillId);
    return { ok: true, progress: p, changed: true, entry: { kind: "legendary", ref: skillId, quantity: 1, nexium: 0, balanceAfter: p.nexium } };
  };
}

/** Marks a boss's First Blood on a Legend (×1.2 XP on its floors from now on). */
export function firstBloodRule(boss: string) {
  return (current: ProgressDoc): Outcome => {
    if (current.firstBlood?.includes(boss)) return { ok: true, progress: current, changed: false };
    const p = structuredClone(current);
    p.firstBlood = [...(p.firstBlood ?? []), boss];
    return { ok: true, progress: p, changed: true };
  };
}

export interface BossDownWitness {
  uid: string;
  name: string;
  classId: ClassId;
}

export interface BossDownResult {
  /** The Legendary Skill the killer won (its id), if this was its first server-wide drop. */
  legendary?: { uid: string; name: string; skill: string };
  /** Whether this was the boss's first fall on the server: everyone present gets First Blood. */
  firstBlood: boolean;
  /** Fresh progress for each Legend whose save changed. */
  progress: Map<string, ProgressDoc>;
}

/**
 * A dungeon boss fell. Canon First Blood: the boss's first server-wide fall
 * gives everyone present ×1.2 XP there for good. Canon Legendary Skills: on a
 * legendary-tier boss, the first killing blow by a Legend of each class wins
 * that class's Legendary Skill, and only one Legend ever holds it.
 */
export async function bossDown(boss: MonsterKind, killer: BossDownWitness | undefined, present: BossDownWitness[]): Promise<BossDownResult> {
  const { store } = getServices();
  const out: BossDownResult = { firstBlood: false, progress: new Map() };
  if (present.length) {
    const lead = killer ?? present[0]!;
    out.firstBlood = await store.claimFirst(`firstblood:${boss}`, { uid: lead.uid, name: lead.name, party: present.map((w) => w.uid) });
    if (out.firstBlood) {
      for (const w of present) {
        const r = await store.mutate(w.uid, `firstblood-${boss}`, firstBloodRule(boss));
        if (r.ok) out.progress.set(w.uid, r.progress);
      }
    }
  }
  const skill = killer ? legendaryFor(boss, killer.classId) : null;
  if (killer && skill && (await store.claimFirst(`legendary:${skill.id}`, { uid: killer.uid, name: killer.name }))) {
    const r = await store.mutate(killer.uid, `legendary-${skill.id}`, legendaryRule(skill.id));
    if (r.ok) {
      out.progress.set(killer.uid, r.progress);
      out.legendary = { uid: killer.uid, name: killer.name, skill: skill.id };
    }
  }
  return out;
}

export const bookNote = (skillId: string) => `You read the ${bookName(skillId)}. ${SKILLS[skillId]?.name ?? skillId} is yours.`;
