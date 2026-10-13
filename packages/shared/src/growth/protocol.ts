// Messages for growth: placing stat points, the Stat Reallocator, buying,
// selling and upgrading gear, and the public "checking my stats" gesture.
// The server checks everything (who you are, where you stand, what you own,
// what you can afford) before saving; the client never writes any of it.

import { BRANCH_PERKS, SUBCLASS_PERKS } from "../paths";
import type { ClassId } from "../classes";
import type { ProgressDoc } from "../legend";
import type { StatBlock, StatId } from "../stats";
import { GEAR, type GearInstance, type GearLook, type GearSlot, type Rarity } from "./gear";
import { equippedGear } from "./build";
import type { ElementId, MasteryTier } from "../magic";

export const GROWTH_MESSAGES = {
  /** Place unspent stat points (Aetheria or Terra). */
  allocate: "growth:allocate",
  /** Reset every placed point for the Stat Reallocator's fee (Aetheria, beside them). */
  reallocate: "growth:reallocate",
  /** Buy a piece of gear from the Denizen who sells it. */
  buyGear: "growth:buyGear",
  focusForm: "growth:focusForm",
  /** Sell gear and stackables to the Market Trader. */
  sell: "growth:sell",
  /** Upgrade a piece at the Blacksmith. */
  upgrade: "growth:upgrade",
  disintegrationUpgrade: "growth:disintegrationUpgrade",
  /** Buy more gear bag space (Aetheria, from the Bag; economy.ts BAG_UPGRADE). */
  bag: "growth:bag",
  /** Arrange the skill bar (skillBar.ts SkillBarRequest; Aetheria or Terra). */
  skillBar: "growth:skillBar",
  /** The stats panel opened or closed (others see the gesture). */
  panel: "growth:panel",
  /** Ask to see another Legend's stats (only if they share them). */
  peek: "growth:peek",
  /** Server → one client: your progress changed (XP, a level-up, loot banked). */
  progress: "growth:progress",
  /** Server → one client: the owner moved your Legend to another class (reload the Legend). */
  classChanged: "growth:classChanged",
} as const;

export interface AllocateRequest {
  points: Partial<Record<StatId, number>>;
  requestId: string;
}
export interface ReallocateRequest {
  requestId: string;
}
export interface BuyGearRequest {
  baseId: string;
  rarity: Rarity;
  requestId: string;
}
export interface SellRequest {
  /** Gear instance ids. */
  gear?: string[];
  /** Stackables: id → how many. */
  items?: Record<string, number>;
  requestId: string;
}
export interface BagRequest {
  requestId: string;
}
export interface UpgradeRequest {
  gearId: string;
  requestId: string;
}

/** 0: panel closed. 1: open, numbers private. 2: open and shared (others may look). */
export type PanelState = 0 | 1 | 2;
export interface PanelMessage {
  state: PanelState;
}

/** Another Legend's key in the room's state (session id in Aetheria, player id in Terra). */
export interface PeekRequest {
  id: string;
}
export type PeekResponse =
  | { ok: true; name: string; classId: ClassId; level: number; stats: StatBlock; power: number }
  | { ok: false; error: string };

/** Server → one client in Terra (and after admin changes): fresh progress and what changed. */
export interface ProgressMessage {
  progress: ProgressDoc;
  /** Levels just gained (a level-up moment). */
  levelsGained?: number;
  /** XP just awarded. */
  xp?: number;
  /** Elemental mastery tiers just reached (magic.ts): a moment for the Legend. */
  mastery?: Array<{ element: ElementId; tier: MasteryTier }>;
}

export interface ClassChangedMessage {
  classId: ClassId;
  progress: ProgressDoc;
  /** What changed, in plain words. */
  note: string;
}

/* ---------- How gear shows on the avatar ---------- */

/** What the room state carries about a Legend's gear look: the weapon model and its rarity, headgear, armour outfit. */
export interface GearLookRecipe {
  /** Weapon model (gear.ts weaponModel), absent: the class's starter weapon. */
  w?: string;
  /** Weapon rarity (Rare and up glow). */
  r?: Rarity;
  /** Headgear style. */
  h?: "hood" | "hat" | "helm";
  /** Outfit index (appearance.ts OUTFITS) worn instead of the Legend's own. */
  b?: number;
  /** The Legend's subclass and branch (paths.ts): an off-hand item, a hood, an aura. */
  s?: string;
  br?: string;
}

export function gearLookOf(p: { gear: GearInstance[]; equipped: Partial<Record<GearSlot, string>>; subclass?: string; branch?: string; focusForm?: "wand" }): GearLookRecipe {
  const eq = equippedGear(p);
  const out: GearLookRecipe = {};
  if (p.subclass) out.s = p.subclass;
  if (p.branch) out.br = p.branch;
  const look = (slot: GearSlot): GearLook | undefined => {
    const inst = eq[slot];
    return inst ? GEAR[inst.base]?.look : undefined;
  };
  const w = look("weapon");
  if (w?.kind === "weapon") {
    out.w = p.focusForm === "wand" && w.model.startsWith("staff") ? "wand" : w.model;
    out.r = eq.weapon!.rarity;
  } else if (p.focusForm === "wand") {
    // The beginner Mage's implicit starter staff has no gear instance.
    out.w = "wand";
  }
  const h = look("head");
  if (h?.kind === "head") out.h = h.style;
  const b = look("body");
  if (b?.kind === "body") out.b = b.outfit;
  return out;
}

export function parseGearLook(json: string | undefined | null): GearLookRecipe {
  if (!json) return {};
  try {
    const v = JSON.parse(json) as Record<string, unknown>;
    const out: GearLookRecipe = {};
    if (typeof v.w === "string" && v.w.length < 40) out.w = v.w;
    if (v.r === "common" || v.r === "rare" || v.r === "elite" || v.r === "legendary") out.r = v.r;
    if (v.h === "hood" || v.h === "hat" || v.h === "helm") out.h = v.h;
    if (typeof v.b === "number" && Number.isInteger(v.b) && v.b >= 0 && v.b < 5) out.b = v.b;
    if (typeof v.s === "string" && v.s in SUBCLASS_PERKS) out.s = v.s;
    if (out.s && typeof v.br === "string" && v.br in BRANCH_PERKS) out.br = v.br;
    return out;
  } catch {
    return {};
  }
}
