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
//
// Water, Wind, Light and Dark are the web edition's own affinities
// (decisions.md "Elements and interactions"): canon names only the four
// above. They are ordinary Mage affinities with their own spell lines, and
// stay apart from canon's quest-reward Special Powers (Storm, Shadow,
// Celestial Manipulation and the rest), which no Mage can learn this way.
// Each affinity resists its own element, and elements meet in fixed ways
// (REACTIONS below): water conducts lightning, fire melts ice, wind spreads
// fire, earth grounds lightning, light and dark undo each other.

import type { ClassId } from "./classes";
import type { ProgressDoc } from "./legend";

export const ELEMENT_IDS = ["fire", "ice", "lightning", "earth", "water", "wind", "light", "dark"] as const;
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
  /** Named in canon (the Elementalist's four), or the web edition's own (decisions.md). */
  canon: boolean;
}

export const ELEMENTS: Record<ElementId, ElementInfo> = {
  fire: {
    id: "fire",
    name: "Fire",
    branch: "Pyromancer",
    plays: "Burns over time and bursts in flame. Wins long fights.",
    color: "#FF8A3D",
    accent: "#FFE2A8",
    canon: true,
  },
  ice: {
    id: "ice",
    name: "Ice",
    branch: "Cryomancer",
    plays: "Slows and freezes. Keeps danger at arm's length.",
    color: "#8FD8FF",
    accent: "#EAF8FF",
    canon: true,
  },
  lightning: {
    id: "lightning",
    name: "Lightning",
    branch: "Electromancer",
    plays: "Chains between foes and stuns them. Fast and sharp.",
    color: "#FFE27A",
    accent: "#FFFFFF",
    canon: true,
  },
  earth: {
    id: "earth",
    name: "Earth",
    branch: "Geomancer",
    plays: "Controls the ground: spikes, quakes and walls that block.",
    color: "#C8A070",
    accent: "#F2DFC0",
    canon: true,
  },
  // The web edition's own affinities (not canon; "branch" names are placeholders).
  water: {
    id: "water",
    name: "Water",
    branch: "Tidecaller",
    plays: "Soaks and shoves. Soaked foes carry lightning to each other.",
    color: "#3FA9F5",
    accent: "#CDEBFF",
    canon: false,
  },
  wind: {
    id: "wind",
    name: "Wind",
    branch: "Galecaller",
    plays: "Cuts, throws foes back and fans flames wider. Never stands still.",
    color: "#9FE8C8",
    accent: "#F0FFF8",
    canon: false,
  },
  light: {
    id: "light",
    name: "Light",
    branch: "Dawncaller",
    plays: "Lances and bursts that mark foes to take more. Burns away the dark.",
    color: "#FFF1B0",
    accent: "#FFFFFF",
    canon: false,
  },
  dark: {
    id: "dark",
    name: "Dark",
    branch: "Duskcaller",
    plays: "Saps foes' strength and drinks their life. Smothers the light.",
    color: "#7A4FD6",
    accent: "#D9C8FF",
    canon: false,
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

/* ---------- Resistance and interactions ---------- */

/**
 * Natural resistance: a Mage takes less from the elements of their own
 * affinities (fire Mages from fire; ice and water Mages from both water and
 * cold; and so on), and the conditions those elements leave on them are
 * shorter. Placeholder numbers (decisions.md).
 */
export const ELEMENT_RESIST = {
  /** Share of an element's damage a resistant Legend still takes. */
  damage: 0.65,
  /** Share of a condition's length (burning, soaked, gloom) they still suffer. */
  condition: 0.5,
} as const;

/** Elements each affinity resists. */
export const RESISTS: Record<ElementId, readonly ElementId[]> = {
  fire: ["fire"],
  ice: ["ice", "water"],
  lightning: ["lightning"],
  earth: ["earth"],
  water: ["water", "ice"],
  wind: ["wind"],
  light: ["light"],
  dark: ["dark"],
};

/** Does a Legend with these affinities resist this element? */
export function resists(affinities: readonly ElementId[] | undefined, element: ElementId | undefined): boolean {
  if (!element || !affinities?.length) return false;
  return affinities.some((a) => RESISTS[a]?.includes(element));
}

/**
 * How elements meet (shown in the fight with a label and a burst):
 *  conduct: lightning on a soaked foe hits harder and leaps to every soaked foe near it
 *  melt:    fire on a frozen (or chilled) foe thaws it at once, for a burst of extra damage
 *  spread:  wind on a burning foe carries the flames to those around it (in the wilds, the grass too)
 *  ground:  earth stops lightning: an earth wall blocks bolts and leaps, and earth Mages take less from it
 *  purge:   light on a foe in gloom (or dark on a radiant one) burns the mark away for extra damage
 *  quench:  water puts out burning (and a soaked foe can't be set alight for a moment)
 */
export type ReactionKind = "conduct" | "melt" | "spread" | "ground" | "purge" | "quench";

export const REACTIONS = {
  conduct: { damage: 1.5, leap: 5, leapShare: 0.6 },
  melt: { damage: 1.5 },
  spread: { radius: 3.5, share: 0.8 },
  ground: { legendShare: 0.5 },
  purge: { damage: 1.4 },
} as const;

export const REACTION_LABEL: Record<ReactionKind, string> = {
  conduct: "Conducted!",
  melt: "Melted!",
  spread: "Fanned!",
  ground: "Grounded!",
  purge: "Purged!",
  quench: "Quenched!",
};

/* ---------- Messages ---------- */

export const MAGIC_MESSAGES = {
  /** Client → server (request): choose an elemental affinity (ChooseAffinityRequest → HubResponse). */
  choose: "magic:choose",
} as const;

export interface ChooseAffinityRequest {
  element: ElementId;
  requestId: string;
}
