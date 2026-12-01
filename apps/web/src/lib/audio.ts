"use client";

// Lazy, streaming audio: music and ambiences are HTMLMediaElements, not large
// decoded buffers. Effects use short-lived media nodes and positional panning.
import { DEFAULT_AUDIO_PREFS, normalizeAudioPrefs, type AudioPrefs } from "@eternal-nexus/shared";
import { getControlPrefs, subscribeControlPrefs } from "./controlPrefs";
import { ambienceFor, audioAssets, scoreFor, scoreSilenceMs, type AudioZone, type SampleName } from "./audioCatalog";
import { getSettings } from "./settings";

export interface AudioPoint { x: number; z: number }
export interface SoundPosition { source?: AudioPoint; listener?: AudioPoint; volume?: number; /** Sound-specific audible range in metres (dragon is much larger than footsteps). */ reach?: number }

type MixChannel = "music" | "ambience" | "effects" | "ui";
type Bed = "music" | "ambience" | "rain" | "fire";
interface Scene { zone: AudioZone; night: boolean; tier: number; boss: boolean; combat: boolean; rain: number; fire: number }
interface Deck { el: HTMLAudioElement; kind: Bed; src: string; volume: number; goal: number }

const DEFAULT_SCENE: Scene = { zone: "menu", night: false, tier: 1, boss: false, combat: false, rain: 0, fire: 0 };
let scene: Scene = { ...DEFAULT_SCENE };
let decks: Deck[] = [];
let prewarmedTheme: HTMLAudioElement | null = null;
let unlocked = false;
let siteMuted = false;
let siteMuteLoaded = false;
let playing = false;
let listeners = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let prefOff: (() => void) | null = null;
let context: AudioContext | null = null;
const last = new Map<string, number>();
const activeEffects = new Set<HTMLAudioElement>();
// Safari may reject new HTMLAudioElements created from asynchronous world ticks,
// even after the score is unlocked. Decode short effects into the AudioContext
// that was resumed by the user's first gesture, then schedule buffer sources.
const decoded = new Map<SampleName, Promise<AudioBuffer | null>>();
let activeBuffers = 0;
const priorityEffects: SampleName[] = ["thunder", "thunderLong", "thunderClose", "thunderFar", "lightningStrike", "dragonRoarLong", "dragonRoar", "dragonWing", "dragonFire"];
function bufferFor(name: SampleName): Promise<AudioBuffer | null> {
  const previous = decoded.get(name);
  if (previous) return previous;
  const loading = (async () => {
    const ctx = context;
    if (!ctx) return null;
    try {
      const r = await fetch(audioAssets[name], { cache: "force-cache" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buffer = await r.arrayBuffer();
      return await ctx.decodeAudioData(buffer);
    } catch (error) {
      console.warn(`[audio] Cannot decode ${name}; trying media playback`, error);
      return null;
    }
  })();
  decoded.set(name, loading);
  return loading;
}
let combatStop: ReturnType<typeof setTimeout> | null = null;
const MAX_EFFECTS = 22;
let resumeScoreAt = 0;
/** Which track of the place's playlist is up (moves on each time one finishes). */
let scoreTurn = 0;

function prefs(): AudioPrefs {
  return normalizeAudioPrefs(getControlPrefs().audio ?? DEFAULT_AUDIO_PREFS);
}
function websiteMuted(): boolean {
  if (!siteMuteLoaded && typeof window !== "undefined") {
    siteMuteLoaded = true;
    try { siteMuted = localStorage.getItem("en.site.muted") === "1"; } catch { /* private mode */ }
  }
  return siteMuted;
}
function muted(): boolean {
  return scene.zone === "site" ? websiteMuted() : prefs().muted || !getSettings().sound;
}
function volume(kind: Bed): number {
  const p = prefs();
  const master = scene.zone === "site" ? 0.6 : p.master;
  if (muted()) return 0;
  if (kind === "music") return master * (scene.zone === "site" ? 0.55 : p.music) * (scene.combat || scene.boss ? 1.18 : 1);
  return master * p.ambience * (kind === "rain" ? scene.rain : kind === "fire" ? scene.fire : 1);
}
function isActive() { return listeners > 0 && unlocked && !muted(); }
/** Shared, gesture-unlocked audio graph for procedural ambience and thunder. */
export function activeAudioContext(): AudioContext | null { return isActive() ? context : null; }
function deckSource(kind: Bed): string | null {
  if (kind === "music") return scoreFor(scene.zone, scene.night, scene.tier, scene.boss, scoreTurn);
  if (kind === "ambience") return ambienceFor(scene.zone, scene.night);
  if (kind === "rain") return scene.rain > 0.015 ? audioAssets.rain : null;
  return scene.fire > 0.015 ? audioAssets.fire : null;
}
function makeDeck(kind: Bed, src: string) {
  const el = kind === "music" && src === audioAssets.theme && prewarmedTheme
    ? prewarmedTheme : new Audio();
  if (el !== prewarmedTheme) el.src = src;
  if (el === prewarmedTheme) prewarmedTheme = null;
  // Browsers can buffer music before the user's gesture, but never autoplay.
  el.preload = kind === "music" ? "auto" : "none";
  el.loop = kind !== "music";
  if (kind === "music") {
    // Music is a non-looping score, not a continuous ambience. The delay is
    // scheduled only when a recording naturally finishes, not on mute/seek.
    el.addEventListener("ended", () => {
      resumeScoreAt = performance.now() + scoreSilenceMs();
      scoreTurn++;
    });
  }
  el.volume = 0;
  const deck: Deck = { el, kind, src, volume: 0, goal: 0 };
  decks.push(deck);
  void el.play().catch(() => { /* Browser may not yet allow media; next gesture retries. */ });
}
function refresh() {
  if (typeof window === "undefined") return;
  for (const kind of ["music", "ambience", "rain", "fire"] as const) {
    const src = isActive() ? deckSource(kind) : null;
    const current = decks.find((d) => d.kind === kind && d.src === src);
    if (src && !current) makeDeck(kind, src);
    for (const deck of decks) {
      if (deck.kind === kind) deck.goal = src && deck.src === src ? Math.min(1, volume(kind)) : 0;
    }
  }
  if (!timer && decks.length) timer = setInterval(tick, 80);
}
function tick() {
  for (const deck of [...decks]) {
    const delta = deck.goal - deck.volume;
    deck.volume += Math.sign(delta) * Math.min(Math.abs(delta), 0.027); // ~1.5–3 seconds, depending on level
    deck.el.volume = Math.min(1, Math.max(0, deck.volume));
    if (deck.goal > 0 && deck.el.paused && isActive() &&
        (deck.kind !== "music" || performance.now() >= resumeScoreAt)) {
      if (deck.kind === "music" && deck.el.ended) {
        // The pause is over: the next track of the playlist, or this one again if it's the only one.
        if (deckSource("music") !== deck.src) {
          refresh();
          continue;
        }
        deck.el.currentTime = 0;
      }
      void deck.el.play().catch(() => {});
    }
    if (deck.goal === 0 && deck.volume < 0.002) {
      deck.el.pause();
      deck.el.removeAttribute("src");
      deck.el.load();
      decks.splice(decks.indexOf(deck), 1);
    }
  }
  if (!decks.length && timer) { clearInterval(timer); timer = null; }
}
/** Called on a trusted first click/tap/keypress, respecting browser autoplay. */
function unlock() {
  if (unlocked) return;
  unlocked = true;
  // Resume DURING the gesture, not later when a lightning flash or a dragon
  // frame requests a new sound. This is critical for Safari's autoplay policy.
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume();
    if (scene.zone !== "site") for (const name of priorityEffects) void bufferFor(name);
  } catch (error) { console.warn("[audio] Web Audio unavailable", error); }
  refresh();
}
function onGesture() { unlock(); }
function onClick(ev: MouseEvent) {
  const target = ev.target;
  if (target instanceof Element && target.closest("button,a,[role=button],select")) playUiClick();
}
/** Phones on mobile data shouldn't pay for a song nobody asked to hear yet. */
function cheapToPrefetch(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string; type?: string } }).connection;
  if (!c) return !window.matchMedia?.("(pointer: coarse)").matches;
  if (c.saveData || c.type === "cellular") return false;
  return c.effectiveType === undefined || c.effectiveType === "4g";
}

/** Buffer the theme song (about 1.5 MiB) as soon as the landing page mounts, on fast
 * connections only; elsewhere it streams on the first tap of the music toggle.
 * Reuses the SAME media element on the first gesture to avoid a second download.
 */
export function prewarmWebsiteTheme(): () => void {
  if (typeof window === "undefined" || websiteMuted() || !cheapToPrefetch()) return () => {};
  if (!prewarmedTheme && !decks.some(d => d.src === audioAssets.theme)) {
    const audio = new Audio();
    audio.preload = "auto";
    audio.src = audioAssets.theme;
    audio.loop = false;
    audio.load();
    prewarmedTheme = audio;
  }
  return () => {
    // A prewarmed recording may be reused by the active music deck.
    if (prewarmedTheme) {
      prewarmedTheme.removeAttribute("src");
      prewarmedTheme.load();
      prewarmedTheme = null;
    }
  };
}

/** Ref-counted across route transitions: no leaking music into another page. */
export function installAudio(): () => void {
  if (typeof window === "undefined") return () => {};
  listeners++;
  if (!playing) {
    playing = true;
    document.addEventListener("pointerdown", onGesture, { passive: true });
    document.addEventListener("keydown", onGesture);
    document.addEventListener("click", onClick);
    prefOff = subscribeControlPrefs(refresh);
  }
  refresh();
  return () => {
    listeners = Math.max(0, listeners - 1);
    if (listeners !== 0) return;
    playing = false;
    document.removeEventListener("pointerdown", onGesture);
    document.removeEventListener("keydown", onGesture);
    document.removeEventListener("click", onClick);
    prefOff?.(); prefOff = null;
    for (const deck of decks) { deck.el.pause(); deck.el.removeAttribute("src"); deck.el.load(); }
    decks = [];
    if (timer) { clearInterval(timer); timer = null; }
    for (const el of activeEffects) { el.pause(); el.removeAttribute("src"); el.load(); }
    activeEffects.clear();
    activeBuffers = 0; // Context teardown invalidates all previous buffer sources.
    unlocked = false;
    resumeScoreAt = 0;
    decoded.clear();
    if (context) { void context.close().catch(() => {}); context = null; }
    if (combatStop) { clearTimeout(combatStop); combatStop = null; }
  };
}
export function setAudioScene(change: Partial<Scene>) {
  // A new place starts its playlist from the top (the capital opens with the theme song).
  if (change.zone !== undefined && change.zone !== scene.zone) {
    scoreTurn = 0;
    resumeScoreAt = 0;
  }
  scene = { ...scene, ...change };
  refresh();
}
/** Briefly swell the existing score in combat, without requiring a second music file. */
export function pulseCombatAudio() {
  setAudioScene({ combat: true });
  if (combatStop) clearTimeout(combatStop);
  combatStop = setTimeout(() => { combatStop = null; setAudioScene({ combat: false }); }, 4500);
}
export function getWebsiteMute(): boolean { return websiteMuted(); }
export function setWebsiteMute(next: boolean) {
  websiteMuted();
  siteMuted = next;
  try { localStorage.setItem("en.site.muted", next ? "1" : "0"); } catch { /* private mode */ }
  refresh();
}
export function refreshAudioMix() { refresh(); }

/** Non-blocking positional SFX, attenuated and stereo-panned from world positions. */
export function playSample(name: SampleName, options: SoundPosition = {}): boolean {
  if (typeof window === "undefined" || !isActive() || activeEffects.size + activeBuffers >= MAX_EFFECTS) return false;
  const now = performance.now();
  const key = name;
  if (now - (last.get(key) ?? -1000) < 95) return false;
  last.set(key, now);
  const p = prefs();
  const master = scene.zone === "site" ? 0.6 : p.master;
  const channel: MixChannel = name === "magic" || name === "sparkle" || name === "warp" || name === "levelUp" ? "ui" : "effects";
  let loud = master * (channel === "ui" ? p.ui : p.effects) * Math.max(0, Math.min(1, options.volume ?? 1));
  let pan = 0;
  if (options.source && options.listener) {
    const dx = options.source.x - options.listener.x;
    const dz = options.source.z - options.listener.z;
    const distance = Math.hypot(dx, dz);
    loud *= 1 / (1 + (distance / (options.reach ?? 12)) ** 2);
    pan = Math.max(-1, Math.min(1, dx / Math.max(6, distance)));
    if (loud < 0.002) return false;
  }
  if (context && activeBuffers < MAX_EFFECTS) {
    const target = context;
    const desiredLoud = loud;
    const stereo = pan;
    void bufferFor(name).then(buffer => {
      if (!buffer || !isActive() || context !== target) {
        if (!buffer && isActive()) playFallbackSample(name, desiredLoud, stereo);
        return;
      }
      if (activeBuffers >= MAX_EFFECTS) return;
      if (target.state === "suspended") void target.resume();
      try {
        const source = target.createBufferSource();
        source.buffer = buffer;
        const dynamics = target.createDynamicsCompressor();
        dynamics.threshold.value = -18;
        dynamics.knee.value = 20;
        dynamics.ratio.value = 7;
        dynamics.attack.value = 0.002;
        dynamics.release.value = 0.26;
        const gain = target.createGain();
        const critical = name === "thunder" || name === "thunderLong" || name === "thunderClose" || name === "thunderFar" || name === "lightningStrike"
          ? 2.3 : name.startsWith("dragon") ? 1.45 : 1;
        gain.gain.value = desiredLoud * critical;
        source.connect(gain).connect(dynamics);
        if (stereo && typeof target.createStereoPanner === "function") {
          const panner = target.createStereoPanner();
          panner.pan.value = stereo;
          dynamics.connect(panner).connect(target.destination);
        } else dynamics.connect(target.destination);
        activeBuffers++;
        source.onended = () => { activeBuffers = Math.max(0, activeBuffers - 1); source.disconnect(); };
        source.start();
      } catch (error) { console.warn(`[audio] ${name} failed to play`, error); }
    });
    return true;
  }
  return playFallbackSample(name, loud, pan);
}
/** The effects mix level right now (0 when audio is off), for procedural sounds (sound.ts). */
export function effectsLevel(): number {
  if (typeof window === "undefined" || !isActive()) return 0;
  const p = prefs();
  return (scene.zone === "site" ? 0.6 : p.master) * p.effects;
}

/* ---------- Voice clips (voice.ts): any URL, positional, muffled by distance ---------- */

const clipBuffers = new Map<string, Promise<AudioBuffer | null>>();
function clipBuffer(url: string): Promise<AudioBuffer | null> {
  const known = clipBuffers.get(url);
  if (known) {
    // Most recently used last, so the oldest falls out first.
    clipBuffers.delete(url);
    clipBuffers.set(url, known);
    return known;
  }
  const ctx = context;
  if (!ctx) return Promise.resolve(null);
  const loading = fetch(url, { cache: "force-cache" })
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((b) => ctx.decodeAudioData(b))
    .catch((error) => {
      clipBuffers.delete(url);
      console.warn(`[audio] voice clip ${url} failed`, error);
      return null;
    });
  clipBuffers.set(url, loading);
  if (clipBuffers.size > 96) clipBuffers.delete(clipBuffers.keys().next().value!);
  return loading;
}

let activeClips = 0;
const MAX_CLIPS = 5;

/**
 * Plays a short clip (a Legend's voice) through the effects mix. Positional:
 * quieter with distance, panned left/right, and duller the further away it is
 * (high frequencies fade over distance, as in air). Returns false if skipped.
 */
export function playClip(url: string, options: SoundPosition = {}): boolean {
  if (typeof window === "undefined" || !isActive() || !context || activeClips >= MAX_CLIPS) return false;
  const p = prefs();
  let loud = p.master * p.effects * Math.max(0, Math.min(1.4, options.volume ?? 1));
  let pan = 0;
  let distance = 0;
  if (options.source && options.listener) {
    const dx = options.source.x - options.listener.x;
    const dz = options.source.z - options.listener.z;
    distance = Math.hypot(dx, dz);
    loud *= 1 / (1 + (distance / (options.reach ?? 14)) ** 2);
    pan = Math.max(-1, Math.min(1, dx / Math.max(5, distance)));
    if (loud < 0.004) return false;
  }
  const target = context;
  activeClips++;
  void clipBuffer(url).then((buffer) => {
    if (!buffer || !isActive() || context !== target) {
      activeClips = Math.max(0, activeClips - 1);
      return;
    }
    try {
      if (target.state === "suspended") void target.resume();
      const source = target.createBufferSource();
      source.buffer = buffer;
      // Slight pitch variety so repeated grunts don't sound copy-pasted.
      source.playbackRate.value = 0.97 + Math.random() * 0.06;
      const gain = target.createGain();
      gain.gain.value = loud;
      const air = target.createBiquadFilter();
      air.type = "lowpass";
      air.frequency.value = Math.max(1800, 18000 / (1 + distance / 6));
      let node: AudioNode = source.connect(air).connect(gain);
      if (pan && typeof target.createStereoPanner === "function") {
        const panner = target.createStereoPanner();
        panner.pan.value = pan;
        node = node.connect(panner);
      }
      node.connect(target.destination);
      source.onended = () => {
        activeClips = Math.max(0, activeClips - 1);
        source.disconnect();
      };
      source.start();
    } catch (error) {
      activeClips = Math.max(0, activeClips - 1);
      console.warn("[audio] voice clip failed to play", error);
    }
  });
  return true;
}

/** Last-resort HTMLAudioElement playback for browsers unable to decode MP3. */
function playFallbackSample(name: SampleName, loud: number, pan: number): boolean {
  const el = new Audio(audioAssets[name]);
  el.preload = "auto";
  el.volume = Math.min(1, loud);
  activeEffects.add(el);
  const release = () => {
    if (!activeEffects.delete(el)) return;
    el.pause(); el.removeAttribute("src"); el.load();
  };
  el.addEventListener("ended", release, { once: true });
  el.addEventListener("error", release, { once: true });
  // A stereo panner requires routing through the AudioContext (only for
  // positional sounds). Ordinary short effects stay on the cheaper media path.
  if (pan && "AudioContext" in window) {
    try {
      context ??= new AudioContext();
      if (context.state === "suspended") void context.resume();
      const source = context.createMediaElementSource(el);
      const panner = context.createStereoPanner();
      panner.pan.value = pan;
      source.connect(panner).connect(context.destination);
    } catch { /* Hardware limit or unsupported API: normal centered playback. */ }
  }
  void el.play().catch(release);
  return true;
}
/** Procedural footsteps until the missing Kenney surface pack is added. */
export function playFootstep(surface: "stone" | "grass" | "dirt" | "wood" = "stone") {
  if (typeof window === "undefined" || !isActive()) return;
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume();
    const now = context.currentTime;
    const duration = surface === "grass" ? 0.085 : 0.065;
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const k = 1 - i / data.length;
      data[i] = (Math.random() * 2 - 1) * k * k;
    }
    const node = context.createBufferSource();
    node.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = surface === "stone" ? 1800 : surface === "grass" ? 700 : surface === "wood" ? 1250 : 950;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.08 * prefs().effects * prefs().master, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    node.connect(filter).connect(gain).connect(context.destination);
    node.start(now);
  } catch { /* Audio disabled in browser */ }
}

function tone(frequency: number, seconds: number, channel: "ui" | "effects", loudness: number) {
  if (typeof window === "undefined" || !isActive()) return;
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume();
    const osc = context.createOscillator(), gain = context.createGain();
    const at = context.currentTime;
    osc.type = "sine";
    osc.frequency.setValueAtTime(frequency, at);
    osc.frequency.exponentialRampToValueAtTime(frequency * 1.18, at + seconds);
    gain.gain.setValueAtTime(loudness * prefs().master * prefs()[channel], at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    osc.connect(gain).connect(context.destination);
    osc.start(at); osc.stop(at + seconds + 0.01);
  } catch { /* muted audio hardware */ }
}
/** Subtle messenger tone, not the same as a loot drop or UI click. */
export function playChatNotification() {
  tone(880, 0.17, "ui", 0.075);
}
/** Nexium reward/purchase chink until a dedicated licensed currency effect exists. */
export function playNexium() {
  tone(980, 0.11, "effects", 0.07);
}

/** Lightweight UI fallback while dedicated button assets are not supplied. */
export function playUiClick() {
  if (typeof window === "undefined" || !isActive() || scene.zone === "site") return;
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume();
    const o = context.createOscillator();
    const g = context.createGain();
    const now = context.currentTime;
    o.type = "sine"; o.frequency.setValueAtTime(740, now); o.frequency.exponentialRampToValueAtTime(470, now + 0.06);
    g.gain.setValueAtTime(0.03 * prefs().master * prefs().ui, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    o.connect(g).connect(context.destination);
    o.start(now); o.stop(now + 0.08);
  } catch { /* No Web Audio available */ }
}
