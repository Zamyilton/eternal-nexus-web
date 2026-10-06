"use client";

// Small synthesised sounds (no audio files to download): the level-up chime
// and a sparkle for rare finds. Silent when the player turns sounds off in
// Settings, and until the browser allows audio (after the first tap or key).

import { settings } from "./settings";

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!settings.sound || typeof window === "undefined") return null;
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** One soft bell note: a sine with a quick attack and a long fade, plus a quiet octave shimmer. */
function bell(a: AudioContext, freq: number, at: number, length: number, volume: number) {
  for (const [mult, vol] of [
    [1, volume],
    [2, volume * 0.25],
    [3, volume * 0.08],
  ] as const) {
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = "sine";
    osc.frequency.value = freq * mult;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(vol, at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(a.destination);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }
}

/** The level-up moment: a rising major arpeggio that rings out. */
export function playLevelUp() {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.02;
  // C5 E5 G5 C6, then a held chord.
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(a, f, t + i * 0.09, 1.1, 0.16));
  for (const f of [523.25, 783.99, 1046.5]) bell(a, f, t + 0.42, 1.8, 0.08);
}

/** A short sparkle when a Rare or better piece drops (higher for rarer). */
export function playRareFind(tier: 1 | 2 | 3) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  const base = [0, 880, 987.77, 1174.66][tier]!;
  bell(a, base, t, 0.5, 0.09);
  bell(a, base * 1.5, t + 0.07, 0.6, 0.07);
  if (tier === 3) bell(a, base * 2, t + 0.14, 0.9, 0.06);
}
