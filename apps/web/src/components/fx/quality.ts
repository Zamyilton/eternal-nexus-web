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
  /** Sun and moon shadow map size (0: no real shadows, soft blobs only). */
  shadowMap: number;
  /** Raindrops falling at once in a downpour. */
  rain: number;
  /** Dust motes drifting in the light. */
  motes: number;
  /** Grass tufts swaying in the wind (capital). */
  grass: number;
  /**
   * Glow (bloom) around bright light: spells, auras, embers. 0 off; otherwise
   * the glow's resolution as a share of the screen's (lower is cheaper).
   */
  glow: number;
  /** Dust kicked up by running and landing Legends. */
  dust: boolean;
}

export const QUALITY: Record<GraphicsQuality, QualityParams> = {
  low: {
    maxDpr: 1,
    particles: 160,
    burst: 0.35,
    trailRate: 12,
    circleDetail: 0,
    screen: 0.5,
    shockwaves: false,
    shadowMap: 0,
    rain: 350,
    motes: 0,
    grass: 0,
    glow: 0,
    dust: false,
  },
  medium: {
    maxDpr: 1.5,
    particles: 480,
    burst: 0.7,
    trailRate: 30,
    circleDetail: 1,
    screen: 0.85,
    shockwaves: true,
    shadowMap: 1024,
    rain: 1400,
    motes: 140,
    grass: 900,
    glow: 0.5,
    dust: true,
  },
  high: {
    maxDpr: 1.75,
    particles: 1200,
    burst: 1,
    trailRate: 60,
    circleDetail: 2,
    screen: 1,
    shockwaves: true,
    shadowMap: 2048,
    rain: 4000,
    motes: 360,
    grass: 2200,
    glow: 1,
    dust: true,
  },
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
