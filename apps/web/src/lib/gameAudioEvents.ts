"use client";

import type { CombatEvent } from "@eternal-nexus/shared";
import { playNexium, playSample, setAudioScene, type AudioPoint } from "./audio";
import { playBladeHit, playSwordClash, playSwordSwing } from "./sound";
import { creatureVoice, type SampleName } from "./audioCatalog";

/** Creature family chooses its own actual recording rather than one generic
 * 25%-volume growl for wolves, skeletons, slimes and undead alike. */
const lastVoice = new Map<string, number>();
const elementHit: Record<string, SampleName> = {
  fire: "fireSpell", ice: "iceSpell", lightning: "lightningSpell",
  earth: "earthSpell", holy: "holySpell", water: "magic", wind: "magic",
  dark: "magic", light: "magic",
};

/** Attacks that swing a blade (Swordsmen's moves and basic sword strikes). */
const BLADE = /slash|blade|sword|strike|cut|thrust|cleave|whirl|lunge|riposte|parry|pierce|edge|duel|knight|guard/i;

/** Server-confirmed actions only: no sound for a failed attack or predicted kill. */
export function soundForCombatEvent(e: CombatEvent, listener?: AudioPoint, creature?: (id: string) => ({ kind: string; x: number; z: number } | undefined)) {
  const where = "x" in e && "z" in e ? { source: { x: e.x, z: e.z }, listener, volume: 0.5 } : { volume: 0.55 };
  const at = "x" in e && "z" in e ? { x: e.x, z: e.z } : undefined;
  if (e.t === "dmg") {
    if (e.el) playSample(elementHit[e.el] ?? "magic", where);
    else {
      // A physical blow: a blade biting in (heavier for big hits), plus the boom for the biggest.
      playBladeHit(e.amount >= 50 || e.crit, at, listener);
      if (e.amount >= 120) playSample("impact", { ...where, volume: 0.4 });
    }
    return;
  }
  if (e.t === "parry") {
    playSwordClash(at, listener);
    return;
  }
  if (e.t === "swing") {
    if (/fire|flame/i.test(e.attack)) playSample("fireSpell", { volume: 0.24 });
    else if (BLADE.test(e.attack)) playSwordSwing(/heavy|cleave|whirl|crush|rising|wide/i.test(e.attack));
    else if (/bolt|orb|spell|mana|arcane|lance|beam/i.test(e.attack)) playSample("magic", { volume: 0.24 });
    else playSwordSwing(false);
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
