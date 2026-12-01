"use client";

// Legends' voices (shared voices.ts): grunts in a fight, battle barks, and the
// catchphrase. Your own voice plays close and centred; everyone else's comes
// from where they stand, fading and dulling with distance (audio.ts playClip),
// so only Legends nearby hear it. The scene keeps the listener's position here.

import { catchphraseLine, parseAppearance, voiceClipUrl, voiceIdOf, type AppearanceRecipe, type CombatEvent, type VoiceLineId } from "@eternal-nexus/shared";
import { playClip, type AudioPoint } from "./audio";

let listener: AudioPoint = { x: 0, z: 0 };
/** The local Legend's position, every frame (or often), for distance and panning. */
export function setVoiceListener(x: number, z: number) {
  listener = { x, z };
}

export type VoiceCue = "attack" | "hurt" | "death" | "levelup" | "victory" | "lowhp" | "revive" | "catchphrase";

/** Least time between two lines from one speaker, by kind (ms), so a fight doesn't become a wall of grunts. */
const GAP: Record<VoiceCue, number> = { attack: 900, hurt: 700, death: 0, levelup: 0, victory: 3000, lowhp: 12000, revive: 0, catchphrase: 2000 };
/** How often a cue actually speaks (attacks grunt now and then, not every swing). */
const CHANCE: Record<VoiceCue, number> = { attack: 0.45, hurt: 0.6, death: 1, levelup: 1, victory: 0.8, lowhp: 1, revive: 1, catchphrase: 1 };
const lastSaid = new Map<string, number>();

function lineFor(cue: VoiceCue, a: AppearanceRecipe): VoiceLineId {
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)]!;
  switch (cue) {
    case "attack":
      return pick(["attack1", "attack2", "attack3"] as const);
    case "hurt":
      return pick(["hurt1", "hurt2"] as const);
    case "catchphrase":
      return catchphraseLine(a);
    default:
      return cue;
  }
}

/**
 * Speaks a cue in this Legend's voice. `speaker`: a stable key (session id or
 * "me") for the rate limit. `at`: where they stand (omit for your own Legend).
 */
export function speak(speaker: string, appearance: AppearanceRecipe | null | undefined, cue: VoiceCue, at?: AudioPoint, force = false): boolean {
  const voice = voiceIdOf(appearance);
  if (!voice || !appearance) return false;
  const now = performance.now();
  const key = `${speaker}:${cue === "attack" || cue === "hurt" ? "combat" : cue}`;
  if (!force && now - (lastSaid.get(key) ?? -Infinity) < GAP[cue]) return false;
  if (!force && Math.random() > CHANCE[cue]) return false;
  lastSaid.set(key, now);
  if (lastSaid.size > 400) lastSaid.clear();
  const url = voiceClipUrl(voice, lineFor(cue, appearance));
  return playClip(url, at ? { source: at, listener, reach: cue === "catchphrase" ? 16 : 11, volume: 1 } : { volume: 0.9 });
}

/** A preview in the character creator (no rate limit, no position). */
export function previewVoice(appearance: AppearanceRecipe, line: VoiceLineId) {
  const voice = voiceIdOf(appearance);
  if (voice) playClip(voiceClipUrl(voice, line), { volume: 1 });
}

/* ---------- Combat (Terra and the wilds) ---------- */


export interface VoiceSpeaker {
  appearance: string;
  x: number;
  z: number;
  hp?: number;
  maxHp?: number;
}

const parsed = new Map<string, AppearanceRecipe | null>();
function recipe(json: string): AppearanceRecipe | null {
  let r = parsed.get(json);
  if (r === undefined) {
    try {
      r = parseAppearance(JSON.parse(json));
    } catch {
      r = null;
    }
    parsed.set(json, r);
    if (parsed.size > 64) parsed.delete(parsed.keys().next().value!);
  }
  return r;
}

/** Legends' voices for one server-confirmed combat event. `mine`: this player's id (heard centred). */
export function voiceForCombatEvent(e: CombatEvent, legendOf: (id: string) => VoiceSpeaker | undefined, mine: string | undefined) {
  const say = (id: string, cue: VoiceCue) => {
    const l = legendOf(id);
    if (!l) return;
    speak(id, recipe(l.appearance), cue, id === mine ? undefined : { x: l.x, z: l.z });
  };
  switch (e.t) {
    case "swing":
      say(e.id, "attack");
      break;
    case "dmg":
      if (e.player) {
        const l = legendOf(e.id);
        const low = l?.hp !== undefined && l.maxHp ? l.hp / l.maxHp < 0.25 : false;
        say(e.id, low ? "lowhp" : "hurt");
      }
      break;
    case "fell":
      say(e.id, "death");
      break;
    case "revive":
      say(e.id, "revive");
      break;
    case "levelup":
      say(e.id, "levelup");
      break;
    case "summary":
      // The floor is cleared: the one who did the most calls it.
      if (e.rows[0]?.alive) say(e.rows[0].id, "victory");
      break;
  }
}
