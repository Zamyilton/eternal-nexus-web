"use client";

// Small synthesised sounds (no audio files to download): the level-up chime
// and a sparkle for rare finds. Silent when the player turns sounds off in
// Settings, and until the browser allows audio (after the first tap or key).

import { settings } from "./settings";
import { getControlPrefs } from "./controlPrefs";
import { playSample, setAudioScene } from "./audio";

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!settings.sound || getControlPrefs().audio?.muted || typeof window === "undefined") return null;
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
  if (playSample("levelUp", { volume: 0.8 })) return;
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.02;
  // C5 E5 G5 C6, then a held chord.
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(a, f, t + i * 0.09, 1.1, 0.16));
  for (const f of [523.25, 783.99, 1046.5]) bell(a, f, t + 0.42, 1.8, 0.08);
}

/** A short sparkle when a Rare or better piece drops (higher for rarer). */
export function playRareFind(tier: 1 | 2 | 3) {
  if (playSample("sparkle", { volume: 0.5 + tier * 0.1 })) return;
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
  if (typeof window !== "undefined") { window.setTimeout(() => playSample(loudness > 0.65 ? "thunder" : "thunderLong", { volume: loudness }), Math.max(0, delay) * 1000); return; }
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
  setAudioScene({ rain: Math.max(0, Math.min(1, level)) });
  return;
  // Legacy synthesized fallback replaced by an on-demand streaming rain recording.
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

/* ---------- Spells: a short sound for each element, the Church and the Legend's tricks ---------- */

export type SpellSound = "fire" | "ice" | "lightning" | "earth" | "water" | "wind" | "dark" | "holy" | "light" | "steel" | "gadget";

const lastSpell = new Map<SpellSound, number>();

/** A burst of filtered noise: fire's whoosh, lightning's crack, earth's thud, a gadget's click. */
function noiseHit(a: AudioContext, at: number, type: BiquadFilterType, from: number, to: number, length: number, volume: number) {
  const src = a.createBufferSource();
  src.buffer = noise(a);
  const filter = a.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + length);
  const gain = a.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  src.connect(filter).connect(gain).connect(a.destination);
  src.start(at, Math.random());
  src.stop(at + length + 0.05);
}

/** A spell or skill going off (rate-limited per kind, so a busy fight doesn't roar). */
export function playSpell(kind: SpellSound, volume = 1) {
  const a = audio();
  if (!a) return;
  const now = performance.now();
  if (now - (lastSpell.get(kind) ?? 0) < 90) return;
  lastSpell.set(kind, now);
  const t = a.currentTime + 0.01;
  const v = Math.max(0, Math.min(1, volume));
  const file = {
    fire: "fireSpell", ice: "iceSpell", lightning: "lightningSpell",
    earth: "earthSpell", water: "magic", wind: "magic",
    dark: "magic", holy: "holySpell", light: "sparkle",
    steel: "impact", gadget: "magic",
  } as const;
  if (playSample(file[kind], { volume: v })) return;
  switch (kind) {
    case "fire":
      noiseHit(a, t, "lowpass", 2400, 300, 0.45, 0.35 * v);
      break;
    case "ice":
      bell(a, 1567.98, t, 0.35, 0.07 * v);
      bell(a, 2093, t + 0.04, 0.3, 0.05 * v);
      noiseHit(a, t, "highpass", 5000, 3000, 0.18, 0.1 * v);
      break;
    case "lightning":
      noiseHit(a, t, "highpass", 3000, 900, 0.22, 0.4 * v);
      break;
    case "earth":
      noiseHit(a, t, "lowpass", 380, 60, 0.6, 0.55 * v);
      break;
    case "water":
      noiseHit(a, t, "bandpass", 900, 500, 0.4, 0.3 * v);
      bell(a, 523.25, t + 0.05, 0.3, 0.04 * v);
      break;
    case "wind":
      noiseHit(a, t, "bandpass", 1400, 2600, 0.5, 0.25 * v);
      break;
    case "dark":
      noiseHit(a, t, "lowpass", 600, 120, 0.7, 0.35 * v);
      bell(a, 155.56, t, 0.6, 0.05 * v);
      break;
    case "holy":
      for (const f of [659.25, 830.61, 987.77]) bell(a, f, t, 1.1, 0.06 * v);
      break;
    case "light":
      bell(a, 1318.51, t, 0.8, 0.06 * v);
      break;
    case "steel":
      bell(a, 1975.53, t, 0.25, 0.05 * v);
      noiseHit(a, t, "bandpass", 3500, 2500, 0.12, 0.15 * v);
      break;
    case "gadget":
      noiseHit(a, t, "bandpass", 1800, 1200, 0.07, 0.25 * v);
      noiseHit(a, t + 0.08, "bandpass", 2400, 1600, 0.06, 0.18 * v);
      break;
  }
}

/** A blow landing: a short thud, heavier for bigger blows (hit-stop's sound). */
export function playImpact(heavy: boolean) {
  if (heavy && playSample("impact", { volume: 0.55 })) return;
  const a = audio();
  if (!a) return;
  const now = performance.now();
  if (now - lastImpact < 60) return;
  lastImpact = now;
  const t = a.currentTime + 0.005;
  noiseHit(a, t, "lowpass", heavy ? 700 : 1400, heavy ? 120 : 400, heavy ? 0.22 : 0.12, heavy ? 0.4 : 0.22);
}
let lastImpact = 0;

/* ---------- The dragon: a roar, wingbeats and its fire; the crackle of burning ground ---------- */

/** The dragon's roar as it passes (`loudness` 0–1: further off, softer and duller). */
export function playDragonRoar(loudness = 1) {
  if (playSample("dragonRoarLong", { volume: loudness })) return;
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.02;
  const v = Math.max(0, Math.min(1, loudness));
  // A growl: two detuned saws through a falling lowpass, under a breath of noise.
  for (const [f, d] of [
    [92, 0],
    [97, 0.03],
    [61, 0.05],
  ] as const) {
    const osc = a.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(f * 1.3, t + d);
    osc.frequency.exponentialRampToValueAtTime(f * 0.7, t + 1.9);
    const low = a.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.setValueAtTime(260 + 900 * v, t);
    low.frequency.exponentialRampToValueAtTime(140, t + 2);
    const gain = a.createGain();
    gain.gain.setValueAtTime(0, t + d);
    gain.gain.linearRampToValueAtTime(0.16 * v, t + d + 0.25);
    gain.gain.linearRampToValueAtTime(0.12 * v, t + 1.1);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    osc.connect(low).connect(gain).connect(a.destination);
    osc.start(t + d);
    osc.stop(t + 2.3);
  }
  noiseHit(a, t, "bandpass", 700, 220, 1.8, 0.22 * v);
}

/** One beat of its wings (a heavy whump). */
export function playWingbeat(loudness = 1) {
  if (playSample("dragonWing", { volume: loudness })) return;
  const a = audio();
  if (!a) return;
  noiseHit(a, a.currentTime + 0.01, "lowpass", 420, 70, 0.5, 0.4 * Math.max(0, Math.min(1, loudness)));
}

/** Its fire: a long roaring whoosh. */
export function playDragonFire(loudness = 1) {
  if (playSample("dragonFire", { volume: loudness })) return;
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  const v = Math.max(0, Math.min(1, loudness));
  noiseHit(a, t, "lowpass", 3200, 380, 1.6, 0.4 * v);
  noiseHit(a, t + 0.15, "bandpass", 900, 300, 1.4, 0.2 * v);
}

let crackle: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

/** Burning ground nearby: a crackling hiss, 0 (none) to 1 (standing in it). Called every second or so. */
export function setFireSound(level: number) {
  setAudioScene({ fire: Math.max(0, Math.min(1, level)) });
  return;
  // Legacy synthetic hiss replaced by streamed fire recording.
  if (level <= 0.01 && !crackle) return;
  const a = audio();
  if (!a) {
    if (crackle) {
      crackle.src.stop();
      crackle = null;
    }
    return;
  }
  if (!crackle) {
    const src = a.createBufferSource();
    src.buffer = noise(a);
    src.loop = true;
    src.playbackRate.value = 1.3;
    const band = a.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 1400;
    band.Q.value = 0.7;
    const gain = a.createGain();
    gain.gain.value = 0;
    src.connect(band).connect(gain).connect(a.destination);
    src.start();
    crackle = { src, gain };
  }
  // Crackle: the level wobbles a little each call.
  crackle.gain.gain.setTargetAtTime(0.16 * level * (0.8 + Math.random() * 0.4), a.currentTime, 0.4);
  if (level <= 0.01) {
    const c = crackle;
    crackle = null;
    setTimeout(() => c.src.stop(), 3000);
  }
}
