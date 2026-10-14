"use client";

import type { CombatEvent } from "@eternal-nexus/shared";
import { playNexium, playSample, setAudioScene, type AudioPoint } from "./audio";
import type { SampleName } from "./audioCatalog";

/** Creature family chooses its own actual recording rather than one generic
 * 25%-volume growl for wolves, skeletons, slimes and undead alike. */
export function creatureVoice(kind: string): SampleName {
  if (/dragon|emberwing/.test(kind)) return "dragonRoar";
  if (/wolf|dire|hound|fox/.test(kind)) return "wolfClose";
  if (/skeleton|bone|wraith|shade/.test(kind)) return "skeleton";
  if (/zombie|undead|rott|ghoul/.test(kind)) return "zombie";
  if (/slime|blob|moss|spore/.test(kind)) return "slime";
  return "monsterLong";
}
const lastVoice = new Map<string, number>();
const elementHit: Record<string, SampleName> = {
  fire: "fireSpell", ice: "iceSpell", lightning: "lightningSpell",
  earth: "earthSpell", holy: "holySpell", water: "magic", wind: "magic",
  dark: "magic", light: "magic",
};

/** Server-confirmed actions only: no sound for a failed attack or predicted kill. */
export function soundForCombatEvent(e: CombatEvent, listener?: AudioPoint, creature?: (id: string) => ({ kind: string; x: number; z: number } | undefined)) {
  const where = "x" in e && "z" in e ? { source: { x: e.x, z: e.z }, listener, volume: 0.5 } : { volume: 0.55 };
  if (e.t === "dmg") {
    if (e.el) playSample(elementHit[e.el] ?? "magic", where);
    else if (e.amount >= 50) playSample("impact", where);
    return;
  }
  if (e.t === "swing") {
    playSample(/fire|flame/i.test(e.attack) ? "fireSpell" : "magic", { volume: 0.24 });
  } else if (e.t === "mattack") {
    const m = creature?.(e.id);
    const now = performance.now();
    const key = e.id;
    if (now - (lastVoice.get(key) ?? -Infinity) > 1600) {
      lastVoice.set(key, now);
      if (lastVoice.size > 320) lastVoice.clear();
      playSample(creatureVoice(m?.kind ?? ""), {
        ...(m && listener ? { source: { x: m.x, z: m.z }, listener, reach: 28 } : {}),
        volume: 0.85,
      });
    }
  }
  else if (e.t === "burst") playSample(elementHit[e.el ?? ""] ?? "explosion", where);
  else if (e.t === "death") {
    const m = creature?.(e.id);
    playSample(creatureVoice(m?.kind ?? ""), {
      ...(m && listener ? { source: { x: m.x, z: m.z }, listener, reach: 24 } : {}),
      volume: 0.72,
    });
  }
  else if (e.t === "heal") playSample("holySpell", { volume: 0.35 });
  else if (e.t === "drop") playSample("sparkle", where);
  else if (e.t === "loot" || e.t === "banked") playNexium();
  else if (e.t === "levelup") playSample("levelUp", { volume: 0.65 });
  else if (e.t === "breath") {
    setAudioScene({ combat: true });
    playSample("dragonFire", where);
    playSample("dragonRoar", { volume: 0.85 });
  }
}
