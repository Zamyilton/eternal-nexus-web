// Monsters of the Terra dungeon, floors 1–10 (Common tier).
//
// Canon (docs/canon.md → Types of Monsters, Dungeon System) gives the monster
// *types*: the Architect's dungeons on Terra are ruins of a previous era, so
// the first floors hold Spirits (haunting forgotten places) and Constructs
// (artificial beings from ancient workshops). Canon names no individual
// monsters or numbers: the names, roles and stats below are placeholders
// (docs/decisions.md). The floor 10 guardian is canon (CLAUDE.md).
//
// Looks: until the KayKit Skeletons pack is added, monsters reuse the
// Adventurers character parts with a tint (spectral for Spirits, stone for
// Constructs). `look` is the only thing to change when real models arrive.

import type { AppearanceRecipe } from "../appearance";
import type { ClassId } from "../classes";

export type MonsterKind = "shade" | "sentinel" | "brute" | "warden";
export type CanonMonsterType = "Spirits" | "Constructs" | "Undead";
export type MonsterRole = "chaser" | "ranged" | "heavy" | "boss";

export interface MonsterLook {
  appearance: AppearanceRecipe;
  /** Picks the weapon it holds. */
  weaponClass: ClassId;
  /** Size relative to a Legend. */
  scale: number;
  /** Body tint and glow (hex), and opacity for ghostly monsters. */
  tint: string;
  glow: string;
  opacity: number;
}

export interface MonsterDef {
  kind: MonsterKind;
  name: string;
  canonType: CanonMonsterType;
  role: MonsterRole;
  /** Base HP on floor 1; deeper floors scale it (floors.ts). */
  hp: number;
  /** Metres per second. */
  speed: number;
  /** Body radius, metres. */
  radius: number;
  /** Damage dealt by touching a Legend (chasers) or by its attack. */
  damage: number;
  /** Nexium it drops on death (added to the run's uncollected rewards). */
  nexium: number;
  look: MonsterLook;
  placeholder: true;
}

export const MONSTERS: Record<MonsterKind, MonsterDef> = {
  shade: {
    kind: "shade",
    name: "Gate Shade",
    canonType: "Spirits",
    role: "chaser",
    hp: 30,
    speed: 3.1,
    radius: 0.45,
    damage: 7,
    nexium: 2,
    look: {
      appearance: { v: 2, hd: 0, fc: 0, hs: 5, hc: 0, sk: 7, bd: 0, of: 2, oc: 6 },
      weaponClass: "merchant",
      scale: 0.95,
      tint: "#C9B8FF",
      glow: "#6A45FF",
      opacity: 0.78,
    },
    placeholder: true,
  },
  sentinel: {
    kind: "sentinel",
    name: "Rune Sentinel",
    canonType: "Constructs",
    role: "ranged",
    hp: 44,
    speed: 2.0,
    radius: 0.5,
    damage: 9,
    nexium: 3,
    look: {
      appearance: { v: 2, hd: 1, fc: 0, hs: 6, hc: 4, sk: 4, bd: 0, of: 1, oc: 0 },
      weaponClass: "mage",
      scale: 1.05,
      tint: "#B9AE9A",
      glow: "#5A4210",
      opacity: 1,
    },
    placeholder: true,
  },
  brute: {
    kind: "brute",
    name: "Rubble Brute",
    canonType: "Constructs",
    role: "heavy",
    hp: 130,
    speed: 1.8,
    radius: 0.8,
    damage: 20,
    nexium: 8,
    look: {
      appearance: { v: 2, hd: 2, fc: 0, hs: 4, hc: 0, sk: 5, bd: 2, of: 3, oc: 6 },
      weaponClass: "swordsman",
      scale: 1.45,
      tint: "#8F8475",
      glow: "#4A1C0E",
      opacity: 1,
    },
    placeholder: true,
  },
  warden: {
    kind: "warden",
    name: "Warden of the First Gate",
    canonType: "Constructs",
    role: "boss",
    hp: 900,
    speed: 1.6,
    radius: 1.3,
    damage: 18,
    nexium: 100,
    look: {
      appearance: { v: 2, hd: 0, fc: 0, hs: 7, hc: 0, sk: 4, bd: 2, of: 4, oc: 0 },
      weaponClass: "swordsman",
      scale: 2.5,
      tint: "#C9B48A",
      glow: "#6B4A0E",
      opacity: 1,
    },
    placeholder: true,
  },
};
