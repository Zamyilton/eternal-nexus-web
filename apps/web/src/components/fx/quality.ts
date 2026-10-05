"use client";

// What each graphics quality setting (Settings → Graphics) allows. Read every
// frame from the live settings, so changing it takes effect at once.

import { getSettings, useSettings, type GraphicsQuality } from "@/lib/settings";

export interface QualityParams {
  /** Highest device pixel ratio the canvas renders at. */
  maxDpr: number;
  /** Particles alive at once (sparks, embers, trails). */
  particles: number;
  /** Particles per burst are multiplied by this. */
  burst: number;
  /** Trail particles per projectile per second. */
  trailRate: number;
  /** Magic circles: 0 rings and runes only, 1 + star and ticks, 2 + inner rune band and glow. */
  circleDetail: 0 | 1 | 2;
  /** Screen effects (flashes, tints) strength. */
  screen: number;
  /** Expanding shockwave rings on impacts. */
  shockwaves: boolean;
}

export const QUALITY: Record<GraphicsQuality, QualityParams> = {
  low: { maxDpr: 1, particles: 160, burst: 0.35, trailRate: 12, circleDetail: 0, screen: 0.5, shockwaves: false },
  medium: { maxDpr: 1.5, particles: 480, burst: 0.7, trailRate: 30, circleDetail: 1, screen: 0.85, shockwaves: true },
  high: { maxDpr: 1.75, particles: 1200, burst: 1, trailRate: 60, circleDetail: 2, screen: 1, shockwaves: true },
};

/** The current quality's numbers (for per-frame code). */
export function quality(): QualityParams {
  return QUALITY[getSettings().quality];
}

/** The current quality's numbers, re-rendering when the setting changes. */
export function useQuality(): QualityParams & { level: GraphicsQuality } {
  const s = useSettings();
  return { ...QUALITY[s.quality], level: s.quality };
}
