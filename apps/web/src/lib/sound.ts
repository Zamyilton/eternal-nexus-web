"use client";

// Small synthesised sounds (no audio files to download): the level-up chime
// and a sparkle for rare finds. Silent when the player turns sounds off in
// Settings, and until the browser allows audio (after the first tap or key).

import { settings } from "./settings";
import { getControlPrefs } from "./controlPrefs";
import { activeAudioContext, effectsLevel, playSample, setAudioScene, type AudioPoint } from "./audio";

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!settings.sound || getControlPrefs().audio?.muted || typeof window === "undefined") return null;
  const shared = activeAudioContext();
  if (shared) return shared;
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

/** Low-end thunder body mixed with the licensed clap recording. Designed
 * to translate to laptop speakers (130 Hz) without clipping or bypassing
 * the player's master/effects sliders. */
function thunderQuake(strength: number) {
  const a = audio();
  if (!a) return;
  const p = getControlPrefs().audio;
  const loud = Math.min(1, Math.max(0, strength)) *
    (p?.master ?? 1) * (p?.effects ?? 1);
  if (loud <= 0) return;
  const now = a.currentTime + 0.005;
  const sub = a.createOscillator();
  sub.type = "sawtooth";
  sub.frequency.setValueAtTime(145, now);
  sub.frequency.exponentialRampToValueAtTime(68, now + 2.9);
  const filter = a.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 230;
  const gain = a.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(Math.max(.002, loud * .26), now + .11);
  gain.gain.exponentialRampToValueAtTime(.0001, now + 3.2);
  sub.connect(filter).connect(gain).connect(a.destination);
  sub.start(now); sub.stop(now + 3.3);
}

/** Standalone delayed thunder effect, called once per lightning event. */
/**
 * Thunder after a lightning flash: `delay` seconds later (the further the
 * bolt, the longer the wait and the softer the roll), a crack then a long rumble.
 */
export function playThunder(delay: number, loudness: number) {
  if (typeof window !== "undefined") {
    // Light travels first, thunder follows. Keep a strong body under the
    // recording so the rain bed doesn't bury it on small phone speakers.
    window.setTimeout(() => {
      const loud = Math.max(0.68, Math.min(1, loudness));
      // The shorter clap measures roughly 3x the RMS level of thunder2.mp3.
      // Let it lead the storm, followed by a quieter distant rolling tail.
      const near = delay < 1.4;
      const pick = <T,>(a: T, b: T) => (Math.random() < 0.6 ? a : b);
      if (near) {
        // Close: the strike's crack, then the clap right on top of it.
        playSample("lightningStrike", { volume: Math.max(0.75, loud) });
        const played = playSample(pick("thunderClose", "thunder"), { volume: Math.max(0.82, loud) });
        if (!played) playSample("lightning", { volume: loud * 0.8 });
      } else {
        // Further off: a rolling rumble, softer the further it is.
        playSample(pick("thunderFar", "thunderLong"), { volume: Math.max(0.45, Math.min(0.9, loud)) });
      }
      if (near && loudness > 0.55) window.setTimeout(() => {
        playSample(pick("thunderFar", "thunderLong"), { volume: Math.min(0.58, loud * 0.5) });
      }, 420);
      thunderQuake(loud);
    }, Math.max(0, delay) * 1000);
    return;
  }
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

/** Weather streaming bed replaces the old synthetic noise. */
export function setRainSound(level: number) {
  setAudioScene({ rain: Math.max(0, Math.min(1, level)) });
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
    // Played as a spell lands (its cast has its own sound: gameAudioEvents.ts).
    fire: "fireImpact", ice: "iceImpact", lightning: "lightningImpact",
    earth: "earthImpact", water: "waterImpact", wind: "windImpact",
    dark: "darkImpact", holy: "heal", light: "lightImpact",
    steel: "swordClash", gadget: "trapGadget",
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

/** Proximity to burning ground fades in the licensed fire recording. */
export function setFireSound(level: number) {
  setAudioScene({ fire: Math.max(0, Math.min(1, level)) });
}

/* ---------- Steel: sword swings, blade hits and parries (synthesised, positional) ---------- */

function placed(a: AudioContext, at?: AudioPoint, listener?: AudioPoint, reach = 12) {
  let loud = effectsLevel();
  let pan = 0;
  let distance = 0;
  if (at && listener) {
    const dx = at.x - listener.x;
    const dz = at.z - listener.z;
    distance = Math.hypot(dx, dz);
    loud *= 1 / (1 + (distance / reach) ** 2);
    pan = Math.max(-1, Math.min(1, dx / Math.max(5, distance)));
  }
  const out = a.createGain();
  out.gain.value = loud;
  // Distance dulls the top end, as air does.
  const air = a.createBiquadFilter();
  air.type = "lowpass";
  air.frequency.value = Math.max(1500, 18000 / (1 + distance / 6));
  out.connect(air);
  if (pan && typeof a.createStereoPanner === "function") {
    const p = a.createStereoPanner();
    p.pan.value = pan;
    air.connect(p).connect(a.destination);
  } else air.connect(a.destination);
  return { out, loud };
}

function noiseInto(a: AudioContext, dest: AudioNode, at: number, type: BiquadFilterType, from: number, to: number, attack: number, length: number, volume: number, q = 1) {
  const src = a.createBufferSource();
  src.buffer = noise(a);
  const f = a.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(from, at);
  f.frequency.exponentialRampToValueAtTime(to, at + length);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(volume, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + length);
  src.connect(f).connect(g).connect(dest);
  src.start(at, Math.random());
  src.stop(at + length + 0.05);
}

/** Inharmonic partials of a struck blade: a short metallic ring. */
function ring(a: AudioContext, dest: AudioNode, at: number, base: number, length: number, volume: number) {
  for (const [ratio, amp] of [[1, 1], [2.76, 0.55], [5.4, 0.32], [8.93, 0.18]] as const) {
    const o = a.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(base * ratio * (0.99 + Math.random() * 0.02), at);
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(volume * amp, at + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length / ratio ** 0.35);
    o.connect(g).connect(dest);
    o.start(at);
    o.stop(at + length + 0.05);
  }
}

const lastSteel = new Map<string, number>();
function steelReady(key: string, gap: number) {
  const now = performance.now();
  if (now - (lastSteel.get(key) ?? 0) < gap) return false;
  lastSteel.set(key, now);
  return true;
}

/** A blade cutting the air: a quick rising-then-falling whoosh. `heavy` for big swings. */
export function playSwordSwing(heavy = false, at?: AudioPoint, listener?: AudioPoint) {
  const a = audio();
  if (!a || !steelReady("swing", 70)) return;
  const { out, loud } = placed(a, at, listener, 10);
  if (loud < 0.003) return;
  const t = a.currentTime + 0.005;
  const len = heavy ? 0.32 : 0.22;
  noiseInto(a, out, t, "bandpass", heavy ? 500 : 900, heavy ? 2200 : 3400, len * 0.45, len, heavy ? 0.5 : 0.36, 1.6);
  noiseInto(a, out, t + len * 0.35, "bandpass", heavy ? 1800 : 2600, 700, 0.02, len * 0.7, 0.18, 1.2);
}

/** A blade biting into a foe: a thud with a short bright edge. */
export function playBladeHit(heavy = false, at?: AudioPoint, listener?: AudioPoint) {
  const a = audio();
  if (!a || !steelReady("hit", 55)) return;
  const { out, loud } = placed(a, at, listener, 12);
  if (loud < 0.003) return;
  const t = a.currentTime + 0.005;
  noiseInto(a, out, t, "lowpass", heavy ? 900 : 1600, heavy ? 90 : 220, 0.004, heavy ? 0.28 : 0.16, heavy ? 0.8 : 0.55);
  noiseInto(a, out, t, "highpass", 4200, 2600, 0.002, 0.06, heavy ? 0.28 : 0.2);
  if (heavy) ring(a, out, t, 640 + Math.random() * 80, 0.25, 0.05);
}

/** Steel on steel (a parry or a blocked blow): a bright clang that rings out. */
export function playSwordClash(at?: AudioPoint, listener?: AudioPoint) {
  const a = audio();
  if (!a || !steelReady("clash", 90)) return;
  const { out, loud } = placed(a, at, listener, 16);
  if (loud < 0.003) return;
  const t = a.currentTime + 0.005;
  noiseInto(a, out, t, "highpass", 6000, 3000, 0.001, 0.09, 0.45);
  noiseInto(a, out, t, "bandpass", 2400, 1500, 0.002, 0.18, 0.3, 3);
  ring(a, out, t, 880 + Math.random() * 160, 1.1, 0.12);
  ring(a, out, t + 0.004, 1250 + Math.random() * 200, 0.7, 0.06);
}

/* ---------- Houses: doors, furniture settling, a lamp's switch ---------- */

/** A wooden door: a short creak as it swings, a soft thud as it shuts. */
export function playDoor(open: boolean) {
  const a = audio();
  if (!a || !steelReady(open ? "door-open" : "door-shut", 150)) return;
  const { out, loud } = placed(a);
  if (loud < 0.003) return;
  const t = a.currentTime + 0.005;
  // The creak: a narrow band of noise sliding in pitch.
  noiseInto(a, out, t, "bandpass", open ? 520 : 760, open ? 860 : 480, 0.05, 0.42, 0.12, 14);
  if (!open) noiseInto(a, out, t + 0.32, "lowpass", 420, 90, 0.004, 0.2, 0.5);
}

/** A piece of furniture set down on planks. */
export function playFurnitureSettle(heavy = false) {
  const a = audio();
  if (!a || !steelReady("settle", 90)) return;
  const { out, loud } = placed(a);
  if (loud < 0.003) return;
  const t = a.currentTime + 0.005;
  noiseInto(a, out, t, "lowpass", heavy ? 380 : 620, 80, 0.003, heavy ? 0.26 : 0.16, heavy ? 0.6 : 0.4);
  noiseInto(a, out, t + 0.06, "bandpass", 1400, 900, 0.002, 0.05, 0.08, 3);
}

/** A lamp or candle turned on or off. */
export function playLampSwitch(on: boolean) {
  const a = audio();
  if (!a || !steelReady("lamp", 80)) return;
  const { out, loud } = placed(a);
  if (loud < 0.003) return;
  const t = a.currentTime + 0.005;
  noiseInto(a, out, t, "bandpass", on ? 2600 : 1900, on ? 3200 : 1500, 0.002, 0.05, 0.16, 4);
  if (on) noiseInto(a, out, t + 0.03, "highpass", 3000, 1200, 0.04, 0.35, 0.05);
}
