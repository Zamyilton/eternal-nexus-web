"use client";

import { POWER_OF_ABILITY, POWERS, skillElement, type CombatEvent } from "@eternal-nexus/shared";
import { playNexium, playSample, setAudioScene, type AudioPoint } from "./audio";
import { playBladeHit, playSwordClash, playSwordSwing } from "./sound";
import { creatureVoice, ELEMENT_SOUNDS, type SampleName } from "./audioCatalog";

/** Creature family chooses its own actual recording rather than one generic
 * 25%-volume growl for wolves, skeletons, slimes and undead alike. */
const lastVoice = new Map<string, number>();
const elementHit: Record<string, SampleName> = {
  fire: "fireImpact", ice: "iceImpact", lightning: "lightningImpact",
  earth: "earthImpact", holy: "lightImpact", water: "waterImpact", wind: "windImpact",
  dark: "darkImpact", light: "lightImpact",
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
      // The recorded blade first; the synthesised one if the mix is full.
      const heavy = e.amount >= 50 || e.crit;
      if (!playSample(heavy ? "heavyImpact" : "bladeHit", { ...where, volume: heavy ? 0.6 : 0.5 })) playBladeHit(heavy, at, listener);
      if (e.amount >= 120) playSample("impact", { ...where, volume: 0.4 });
    }
    return;
  }
  if (e.t === "parry") {
    if (!playSample("swordClash", { ...where, volume: 0.7 })) playSwordClash(at, listener);
    return;
  }
  if (e.t === "swing") {
    const el = skillElement(e.attack);
    const power = POWER_OF_ABILITY[e.attack];
    if (power) playSample(POWERS[power].sound as SampleName, { volume: 0.6 });
    else if (el && ELEMENT_SOUNDS[el]) playSample(ELEMENT_SOUNDS[el]!.cast, { volume: 0.4 });
    else if (/fire|flame/i.test(e.attack)) playSample("fireCast", { volume: 0.4 });
    else if (BLADE.test(e.attack)) {
      if (!playSample("swordSwing", { volume: 0.42 })) playSwordSwing(/heavy|cleave|whirl|crush|rising|wide/i.test(e.attack));
    } else if (/bolt|orb|spell|mana|arcane|lance|beam/i.test(e.attack)) playSample("arcaneBolt", { volume: 0.4 });
    else if (/shot|crossbow|dart|bolt/i.test(e.attack)) playSample("boltShot", { volume: 0.4 });
    else if (/trap|gadget|bomb|mine|turret/i.test(e.attack)) playSample("trapGadget", { volume: 0.4 });
    else if (!playSample("swordSwing", { volume: 0.36 })) playSwordSwing(false);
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
  else if (e.t === "heal") playSample("heal", { volume: 0.45 });
  else if (e.t === "drop") playSample("sparkle", where);
  else if (e.t === "loot" || e.t === "banked") playNexium();
  else if (e.t === "levelup") playSample("levelUp", { volume: 0.65 });
  else if (e.t === "breath") {
    setAudioScene({ combat: true });
    playSample("dragonFire", where);
    playSample("dragonRoar", { volume: 0.85 });
  }
}
