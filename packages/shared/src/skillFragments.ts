// Skill fragments (canon "Monster Skill Drops": "Certain monsters across the
// galaxy carry skill fragments, skill crystals, or ability cores within
// them"; "Defeating a dungeon boss drops … occasional skill fragments").
//
// A fragment is a shard of one skill core (rareSkills.ts): one of the skills
// no trainer teaches. Fragments drop more often than whole cores, from strong
// monsters, chests and bosses, and only for cores of the finder's own class
// that they haven't learned. A set of the same kind binds into the core
// itself, which is then absorbed like any core (skillBooks.ts). So hunting a
// core always gets somewhere, even on unlucky runs.
//
// Like cores, fragments are bound to the Legend who found them: never given,
// sold or traded. They ride in the run bag (lost on death, banked with the
// run). Held in progress/{uid}.fragments: core skill id → count, written only
// by the server. Drop chances and the set size are placeholders
// (docs/decisions.md, "Skill fragments").

import type { ClassId } from "./classes";
import { SKILLS } from "./economy";
import type { LootSource } from "./growth/loot";
import { coresAt } from "./rareSkills";

export const FRAGMENTS = {
  /** Fragments of one kind that bind into its core (placeholder). */
  perCore: 5,
  /** Chance of a fragment per source, before Luck (placeholders). */
  chance: { kill: 0, heavy: 0.03, chest: 0.025, boss: 0.2, bonus: 0.3 } as Record<LootSource, number>,
  /** Most of one kind a Legend holds (a set, and a set's worth more). */
  maxStack: 10,
} as const;

/** "Gravebreaker Fragment". */
export function fragmentName(skillId: string): string {
  return `${SKILLS[skillId]?.name ?? skillId} Fragment`;
}

/** Is this the id of a skill core (the only skills that come in fragments)? */
export const isFragmentSkill = (skillId: string) => SKILLS[skillId]?.rare === "core";

/**
 * One Legend's fragment roll from a source (null: nothing). Only cores of
 * their class found at this depth, and not ones they already know. Luck
 * (`luckTilt` 0..1) raises the chance by up to half (canon: Luck influences
 * "rare skill drop rates").
 */
export function rollFragment(
  source: LootSource,
  floor: number,
  classId: ClassId,
  known: ReadonlySet<string> | readonly string[],
  luckTilt: number,
  rng: () => number,
): string | null {
  const has = (id: string) => (Array.isArray(known) ? known.includes(id) : (known as ReadonlySet<string>).has(id));
  const pool = coresAt(floor, classId).filter((s) => !has(s.id));
  if (!pool.length) return null;
  const luck = 1 + 0.5 * Math.max(0, Math.min(1, luckTilt));
  if (rng() >= FRAGMENTS.chance[source] * luck) return null;
  return pool[Math.floor(rng() * pool.length)]!.id;
}

export function normalizeFragments(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!isFragmentSkill(k)) continue;
    if (typeof v === "number" && Number.isInteger(v) && v > 0) out[k] = Math.min(FRAGMENTS.maxStack, v);
  }
  return Object.keys(out).length ? out : undefined;
}

/** Why these fragments can't be bound yet (null: they can). */
export function bindBlock(
  skillId: string,
  classId: ClassId,
  p: { fragments?: Record<string, number>; skills: string[]; books?: Record<string, number> },
): string | null {
  const skill = SKILLS[skillId];
  if (!skill || !isFragmentSkill(skillId)) return "Those aren't skill fragments.";
  if (skill.classId !== classId) return "These fragments belong to another class.";
  if (p.skills.includes(skillId)) return `You already know ${skill.name}.`;
  if ((p.books?.[skillId] ?? 0) > 0) return `You already hold a ${skill.name} Core. Absorb it first.`;
  const have = p.fragments?.[skillId] ?? 0;
  if (have < FRAGMENTS.perCore) return `You need ${FRAGMENTS.perCore} fragments (you have ${have}).`;
  return null;
}

export const FRAGMENT_MESSAGES = {
  /** Client → server (room.request): { skill, requestId } → BookResponse. Bind a set of fragments into its core. */
  bind: "fragments:bind",
} as const;

export interface BindFragmentsRequest {
  skill: string;
  requestId: string;
}
