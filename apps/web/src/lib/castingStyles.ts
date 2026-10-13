"use client";

// Cosmetic casting styles are per-spell preferences in this browser. Combat
// math, ownership and animations seen by other clients stay server-owned.
export const CASTING_STYLES = [
  { id: "one-hand", label: "One-hand cast" },
  { id: "two-hands", label: "Two-hand cast" },
  { id: "hands-raised", label: "Hands raised" },
  { id: "stomp", label: "Stomp / ground seal" },
  { id: "grimoire-swipe", label: "Grimoire swipe" },
] as const;
export type CastingStyle = (typeof CASTING_STYLES)[number]["id"];
const STORAGE = "en.casting-styles.v1";
let ready = false;
let preferences: Record<string, CastingStyle> = {};
function load() {
  if (ready || typeof window === "undefined") return;
  ready = true;
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE) ?? "{}");
    if (raw && typeof raw === "object" && !Array.isArray(raw))
      for (const [spell, v] of Object.entries(raw))
        if (typeof spell === "string" && spell.length < 80 && CASTING_STYLES.some((s) => s.id === v))
          preferences[spell] = v as CastingStyle;
  } catch { /* local storage unavailable */ }
}
export function getCastingStyle(skill: string): CastingStyle {
  load();
  return preferences[skill] ?? "one-hand";
}
export function setCastingStyle(skill: string, style: CastingStyle) {
  load();
  preferences = { ...preferences, [skill]: style };
  try { localStorage.setItem(STORAGE, JSON.stringify(preferences)); } catch { /* ephemeral */ }
}
