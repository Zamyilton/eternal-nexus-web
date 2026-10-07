// The skill bar: eight slots the Legend fills with learned skills and the two
// potion kinds, used with keys 1–8 (rebindable, controls.ts) or the buttons on
// phones. The server keeps the arrangement with the Legend (progress.skillBar)
// and only ever lets a slot hold something the Legend can actually use.

import type { ClassId } from "./classes";
import { SKILL_LIST, SKILLS, skillForClass } from "./economy";

export const SKILL_BAR_SLOTS = 8;
/** Potion slots: the best potion of that kind in the bag. */
export const POTION_HP = "potion:hp";
export const POTION_MANA = "potion:mana";
export const POTION_ENTRIES = [POTION_HP, POTION_MANA] as const;

const isPotionEntry = (v: string) => (POTION_ENTRIES as readonly string[]).includes(v);

/** A bar from storage: known skills and potion slots only, no repeats, exactly eight slots ("" is empty). */
export function normalizeSkillBar(raw: unknown, known: readonly string[]): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const bar: string[] = [];
  for (let i = 0; i < SKILL_BAR_SLOTS; i++) {
    const v = raw[i];
    const ok = typeof v === "string" && v !== "" && !seen.has(v) && (isPotionEntry(v) || (known.includes(v) && Boolean(SKILLS[v])));
    if (ok) seen.add(v);
    bar.push(ok ? v : "");
  }
  return bar;
}

/** Until the Legend arranges it: their class's skills, then the Church's, then the potions (learned only). */
export function defaultSkillBar(classId: ClassId, known: readonly string[]): string[] {
  const learned = SKILL_LIST.filter((s) => known.includes(s.id) && skillForClass(s, classId) && s.id !== "light-orb");
  const own = learned.filter((s) => s.classId === classId);
  const church = learned.filter((s) => s.classId === "any");
  const picks = [...own, ...church].map((s) => s.id).slice(0, SKILL_BAR_SLOTS - POTION_ENTRIES.length);
  const bar = [...picks, ...POTION_ENTRIES];
  while (bar.length < SKILL_BAR_SLOTS) bar.push("");
  return bar;
}

/** The bar as it stands: the Legend's arrangement (minus anything no longer theirs), or the default. */
export function skillBarOf(p: { skillBar?: string[]; skills: string[] }, classId: ClassId): string[] {
  const usable = p.skills.filter((id) => SKILLS[id] && skillForClass(SKILLS[id]!, classId));
  return p.skillBar ? (normalizeSkillBar(p.skillBar, usable) ?? defaultSkillBar(classId, usable)) : defaultSkillBar(classId, usable);
}

/** Client → server: save the bar (GROWTH_MESSAGES.skillBar, answered with HubResponse). */
export interface SkillBarRequest {
  bar: string[];
  requestId: string;
}
