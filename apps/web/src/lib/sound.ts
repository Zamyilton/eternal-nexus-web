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

/* ---------- Weather: thunder and rain (synthesised noise) ---------- */

let noiseBuf: AudioBuffer | null = null;
/** Two seconds of brown-ish noise, made once. */
function noise(a: AudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === a.sampleRate) return noiseBuf;
  const len = a.sampleRate * 2;
  noiseBuf = a.createBuffer(1, len, a.sampleRate);
  const d = noiseBuf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    last = (last + 0.02 * w) / 1.02;
    d[i] = last * 3.5 + w * 0.08;
  }
  return noiseBuf;
}

/**
 * Thunder after a lightning flash: `delay` seconds later (the further the
 * bolt, the longer the wait and the softer the roll), a crack then a long rumble.
 */
export function playThunder(delay: number, loudness: number) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + delay;
  const src = a.createBufferSource();
  src.buffer = noise(a);
  src.loop = true;
  src.playbackRate.value = 0.6 + Math.random() * 0.2;
  const low = a.createBiquadFilter();
  low.type = "lowpass";
  low.frequency.setValueAtTime(900 * loudness + 200, t);
  low.frequency.exponentialRampToValueAtTime(140, t + 2.5);
  const gain = a.createGain();
  const peak = 0.55 * loudness;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(peak, t + 0.04 + (1 - loudness) * 0.3);
  // The roll: a few swells as it echoes off the hills.
  gain.gain.linearRampToValueAtTime(peak * 0.45, t + 0.6);
  gain.gain.linearRampToValueAtTime(peak * 0.7, t + 1.1);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 3.6);
  src.connect(low).connect(gain).connect(a.destination);
  src.start(t);
  src.stop(t + 3.8);
}

let rain: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

/** The hiss of rain, 0 (silent) to 1 (a downpour). Called every second or so; fades smoothly. */
export function setRainSound(level: number) {
  if (level <= 0.01 && !rain) return;
  const a = audio();
  if (!a) {
    if (rain) {
      rain.src.stop();
      rain = null;
    }
    return;
  }
  if (!rain) {
    const src = a.createBufferSource();
    src.buffer = noise(a);
    src.loop = true;
    src.playbackRate.value = 2.4;
    const band = a.createBiquadFilter();
    band.type = "highpass";
    band.frequency.value = 900;
    const gain = a.createGain();
    gain.gain.value = 0;
    src.connect(band).connect(gain).connect(a.destination);
    src.start();
    rain = { src, gain };
  }
  rain.gain.gain.setTargetAtTime(0.12 * level, a.currentTime, 1.2);
  if (level <= 0.01) {
    const r = rain;
    rain = null;
    setTimeout(() => r.src.stop(), 4000);
  }
}
