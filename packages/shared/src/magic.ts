// Mage elemental affinity and mastery (canon: Classes → Mage → Elementalist:
// "fire, ice, lightning, and earth"; the Pyromancer, Cryomancer, Electromancer
// and Geomancer branches and their key abilities).
//
// Every Mage holds one elemental affinity, chosen at creation (existing Mages
// choose on their next visit). Spells of an element are taught by Astral
// Transmuter Thalorin as the Legend's mastery of it grows. Mastery is earned
// only by spells of that element hitting monsters in Terra, so it can't be
// farmed by casting at nothing. Mastering an element (Master tier) opens one
// more affinity; mastered elements stay usable. When the Elementalist
// subclass arrives with the rank system, its branch builds on a mastered
// element (docs/decisions.md). Tier names, thresholds and pacing are
// placeholders: canon names the elements and spells, not the numbers.

import type { ClassId } from "./classes";
import type { ProgressDoc } from "./legend";

export const ELEMENT_IDS = ["fire", "ice", "lightning", "earth"] as const;
export type ElementId = (typeof ELEMENT_IDS)[number];

export const isElementId = (v: unknown): v is ElementId => typeof v === "string" && (ELEMENT_IDS as readonly string[]).includes(v);

export interface ElementInfo {
  id: ElementId;
  name: string;
  /** The Elementalist branch built on it (canon). */
  branch: string;
  /** How it plays, in a line (affinity picker, Thalorin). */
  plays: string;
  /** Main and highlight colours (circles, bolts, impacts, the 2D view). */
  color: string;
  accent: string;
}

export const ELEMENTS: Record<ElementId, ElementInfo> = {
  fire: {
    id: "fire",
    name: "Fire",
    branch: "Pyromancer",
    plays: "Burns over time and bursts in flame. Wins long fights.",
    color: "#FF8A3D",
    accent: "#FFE2A8",
  },
  ice: {
    id: "ice",
    name: "Ice",
    branch: "Cryomancer",
    plays: "Slows and freezes. Keeps danger at arm's length.",
    color: "#8FD8FF",
    accent: "#EAF8FF",
  },
  lightning: {
    id: "lightning",
    name: "Lightning",
    branch: "Electromancer",
    plays: "Chains between foes and stuns them. Fast and sharp.",
    color: "#FFE27A",
    accent: "#FFFFFF",
  },
  earth: {
    id: "earth",
    name: "Earth",
    branch: "Geomancer",
    plays: "Controls the ground: spikes, quakes and walls that block.",
    color: "#C8A070",
    accent: "#F2DFC0",
  },
};

/** Mastery tiers and the points each needs (placeholder pacing). */
export const MASTERY_TIERS = [
  { name: "Novice", points: 0 },
  { name: "Adept", points: 150 },
  { name: "Expert", points: 600 },
  { name: "Master", points: 1500 },
] as const;

export type MasteryTier = 0 | 1 | 2 | 3;
export const MASTER_TIER: MasteryTier = 3;

export function masteryTier(points: number): MasteryTier {
  let tier: MasteryTier = 0;
  for (let i = 0; i < MASTERY_TIERS.length; i++) if (points >= MASTERY_TIERS[i]!.points) tier = i as MasteryTier;
  return tier;
}

/** Progress within the current tier (for the stats panel's bar). */
export function masteryProgress(points: number): { tier: MasteryTier; name: string; into: number; needed: number; fraction: number; master: boolean } {
  const tier = masteryTier(points);
  const here = MASTERY_TIERS[tier]!;
  const next = MASTERY_TIERS[tier + 1];
  if (!next) return { tier, name: here.name, into: points - here.points, needed: 0, fraction: 1, master: true };
  const into = points - here.points;
  const needed = next.points - here.points;
  return { tier, name: here.name, into, needed, fraction: Math.min(1, into / needed), master: false };
}

/**
 * Mastery points for one spell hit on a monster that counts (not summoned,
 * not shielded, and the hit did damage). Deeper floors teach faster.
 */
export function masteryPerHit(floor: number): number {
  return 1 + Math.floor(Math.max(0, floor - 1) / 10);
}

/** A Mage's magic, in progress/{uid}.magic (written by the server only). */
export interface MagicProgress {
  /** Elements held, in the order chosen (the first is the primary). */
  affinities: ElementId[];
  /** Mastery points per element. */
  mastery: Partial<Record<ElementId, number>>;
}

export function emptyMagic(): MagicProgress {
  return { affinities: [], mastery: {} };
}

export function normalizeMagic(raw: unknown): MagicProgress | undefined {
  const d = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!d) return undefined;
  const affinities = Array.isArray(d.affinities) ? [...new Set(d.affinities.filter(isElementId))] : [];
  const mastery: Partial<Record<ElementId, number>> = {};
  const m = d.mastery && typeof d.mastery === "object" ? (d.mastery as Record<string, unknown>) : {};
  for (const id of ELEMENT_IDS) {
    const v = m[id];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) mastery[id] = Math.floor(v);
  }
  if (!affinities.length && !Object.keys(mastery).length) return undefined;
  return { affinities, mastery };
}

export function magicOf(p: Pick<ProgressDoc, "magic">): MagicProgress {
  return p.magic ?? emptyMagic();
}

/** How many affinities this Mage may hold: one, plus one for every mastered element. */
export function affinitySlots(magic: MagicProgress): number {
  const mastered = ELEMENT_IDS.filter((e) => masteryTier(magic.mastery[e] ?? 0) === MASTER_TIER).length;
  return Math.min(ELEMENT_IDS.length, 1 + mastered);
}

/** Can this Legend choose another affinity now (and is it free: the first, or one opened by mastery)? */
export function canChooseAffinity(classId: ClassId, magic: MagicProgress): boolean {
  return classId === "mage" && magic.affinities.length < affinitySlots(magic);
}

/* ---------- Messages ---------- */

export const MAGIC_MESSAGES = {
  /** Client → server (request): choose an elemental affinity (ChooseAffinityRequest → HubResponse). */
  choose: "magic:choose",
} as const;

export interface ChooseAffinityRequest {
  element: ElementId;
  requestId: string;
}
