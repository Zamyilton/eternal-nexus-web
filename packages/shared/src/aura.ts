// Eternal Nexus aura pressure. Server decides paid suppression and proximity sensing.
// Auras are impressions, not public stat sheets or exact tracking coordinates.
import type { ProgressDoc } from "./legend";
import type { ClassId } from "./classes";

export type AuraMode = "full" | "dampen" | "conceal";
export interface AuraVeil { mode: Exclude<AuraMode, "full">; until: number }
export const AURA_DURATION_MS = 30 * 60 * 1000;
export const AURA_PRICES = { full: 0, dampen: 250, conceal: 900 } as const;
export const AURA_SENSE_COOLDOWN_MS = 3000;

export function normalizeAura(raw: unknown): AuraVeil | undefined {
  const a = raw && typeof raw === "object" ? raw as Record<string, unknown> : null;
  if (!a || (a.mode !== "dampen" && a.mode !== "conceal")) return undefined;
  if (typeof a.until !== "number" || !Number.isSafeInteger(a.until) || a.until <= 0) return undefined;
  return { mode: a.mode, until: a.until };
}

export function auraModeOf(p: ProgressDoc, now = Date.now()): AuraMode {
  return p.aura && p.aura.until > now ? p.aura.mode : "full";
}

// Public quantized strength, including output control. No raw gear or stat
// values are exposed by this calculation. At full output the signal increases
// slowly with level and investment so low-level Legends remain visible.
export function auraSignal(p: ProgressDoc, now = Date.now()): number {
  const mode = auraModeOf(p, now);
  if (mode === "conceal") return 0;
  const stats = p.stats;
  const force = Math.max(1, stats.strength + stats.mana + stats.intelligence + stats.defense);
  const natural = Math.min(100, Math.round(12 + Math.log2(force + 1) * 7 + p.level * 0.27));
  return mode === "dampen" ? Math.max(1, Math.round(natural * 0.22)) : natural;
}

export function auraElement(p: ProgressDoc, cls: ClassId): string {
  if (cls === "swordsman") return "white";
  if (cls === "merchant") return "gold";
  const element = p.magic?.affinities[0];
  if (element) return element;
  const byBranch: Record<string,string> = {
    pyromancer: "fire", cryomancer: "ice", electromancer: "lightning", geomancer: "earth",
  };
  return byBranch[p.branch ?? ""] ?? "arcane";
}

export function setAuraRule(p: ProgressDoc, mode: unknown, now = Date.now()):
  | { ok: true; progress: ProgressDoc; changed: boolean }
  | { ok: false; error: string } {
  if (mode !== "full" && mode !== "dampen" && mode !== "conceal")
    return { ok: false, error: "Choose full, dampen or conceal." };
  if (mode === "full") {
    const { aura: _aura, ...withoutVeil } = p;
    return { ok: true, progress: withoutVeil, changed: Boolean(p.aura) };
  }
  // Buying a mode starts a fresh thirty-minute window. No free extension.
  const cost = AURA_PRICES[mode];
  if (p.nexium < cost) return { ok: false, error: `Need ${cost.toLocaleString()} Nexium to veil your aura.` };
  return { ok: true, progress: { ...p, nexium: p.nexium - cost, aura: { mode, until: now + AURA_DURATION_MS } }, changed: true };
}

export type AuraPressure = "faint" | "steady" | "strong" | "overwhelming";
export function sensedPressure(signal: number, distance: number): AuraPressure {
  const perceived = signal * Math.max(0.2, 1 - distance / 42);
  return perceived >= 68 ? "overwhelming" : perceived >= 45 ? "strong" : perceived >= 20 ? "steady" : "faint";
}
export function sensedBearing(dx: number, dz: number): string {
  // Game world axes (N = -Z). No exact angle or position sent.
  const angle = (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360;
  return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.floor((angle + 22.5) / 45) % 8]!;
}
export type AuraSenseEntry = {
  name: string; pressure: AuraPressure; bearing: string; range: "close" | "near" | "distant"; element: string;
};
export type AuraSenseResponse = { ok: true; nearby: AuraSenseEntry[]; reach: number } | { ok: false; error: string };
export type AuraChangeResponse =
  | { ok: true; progress: ProgressDoc }
  | { ok: false; error: string };
export const AURA_MESSAGES = { change: "auraChange", sense: "auraSense" } as const;
