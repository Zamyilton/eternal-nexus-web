// A Legend's path: the subclass they specialise into, then its branch.
// Source: docs/canon.md → "Classes & Subclasses" (what each one is) and
// "Stats System" (which of them grow which stats faster).
//
// Canon fixes what each subclass and branch is for and which stats they grow
// fastest: Knights and Guardians HP; Knights and Berserkers Strength;
// Guardians Defense at double the rate; Duelists and Assassins Agility;
// Patrons Charisma; Assassins and Smugglers Perception. Those growth rates are
// canon, their sizes placeholders. Every combat passive below (damage taken,
// crit, Nexium found…) is a web-edition placeholder in the spirit of the canon
// description (docs/decisions.md lists them). Choosing a path is permanent;
// only the owner's class-change tool undoes it.

import { CLASSES, type BranchId, type ClassId, type SubclassDefinition, type SubclassId } from "./classes";
import { ELEMENT_IDS, type ElementId, type MagicProgress } from "./magic";
import { getMartialRank, type MartialRankTier } from "./ranks";
import type { StatId } from "./stats";

/** Combat and trade modifiers a path gives (1 = no change for multipliers, 0 for additions). */
export interface PathMods {
  /** Outgoing damage. */
  damage: number;
  /** Damage taken. */
  taken: number;
  /** Added critical-hit chance. */
  crit: number;
  /** Critical hits hit this much harder. */
  critDamage: number;
  /** Healing done. */
  heal: number;
  /** Guard, ward and shield strength. */
  ward: number;
  /** How long slows, freezes, stuns, roots, curses and taunts last. */
  status: number;
  /** Traps' and turrets' damage. */
  gadget: number;
  /** Nexium found. */
  nexium: number;
  /** Added dodge chance. */
  dodge: number;
  /** Parry window and counter. */
  parry: number;
  /** How long a Legend stays hidden (smoke, shadows). */
  cloak: number;
  /** Strength of the buffs a Legend casts on allies. */
  buff: number;
  /** Damage against the Undead (canon: Paladins turn undead). */
  undead: number;
  /** Elemental spells of these elements hit harder. */
  element: Partial<Record<ElementId, number>>;
  /** Market discount added on top of Charisma's (0.05 = 5% cheaper). */
  prices: number;
}

export const NO_MODS: PathMods = {
  damage: 1,
  taken: 1,
  crit: 0,
  critDamage: 1,
  heal: 1,
  ward: 1,
  status: 1,
  gadget: 1,
  nexium: 1,
  dodge: 0,
  parry: 1,
  cloak: 1,
  buff: 1,
  undead: 1,
  element: {},
  prices: 0,
};

/** How a path shows on the Legend: an item in the off hand, headwear, and the colour of their aura. */
export interface PathLook {
  /** Model in the left hand (legend-arms.glb), replacing the class's own off-hand item. */
  offhand?: string;
  /** Headwear it adds (the Assassin's and Smuggler's hood). */
  head?: "hood";
  /** Aura and name-tag colour. */
  color: string;
}

export interface PathPerk {
  /** Canon: stats this path grows faster (each placed point is worth this many; the class's affinities are worth 1.5). */
  growth: Partial<Record<StatId, number>>;
  mods: Partial<PathMods>;
  /** What the path does, for the choice screen. */
  passive: string[];
  look: PathLook;
}

const ALL_ELEMENTS = (n: number): Partial<Record<ElementId, number>> => Object.fromEntries(ELEMENT_IDS.map((e) => [e, n]));

export const SUBCLASS_PERKS: Record<SubclassId, PathPerk> = {
  knight: {
    growth: { hp: 1.5, strength: 1.75 },
    mods: { taken: 0.9 },
    passive: ["Grows HP and Strength faster (canon).", "Takes 10% less damage behind the shield."],
    look: { offhand: "shield_badge_color", color: "#C9D3E0" },
  },
  duelist: {
    growth: { agility: 1.75 },
    mods: { crit: 0.06, dodge: 0.04 },
    passive: ["Grows Agility fastest (canon).", "+6% critical chance and +4% dodge."],
    look: { offhand: "dagger", color: "#FF8A3D" },
  },
  elementalist: {
    growth: {},
    mods: { element: ALL_ELEMENTS(1.15) },
    passive: ["Elemental spells deal 15% more damage."],
    look: { color: "#A98BFF" },
  },
  enchanter: {
    growth: {},
    mods: { buff: 1.25, ward: 1.25, status: 1.2 },
    passive: ["Buffs and wards 25% stronger.", "Curses, slows and stuns last 20% longer."],
    look: { offhand: "wand", color: "#C9B8FF" },
  },
  trader: {
    growth: {},
    mods: { nexium: 1.15, prices: 0.05 },
    passive: ["Finds 15% more Nexium.", "5% better prices at the market."],
    look: { offhand: "spellbook_closed", color: "#E8C46A" },
  },
  entrepreneur: {
    growth: {},
    mods: { gadget: 1.25 },
    passive: ["Traps and turrets hit 25% harder."],
    look: { offhand: "arrow_crossbow_bundle", color: "#FFB347" },
  },
};

/** Elementalist branches deepen one element (canon: each is one element's master). */
export const BRANCH_ELEMENT: Partial<Record<BranchId, ElementId>> = {
  pyromancer: "fire",
  cryomancer: "ice",
  electromancer: "lightning",
  geomancer: "earth",
};

export const BRANCH_PERKS: Record<BranchId, PathPerk> = {
  paladin: {
    growth: {},
    mods: { heal: 1.3, undead: 1.3 },
    passive: ["Heals 30% more.", "30% more damage against the Undead (canon: turns undead)."],
    look: { offhand: "shield_badge_color", color: "#E8C46A" },
  },
  berserker: {
    growth: { strength: 1.75 },
    mods: { damage: 1.15, taken: 1.08 },
    passive: ["Grows Strength fastest (canon).", "15% more damage, 8% more damage taken (canon: sacrifices defense)."],
    look: { offhand: "axe_1handed", color: "#E5484D" },
  },
  guardian: {
    growth: { hp: 1.5, defense: 2 },
    mods: { taken: 0.88, ward: 1.2 },
    passive: ["Grows Defense at double the rate, and HP faster (canon).", "Takes 12% less damage; guards hold 20% more."],
    look: { offhand: "shield_spikes_color", color: "#8FB8E8" },
  },
  swashbuckler: {
    growth: {},
    mods: { dodge: 0.05, critDamage: 1.1 },
    passive: ["+5% dodge.", "Critical hits strike 10% harder."],
    look: { offhand: "dagger", color: "#FF8A3D" },
  },
  assassin: {
    growth: { agility: 1.75, perception: 1.75 },
    mods: { critDamage: 1.25, cloak: 1.5 },
    passive: ["Grows Agility and Perception fastest (canon).", "Critical hits strike 25% harder; stays hidden 50% longer."],
    look: { offhand: "dagger", head: "hood", color: "#A98BFF" },
  },
  "true-duelist": {
    growth: {},
    mods: { parry: 1.5, crit: 0.04 },
    passive: ["Parries last 50% longer and answer 50% harder.", "+4% critical chance."],
    look: { color: "#EDE6D6" },
  },
  pyromancer: {
    growth: {},
    mods: { element: { fire: 1.25 } },
    passive: ["Fire spells deal 25% more damage."],
    look: { color: "#FF8A3D" },
  },
  cryomancer: {
    growth: {},
    mods: { element: { ice: 1.25 } },
    passive: ["Ice spells deal 25% more damage."],
    look: { color: "#8FD8FF" },
  },
  electromancer: {
    growth: {},
    mods: { element: { lightning: 1.25 } },
    passive: ["Lightning spells deal 25% more damage."],
    look: { color: "#F2E86D" },
  },
  geomancer: {
    growth: {},
    mods: { element: { earth: 1.25 } },
    passive: ["Earth spells deal 25% more damage."],
    look: { color: "#C9A86A" },
  },
  buffer: {
    growth: {},
    mods: { buff: 1.3 },
    passive: ["Buffs on allies 30% stronger (canon: maximises buff potency)."],
    look: { offhand: "wand", color: "#7CF2B0" },
  },
  debuffer: {
    growth: {},
    mods: { status: 1.3 },
    passive: ["Curses, hexes and slows last 30% longer."],
    look: { offhand: "wand", color: "#9BD15A" },
  },
  "utility-enchanter": {
    growth: {},
    mods: { cloak: 1.5, status: 1.15 },
    passive: ["Invisibility lasts 50% longer; crowd control 15% longer."],
    look: { offhand: "wand", color: "#7FD8FF" },
  },
  "merchant-trade": {
    growth: {},
    mods: { nexium: 1.1, prices: 0.05 },
    passive: ["Finds 10% more Nexium.", "Another 5% off at the market."],
    look: { offhand: "spellbook_closed", color: "#E8C46A" },
  },
  smuggler: {
    growth: { perception: 1.75 },
    mods: { cloak: 1.5, dodge: 0.03 },
    passive: ["Grows Perception fastest (canon).", "Stays hidden 50% longer; +3% dodge."],
    look: { offhand: "dagger", head: "hood", color: "#A98BFF" },
  },
  artisan: {
    growth: {},
    mods: { ward: 1.15, gadget: 1.1 },
    passive: ["Barricades and wards hold 15% more; gadgets hit 10% harder."],
    look: { offhand: "axe_1handed", color: "#C9A86A" },
  },
  inventor: {
    growth: {},
    mods: { gadget: 1.3 },
    passive: ["Traps and turrets hit 30% harder."],
    look: { offhand: "arrow_crossbow_bundle", color: "#FF8A3D" },
  },
  tycoon: {
    growth: {},
    mods: { nexium: 1.2 },
    passive: ["Finds 20% more Nexium."],
    look: { offhand: "mug_full", color: "#E8C46A" },
  },
  patron: {
    growth: { charisma: 1.75 },
    mods: { buff: 1.25, heal: 1.15 },
    passive: ["Grows Charisma fastest (canon).", "Buffs on allies 25% stronger; heals 15% more."],
    look: { offhand: "spellbook_open", color: "#7CF2B0" },
  },
};

/** What a Legend has chosen (absent until they choose). */
export interface PathChoice {
  subclass?: SubclassId;
  branch?: BranchId;
}

export function subclassDef(classId: ClassId, id: SubclassId | undefined): SubclassDefinition | undefined {
  return id ? CLASSES[classId].subclasses.find((s) => s.id === id) : undefined;
}

export function subclassOfBranch(branch: BranchId): { classId: ClassId; subclass: SubclassDefinition } | undefined {
  for (const c of Object.values(CLASSES))
    for (const s of c.subclasses) if (s.branches.some((b) => b.id === branch)) return { classId: c.id, subclass: s };
  return undefined;
}

export function branchName(branch: BranchId): string {
  return subclassOfBranch(branch)?.subclass.branches.find((b) => b.id === branch)?.name ?? branch;
}

export function subclassName(classId: ClassId, id: SubclassId): string {
  return subclassDef(classId, id)?.name ?? id;
}

/** "Knight", "Knight · Guardian", or "" with no path yet. */
export function pathTitle(classId: ClassId, p: PathChoice): string {
  if (!p.subclass) return "";
  const s = subclassName(classId, p.subclass);
  return p.branch ? `${s} · ${branchName(p.branch)}` : s;
}

/** Everything the path gives in combat, subclass and branch together. */
export function pathMods(p: PathChoice): PathMods {
  const out: PathMods = { ...NO_MODS, element: {} };
  const perks = [p.subclass ? SUBCLASS_PERKS[p.subclass] : null, p.branch ? BRANCH_PERKS[p.branch] : null];
  for (const perk of perks) {
    if (!perk) continue;
    const m = perk.mods;
    for (const k of ["damage", "taken", "critDamage", "heal", "ward", "status", "gadget", "nexium", "parry", "cloak", "buff", "undead"] as const)
      if (m[k] !== undefined) out[k] *= m[k];
    for (const k of ["crit", "dodge", "prices"] as const) if (m[k] !== undefined) out[k] += m[k];
    for (const [el, v] of Object.entries(m.element ?? {}) as Array<[ElementId, number]>) out.element[el] = (out.element[el] ?? 1) * v;
  }
  return out;
}

/** Canon: how fast the path grows a stat (the best of the class's affinity and the path's own rate); undefined if it doesn't. */
export function pathGrowth(p: PathChoice | undefined, stat: StatId): number | undefined {
  if (!p) return undefined;
  const a = p.subclass ? SUBCLASS_PERKS[p.subclass].growth[stat] : undefined;
  const b = p.branch ? BRANCH_PERKS[p.branch].growth[stat] : undefined;
  if (a === undefined && b === undefined) return undefined;
  return Math.max(a ?? 0, b ?? 0);
}

/** How the path looks: the branch's look over the subclass's. */
export function pathLook(p: PathChoice): PathLook | null {
  if (p.branch) {
    const b = BRANCH_PERKS[p.branch].look;
    const s = p.subclass ? SUBCLASS_PERKS[p.subclass].look : undefined;
    return { ...b, offhand: b.offhand ?? (b.head ? s?.offhand : undefined) };
  }
  return p.subclass ? SUBCLASS_PERKS[p.subclass].look : null;
}

/** Why this Legend can't choose this subclass (null: they can). */
export function subclassBlock(classId: ClassId, rank: MartialRankTier, p: PathChoice, id: unknown): string | null {
  const def = CLASSES[classId].subclasses.find((s) => s.id === id);
  if (!def) return `That isn't a ${CLASSES[classId].name} subclass.`;
  if (p.subclass) return p.subclass === id ? "You already walk that path." : "Your path is already chosen.";
  if (rank < def.unlockRankTier) return `Reach the rank of ${rankLabel(def.unlockRankTier)} first.`;
  return null;
}

/** Why this Legend can't choose this branch (null: they can). Elementalist branches need that element's affinity (decisions.md). */
export function branchBlock(classId: ClassId, rank: MartialRankTier, p: PathChoice, id: unknown, magic?: MagicProgress): string | null {
  const sub = subclassDef(classId, p.subclass);
  if (!sub) return "Choose your subclass first.";
  const def = sub.branches.find((b) => b.id === id);
  if (!def) return `That isn't a branch of the ${sub.name} path.`;
  if (p.branch) return p.branch === id ? "You already walk that path." : "Your branch is already chosen.";
  if (rank < sub.branchUnlockRankTier) return `Reach the rank of ${rankLabel(sub.branchUnlockRankTier)} first.`;
  const element = BRANCH_ELEMENT[def.id];
  if (element && !(magic?.affinities ?? []).includes(element)) return `A ${def.name} needs an affinity for that element.`;
  return null;
}

const rankLabel = (tier: number) => getMartialRank(tier)?.name ?? `rank ${tier}`;
