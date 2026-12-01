// Skill levelling (canon "Skills & Abilities → Skill Leveling"): "Every skill
// in the Nexus has its own internal level that grows through use… Skill
// leveling is not instant and cannot be shortcut through Nexium or books. It
// is purely a product of use and repetition." A level brings more potency, a
// lower mana cost and a quicker recovery; use in high-pressure combat (bosses,
// deeper tiers) counts for more ("The Nexus rewards risk").
// Thresholds and bonuses are placeholders (docs/decisions.md, "Skill levels").

/** Uses needed for each level (index 0 = level 1). */
export const SKILL_LEVEL_USES = [0, 15, 40, 80, 140, 220, 320, 450, 600, 800] as const;
export const MAX_SKILL_LEVEL = SKILL_LEVEL_USES.length;

export function skillLevel(uses: number): number {
  let l = 1;
  while (l < MAX_SKILL_LEVEL && uses >= SKILL_LEVEL_USES[l]!) l++;
  return l;
}

/** What a level does: damage and effect potency up, mana cost and cooldown down. */
export function skillLevelBonus(level: number): { potency: number; mana: number; cooldown: number } {
  const n = Math.max(0, Math.min(MAX_SKILL_LEVEL, level) - 1);
  return { potency: 1 + 0.04 * n, mana: 1 - 0.02 * n, cooldown: 1 - 0.015 * n };
}

/** How much one use counts: against a boss, deeper tiers, or other Legends it counts for more. */
export function skillUseWeight(o: { boss?: boolean; tier?: number; pvp?: boolean }): number {
  const tier = o.tier ?? 0;
  return (o.boss || o.pvp ? 2 : 1) * (tier >= 2 ? 1.5 : 1);
}

/** Uses to the next level, for the HUD (null at the top). */
export function usesToNext(uses: number): number | null {
  const l = skillLevel(uses);
  return l >= MAX_SKILL_LEVEL ? null : SKILL_LEVEL_USES[l]! - uses;
}

export function normalizeSkillUses(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (k.length <= 40 && typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = Math.min(100_000, Math.round(v * 10) / 10);
  }
  return Object.keys(out).length ? out : undefined;
}
