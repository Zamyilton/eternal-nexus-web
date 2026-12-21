// First Steps: a short guide for a brand-new Legend's first ten minutes.
//
// Every step is read from what the server already saved (skills learned,
// floors cleared, Nexium banked, stat points placed), so the guide can't be
// faked or skipped by the client and needs no progress of its own. It shows
// only to Legends made after it existed (grants.guide === false) and goes away
// for good once finished or put away (grants.guide === true).

import type { ClassId } from "./classes";
import { NPCS, SKILLS, type NpcId } from "./economy";
import type { ProgressDoc } from "./legend";
import { STAT_IDS } from "./stats";

export type FirstStepId = "skill" | "floor" | "bank" | "stats";

export interface FirstStep {
  id: FirstStepId;
  /** What to do, in a few words. */
  title: string;
  /** How, in a sentence. */
  hint: string;
  done: boolean;
}

/** The Denizen who teaches a class its first skills (economy.ts SKILLS). */
export function classTrainerOf(classId: ClassId): NpcId {
  const first = Object.values(SKILLS)
    .filter((s) => s.classId === classId && !s.rank && !s.rare && !s.power && !s.retired && !s.subclass && !s.branch)
    .sort((a, b) => a.price - b.price)[0];
  return first?.trainer ?? "kaelan";
}

/** Is the guide showing for this Legend? */
export function firstStepsActive(p: ProgressDoc | null | undefined): boolean {
  return !!p && p.grants.guide === false;
}

export function firstStepsOf(p: ProgressDoc, classId: ClassId): FirstStep[] {
  const trainer = NPCS[classTrainerOf(classId)];
  const learned = p.skills.some((id) => {
    const s = SKILLS[id];
    return !!s && s.classId === classId && s.price > 0;
  });
  const placed = STAT_IDS.some((id) => (p.alloc[id] ?? 0) > 0);
  return [
    {
      id: "skill",
      title: `Learn a skill from ${trainer.name}`,
      hint: `Find ${trainer.name.split(" ").pop()} at the ${trainer.title} and spend some of your starting Nexium on your first skill.`,
      done: learned,
    },
    {
      id: "floor",
      title: "Clear floor 1 of Terra",
      hint: "Step through the Portal Gate to the Architect's dungeon and defeat every monster on the floor.",
      done: p.deepestFloor >= 1,
    },
    {
      id: "bank",
      title: "Bank what you find",
      hint: "Nexium you pick up is lost if you fall. Leave the run alive, or reach floor 10, to bank it.",
      done: p.grants.firstBank === true || p.checkpointFloor >= 10,
    },
    {
      id: "stats",
      title: "Place your stat points",
      hint: "Each level brings stat points. Open your Stats (Menu → Legend) and place them yourself.",
      done: placed,
    },
  ];
}

/** The step to work on now (the first not done), or null when all are. */
export function currentFirstStep(steps: FirstStep[]): FirstStep | null {
  return steps.find((s) => !s.done) ?? null;
}
