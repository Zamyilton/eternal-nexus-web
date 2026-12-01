// Skills no trainer teaches (canon "Skills & Abilities Acquisition"):
//  - Skill cores (canon "Monster Skill Drops"): "Certain monsters across the
//    galaxy carry skill fragments, skill crystals, or ability cores within
//    them… Elite and boss-tier monsters have a significantly higher chance of
//    dropping skills, including abilities that cannot be learned anywhere else."
//  - Legendary Skills (canon "Rare & Legendary Skills"): "Defeating a
//    legendary-tier boss for the first time on the server — the skill drops
//    only for the Legend who lands the killing blow." The Nexus "limits how
//    many Legends can hold them": here, one Legend each. Bound for good: never
//    bought, traded, transferred, stolen or lost, not even on death.
//
// Both stay class-locked (canon). Canon names neither these skills nor their
// numbers: names, effects and floors are placeholders the owner can rename
// (docs/decisions.md, "Skill books, cores and Legendary Skills").

import type { ClassId } from "./classes";
import type { SkillCombat } from "./dungeon/combat";

export interface RareSkillDef {
  id: string;
  name: string;
  classId: ClassId;
  /** core: drops from strong monsters; legendary: the first server-wide killing blow on `boss`. */
  kind: "core" | "legendary";
  /** Cores: the shallowest Terra floor (or wilds level band) they drop from. */
  fromFloor?: number;
  /** Legendary: the legendary-tier boss (a monster kind) whose first fall yields it. */
  boss?: string;
  manaCost: number;
  description: string;
  combat: SkillCombat;
}

const shot = (speed: number, range: number, radius: number, pierce = false) => ({ kind: "shot" as const, speed, range, radius, pierce });
const melee = (range: number, arcDegrees: number) => ({ kind: "melee" as const, range, arc: (arcDegrees * Math.PI) / 180 });
const def = (d: Omit<RareSkillDef, "combat"> & { cooldown: number; effect: SkillCombat["effect"] }): RareSkillDef => {
  const { cooldown, effect, ...rest } = d;
  return { ...rest, combat: { skillId: d.id, cooldown, effect } };
};
const strike = (id: string, name: string, damage: number, shape: ReturnType<typeof shot> | ReturnType<typeof melee>, extra: Record<string, unknown> = {}) => ({
  kind: "attack" as const,
  attack: { id, name, damage, cooldown: 0, manaCost: 0, shape, critBonus: 0.05, knockback: 0.8, ...extra },
});

export const RARE_SKILL_LIST: readonly RareSkillDef[] = [
  /* ---------- Skill cores (monster drops) ---------- */
  def({
    id: "gravebreaker",
    name: "Gravebreaker",
    classId: "swordsman",
    kind: "core",
    fromFloor: 15,
    manaCost: 20,
    description: "A core torn from a Construct's chest: one wide, crushing cleave that staggers everything in front of you.",
    cooldown: 9,
    effect: strike("gravebreaker", "Gravebreaker", 64, melee(3.2, 170), { knockback: 2, poise: 3, onHit: { stun: 0.8 } }),
  }),
  def({
    id: "phantom-step",
    name: "Phantom Step",
    classId: "swordsman",
    kind: "core",
    fromFloor: 45,
    manaCost: 24,
    description: "A wraith's core: pass through the enemy line like a ghost, cutting all you cross, and stay unseen a moment.",
    cooldown: 12,
    effect: { kind: "dash", distance: 7.5, width: 1.6, damage: 46, critBonus: 0.15, cloak: 1.5, look: "shadow" },
  }),
  def({
    id: "starfall-shard",
    name: "Starfall Shard",
    classId: "mage",
    kind: "core",
    fromFloor: 25,
    manaCost: 28,
    description: "A spirit's crystal: call a shard of falling star down where you aim. It strikes, then burns the ground.",
    cooldown: 11,
    effect: { kind: "zone", radius: 3, seconds: 2.5, tick: 0.5, damage: 26, mode: "all", castRange: 10, onHit: { burn: { dps: 6, seconds: 2 } }, look: "meteor-bloom" },
  }),
  def({
    id: "mirror-ward",
    name: "Mirror Ward",
    classId: "mage",
    kind: "core",
    fromFloor: 50,
    manaCost: 30,
    description: "An Elemental's heart turned to glass: a shimmering ward on you and every ally close by.",
    cooldown: 24,
    effect: { kind: "ward", absorb: 120, duration: 8, radius: 6 },
  }),
  def({
    id: "gilded-snare",
    name: "Gilded Snare",
    classId: "merchant",
    kind: "core",
    fromFloor: 12,
    manaCost: 14,
    description: "A beast's core set in a gold-wire trap: whatever steps in is held fast and everything near it is hurt.",
    cooldown: 10,
    effect: { kind: "trap", damage: 48, rootSeconds: 2.5, radius: 1.6, lifetime: 25, blast: 2.6 },
  }),
  def({
    id: "jackpot-volley",
    name: "Jackpot Volley",
    classId: "merchant",
    kind: "core",
    fromFloor: 40,
    manaCost: 22,
    description: "Nine bolts loaded with a Construct's luck-charged core. Each one is far likelier to crit.",
    cooldown: 9,
    effect: strike("jackpot-volley", "Jackpot Volley", 18, shot(22, 12, 0.24), { spread: { count: 9, arc: 1.1 }, critBonus: 0.3 }),
  }),

  /* ---------- Legendary Skills (first server-wide killing blow) ---------- */
  def({
    id: "veilsunder",
    name: "Veilsunder",
    classId: "swordsman",
    kind: "legendary",
    boss: "veil-render",
    manaCost: 40,
    description: "The cut that ended the Veil Render. A single stroke that tears a line through the world itself.",
    cooldown: 16,
    effect: { kind: "line", len: 16, width: 2, delay: 0.3, damage: 170, onHit: { expose: { factor: 1.3, seconds: 5 } }, look: "beam" },
  }),
  def({
    id: "crown-of-ending",
    name: "Crown of Ending",
    classId: "swordsman",
    kind: "legendary",
    boss: "lich-sovereign",
    manaCost: 46,
    description: "Leap and bring your blade down like a falling crown. Everything nearby is struck down and stunned.",
    cooldown: 20,
    effect: { kind: "dash", distance: 7, width: 1.4, damage: 0, look: "leap", land: { radius: 4, damage: 190, knockback: 2.4, onHit: { stun: 1.6 }, poise: 4 } },
  }),
  def({
    id: "rift-psalm",
    name: "Rift Psalm",
    classId: "mage",
    kind: "legendary",
    boss: "veil-render",
    manaCost: 48,
    description: "Sing the Veil open. A wide rift grinds at every foe inside it and drags at their steps.",
    cooldown: 22,
    effect: { kind: "zone", radius: 4.5, seconds: 6, tick: 0.5, damage: 30, mode: "all", castRange: 11, onHit: { slow: { factor: 0.4, seconds: 1 } }, look: "maelstrom" },
  }),
  def({
    id: "sovereigns-requiem",
    name: "Sovereign's Requiem",
    classId: "mage",
    kind: "legendary",
    boss: "lich-sovereign",
    manaCost: 50,
    description: "The Lich Sovereign's own death-song turned back on the living: dark lightning leaps through six foes.",
    cooldown: 18,
    effect: { kind: "chain", element: "dark", range: 12, arc: (60 * Math.PI) / 180, jumps: 6, jumpRange: 5.5, damage: 110, falloff: 0.88, onHit: { weaken: { factor: 0.6, seconds: 5 } } },
  }),
  def({
    id: "fortunes-rend",
    name: "Fortune's Rend",
    classId: "merchant",
    kind: "legendary",
    boss: "veil-render",
    manaCost: 36,
    description: "One bolt, all your luck behind it. It bursts on impact and almost never fails to crit.",
    cooldown: 14,
    effect: strike("fortunes-rend", "Fortune's Rend", 130, shot(28, 16, 0.32, true), { critBonus: 0.6, burst: { radius: 2.6, share: 0.5 }, knockback: 1.6 }),
  }),
  def({
    id: "deathless-wager",
    name: "Deathless Wager",
    classId: "merchant",
    kind: "legendary",
    boss: "lich-sovereign",
    manaCost: 40,
    description: "Bet everything and win: for a while you take far less harm, strike harder and crit more often.",
    cooldown: 40,
    effect: { kind: "buff", target: "self", radius: 0, seconds: 9, damage: 0.4, taken: -0.6, crit: 0.3, look: "gold" },
  }),
];

export const RARE_SKILLS: Record<string, RareSkillDef> = Object.fromEntries(RARE_SKILL_LIST.map((s) => [s.id, s]));
export const RARE_SKILL_COMBAT: Record<string, SkillCombat> = Object.fromEntries(RARE_SKILL_LIST.map((s) => [s.id, s.combat]));

/** The Legendary Skill a boss yields to a Legend of `classId`, if any. */
export function legendaryFor(boss: string, classId: ClassId): RareSkillDef | null {
  return RARE_SKILL_LIST.find((s) => s.kind === "legendary" && s.boss === boss && s.classId === classId) ?? null;
}
export const LEGENDARY_BOSSES: ReadonlySet<string> = new Set(RARE_SKILL_LIST.flatMap((s) => (s.boss ? [s.boss] : [])));

/** Skill cores that can drop at `floor` for `classId`. */
export function coresAt(floor: number, classId: ClassId): RareSkillDef[] {
  return RARE_SKILL_LIST.filter((s) => s.kind === "core" && s.classId === classId && floor >= (s.fromFloor ?? 1));
}
