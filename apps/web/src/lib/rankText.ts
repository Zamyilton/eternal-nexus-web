// How a Legend's rank reads on name tags and cards: "Lv 12 · Primordial
// Adept · Knight". Their path (subclass, branch) stands in for the class once
// they have one.

import { CLASSES, getMartialRank, type ClassId } from "@eternal-nexus/shared";

export function rankName(rank: number | undefined): string {
  return getMartialRank(rank || 1)?.name ?? "Novice Channeler";
}

/** The second line of a name tag. */
export function plateLine(level: number, classId: ClassId, rank?: number, path?: string): string {
  return `Lv ${level} · ${rankName(rank)} · ${path || CLASSES[classId].name}`;
}

interface Ranked {
  name: string;
  level: number;
  classId: string;
  rank?: number;
  path?: string;
}

/** A player card's standing line for someone in view ("Lv 12 · Primordial Adept · Knight"), or null. */
export function cardLineOf(name: string, legends: { forEach(cb: (v: Ranked) => void): void } | undefined | null): string | null {
  let out: string | null = null;
  legends?.forEach((l) => {
    if (!out && l.name === name && l.classId in CLASSES) out = plateLine(l.level, l.classId as ClassId, l.rank, l.path);
  });
  return out;
}
