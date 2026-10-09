// How a blow feels (decisions.md "Combat feel"): every number here is the
// server's (the simulation decides knockback and staggers; the client only
// shows them) except hit-stop, a brief freeze of the two fighters' animation
// on impact that the client plays from what the server sent.
//
//  weight     heavier monsters fly less far: knockback is divided by it
//  knockback  scales with how much of the foe's health the blow took
//  stagger    a blow that takes a big enough bite (or a heavy move's poise)
//             breaks what the foe was doing and holds it for a moment;
//             bosses only stagger when enough damage lands quickly, then
//             shrug staggers off for a while
//  hit-stop   bigger, critical and staggering blows freeze a little longer
//  dodge      a short grace after a roll's untouchable moment
// All numbers are placeholders to tune.

import type { MonsterAi } from "./monsters";

export const HIT_FEEL = {
  /** Weight by kind of monster (1 = a person-sized foe); bosses and anchors don't move. */
  weight: { chaser: 1, ranged: 1, archer: 1, caster: 0.9, exploder: 0.8, summoner: 1.3, heavy: 3, boss: Infinity, anchor: Infinity } as Record<string, number>,
  knockback: {
    /** Multiplier = clamp(min + perShare × share of max HP taken, min, max). */
    min: 0.6,
    perShare: 3,
    max: 2.4,
    /** Metres per second of slide per metre of knockback. */
    speed: 9,
  },
  stagger: {
    /** A blow taking this share of a monster's max HP (× the move's poise) staggers it. */
    share: 0.14,
    /** Heavy monsters need this share instead. */
    heavyShare: 0.28,
    seconds: 0.45,
    /** Bosses: this share of max HP within `bossWindow` seconds staggers them… */
    bossShare: 0.12,
    bossWindow: 4,
    bossSeconds: 0.7,
    /** …and then they can't be staggered again for this long. */
    bossImmune: 9,
  },
  /** Hit-stop, ms: min + range × min(1, share × 4); crits and staggers add more; capped. */
  hitStop: { min: 35, range: 55, crit: 25, stagger: 35, max: 120 },
  /** Extra untouchable seconds after a dodge roll's own (emotes.ts DODGE.invulnerable). */
  dodgeGrace: 0.15,
  /** Legends pushed by other Legends' blows (duels, sparring, PvP): metres per metre of knockback, at most this far. */
  legendPush: { share: 0.5, max: 2 },
} as const;

export function weightOf(ai: MonsterAi | string, radius: number): number {
  const base = HIT_FEEL.weight[ai] ?? 1;
  return Number.isFinite(base) ? base * Math.max(0.7, radius / 0.5) : Infinity;
}

/** Knockback distance (metres) for a blow with `knockback` that took `share` (0..1) of the foe's max HP, on a foe of `weight`. */
export function knockbackOf(knockback: number, share: number, weight: number): number {
  if (knockback <= 0 || !Number.isFinite(weight)) return 0;
  const k = HIT_FEEL.knockback;
  const scale = Math.min(k.max, Math.max(k.min, k.min + k.perShare * share));
  return (knockback * scale) / weight;
}

/** Does a blow that took `share` of max HP, from a move with `poise`, stagger an ordinary monster? */
export function staggers(share: number, poise: number, heavy: boolean): boolean {
  return share * poise >= (heavy ? HIT_FEEL.stagger.heavyShare : HIT_FEEL.stagger.share);
}

/** Hit-stop in ms for a blow taking `share` of max HP. */
export function hitStopMs(share: number, crit: boolean, stagger: boolean): number {
  const h = HIT_FEEL.hitStop;
  return Math.round(Math.min(h.max, h.min + h.range * Math.min(1, share * 4) + (crit ? h.crit : 0) + (stagger ? h.stagger : 0)));
}
