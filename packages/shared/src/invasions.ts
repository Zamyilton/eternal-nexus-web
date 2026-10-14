// Capital invasions (docs/canon.md: Invasion Events and Safe Zones).
// The capital remains a PvP-safe zone: only server-spawned invaders can be hit.
// Schedule, health, payouts and badges are web-edition placeholders.
export const CAPITAL_INVASION = {
  minMinutesBetween: 65,
  randomExtraMinutes: 35,
  durationSeconds: 240,
  invadersPerCopy: 12,
  strikeReach: 6.5,
  strikeCooldownMs: 850,
  supportCooldownMs: 6000,
  supportDamage: 22,
  invaderHp: 450,
  invaderDamage: 8,
  npcHitEverySeconds: 3.4,
  playerXpPerKill: 35,
  playerNexiumPerKill: 55,
  playerSealsPerKill: 1,
} as const;
export const INVASION_MESSAGES = {
  strike: "invasion:strike",
  /** Strategically assist defenders from the fallback/postcard capital. */
  support: "invasion:support",
  fx: "invasion:fx",
  alert: "invasion:alert",
} as const;
export interface InvasionStrikeRequest { id: string }
export type InvasionStrikeResponse = { ok: true; damage: number; hp: number } | { ok: false; error: string };
export type InvasionVisual =
  | { kind: "strike"; by: string; id: string; x: number; z: number; damage: number; denizen: boolean; /** Server-owned strike actor (hired Denizen). */ attackerId?: string }
  | { kind: "fall"; id: string; x: number; z: number }
  | { kind: "invaderHit"; id: string; x: number; z: number; damage: number };
export const INVASION_DEFENDERS = {
  kaelan: { rank: 7, damage: 175 },
  thalorin: { rank: 8, damage: 205 },
  rorik: { rank: 6, damage: 125 },
  lyanna: { rank: 7, damage: 145 },
  seraphina: { rank: 6, damage: 130 },
} as const;
