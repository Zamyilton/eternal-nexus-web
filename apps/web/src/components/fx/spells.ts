"use client";

import * as THREE from "three";
import type { MoveName } from "../avatar/moves";
import { MOVES } from "../avatar/moves";
import type { FxApi } from "./FxLayer";
import type { CircleStyle } from "./MagicCircle";
import { screenFlash } from "./screen";

// How each class's attacks and skills look: the move the body plays, the
// magic circle that forms, and the sparks, flashes and screen tints at the
// moment of impact. Shared by the player's own Legend and party members, and
// by the 3D view only (the 2D view draws its own simple version).

const GOLD = "#E8C46A";
const EMBER = "#FF8A3D";
const VOID = "#A98BFF";
const HEAL = "#7CF2B0";
const BLOOD = "#E5484D";
const LILAC = "#C9B6FF";

/** Circle styles by spell (colour by element or skill). */
export const CIRCLES = {
  staffBolt: { color: LILAC, accent: "#FFFFFF", points: 5, step: 2, runes: 16, spin: 2.5 },
  manaBolt: { color: VOID, accent: GOLD, points: 7, step: 3, runes: 22, spin: 2 },
  ward: { color: VOID, accent: HEAL, points: 6, step: 2, runes: 24, spin: 1.2 },
  guard: { color: GOLD, accent: "#FFF3D6", points: 6, step: 1, runes: 18, spin: 1.5 },
  rising: { color: GOLD, accent: EMBER, points: 4, step: 1, runes: 16, spin: 3 },
  lucky: { color: GOLD, accent: "#FFFFFF", points: 8, step: 3, runes: 20, spin: 2.5 },
  trap: { color: HEAL, accent: GOLD, points: 4, step: 1, runes: 12, spin: 1.5 },
  // Elements, for Thalorin's practice and enemy casters.
  fire: { color: EMBER, accent: "#FFE2A8", points: 5, step: 2, runes: 18, spin: 1.8 },
  frost: { color: "#8FD8FF", accent: "#EAF8FF", points: 6, step: 1, runes: 20, spin: 1 },
  storm: { color: "#FFE27A", accent: "#FFFFFF", points: 7, step: 2, runes: 20, spin: 2.6 },
  stone: { color: "#C8A070", accent: "#F2DFC0", points: 4, step: 1, runes: 14, spin: 0.7 },
  hostile: { color: BLOOD, accent: "#FFB0B2", points: 5, step: 2, runes: 16, spin: -1.8 },
} satisfies Record<string, CircleStyle>;

export interface Caster {
  x: number;
  z: number;
  /** Facing / aim (radians, 0 = +Z). */
  aim: number;
  /** Height off the ground (jumping). */
  lift?: number;
  /** World position of the weapon hand, if known (staff head, crossbow). */
  hand?: () => THREE.Vector3 | null;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const forward = (aim: number) => v(Math.sin(aim), 0, Math.cos(aim));
/** A quaternion turning a circle (made in the XY plane) to face along `aim`. */
const facingAim = (aim: number, tilt = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, aim, 0, "YXZ"));

/** The move each attack or skill plays on the body. */
export function moveFor(attackId: string, combo = 0): MoveName {
  switch (attackId) {
    case "sword-strike":
      return combo % 2 === 0 ? "slash" : "slashBack";
    case "rising-slash":
      return "rising";
    case "guard-stance":
      return "guard";
    case "staff-bolt":
      return "bolt";
    case "mana-bolt":
      return "channel";
    case "arcane-ward":
      return "ward";
    case "crossbow-bolt":
      return "shoot";
    case "lucky-shot":
      return "luckyShot";
    case "snare-trap":
      return "trap";
    default:
      return "attack";
  }
}

const later = (seconds: number, fn: () => void) => (seconds <= 0 ? fn() : window.setTimeout(fn, seconds * 1000));

/**
 * Plays the effects of an attack or skill: the circle while it forms, then
 * the impact. `mine`: the player's own (screen tints only for their own).
 */
export function castFx(fx: FxApi | null, attackId: string, move: MoveName, c: Caster, screen: HTMLElement | null, mine: boolean) {
  if (!fx) return;
  const impact = MOVES[move].impact;
  const f = forward(c.aim);
  const lift = c.lift ?? 0;
  const chest = () => v(c.x, 1.05 + lift, c.z);
  const ahead = (d: number, y: number) => v(c.x + f.x * d, y + lift, c.z + f.z * d);
  const tip = () => {
    const h = c.hand?.();
    return h
      ? h
          .clone()
          .addScaledVector(f, 0.35)
          .setY(h.y + 0.2)
      : ahead(0.75, 1.15);
  };

  switch (attackId) {
    case "sword-strike":
      later(impact, () => {
        fx.burst({
          at: ahead(1.2, 1),
          color: "#FFF3D6",
          color2: GOLD,
          count: 10,
          speed: 4,
          life: 0.3,
          size: 0.12,
          gravity: 4,
          dir: f,
          spread: 0.9,
        });
      });
      break;
    case "rising-slash":
      fx.circle({ style: CIRCLES.rising, size: 2.4, at: v(c.x, 0.05, c.z), formIn: impact, hold: 0.15, fadeOut: 0.35, turn: 2 });
      later(impact, () => {
        fx.burst({ at: ahead(1, 0.4), color: GOLD, color2: EMBER, count: 34, speed: 7, life: 0.55, size: 0.16, gravity: 5, up: 1 });
        fx.ring({ at: ahead(0.6, 0.06), color: GOLD, radius: 2.6, life: 0.4 });
        fx.flash({ at: ahead(1, 1.3), color: GOLD, size: 2.4, life: 0.2 });
        if (mine) screenFlash(screen, "rgba(232,196,106,0.55)", 0.4, 240);
      });
      break;
    case "guard-stance":
      fx.circle({
        style: CIRCLES.guard,
        size: 1.6,
        at: ahead(0.55, 1),
        facing: facingAim(c.aim),
        formIn: 0.14,
        hold: 0.45,
        fadeOut: 0.35,
        turn: 0.5,
      });
      later(impact, () => fx.ring({ at: v(c.x, 0.06, c.z), color: GOLD, radius: 1.4, life: 0.35 }));
      break;
    case "staff-bolt":
      fx.circle({
        style: CIRCLES.staffBolt,
        size: 0.75,
        at: tip,
        facing: facingAim(c.aim),
        formIn: impact,
        hold: 0.06,
        fadeOut: 0.2,
        turn: 4,
      });
      later(impact, () => {
        fx.flash({ at: tip(), color: LILAC, size: 0.9, life: 0.14 });
        fx.burst({ at: tip(), color: LILAC, color2: "#FFFFFF", count: 8, speed: 3, life: 0.3, size: 0.1, gravity: 0, dir: f, spread: 0.7 });
      });
      break;
    case "mana-bolt":
      fx.circle({
        style: CIRCLES.manaBolt,
        size: 1.5,
        at: () => tip(),
        facing: facingAim(c.aim),
        formIn: impact,
        hold: 0.12,
        fadeOut: 0.3,
        turn: 3,
      });
      fx.circle({ style: CIRCLES.manaBolt, size: 2.2, at: v(c.x, 0.05, c.z), formIn: impact, hold: 0.15, fadeOut: 0.4, turn: -1 });
      later(impact * 0.4, () => fx.burst({ at: chest(), color: VOID, count: 10, speed: 1.4, life: 0.45, size: 0.1, gravity: -1, drag: 3 }));
      later(impact, () => {
        fx.flash({ at: tip(), color: VOID, size: 1.8, life: 0.22 });
        fx.ring({ at: tip(), color: VOID, radius: 1.1, life: 0.3, facing: facingAim(c.aim) });
        fx.burst({ at: tip(), color: VOID, color2: GOLD, count: 20, speed: 5, life: 0.4, size: 0.13, gravity: 0, dir: f, spread: 0.8 });
        if (mine) screenFlash(screen, "rgba(169,139,255,0.6)", 0.35, 260);
      });
      break;
    case "arcane-ward":
      fx.circle({ style: CIRCLES.ward, size: 2.4, at: v(c.x, 0.05, c.z), formIn: impact, hold: 0.6, fadeOut: 0.5, turn: 0.8 });
      later(impact, () => {
        fx.burst({ at: v(c.x, 0.2, c.z), color: VOID, color2: HEAL, count: 26, speed: 1.6, life: 0.9, size: 0.12, gravity: -2.5, drag: 1 });
        fx.ring({ at: v(c.x, 1, c.z), color: VOID, radius: 1.3, life: 0.35, facing: new THREE.Quaternion() });
        if (mine) screenFlash(screen, "rgba(124,242,176,0.5)", 0.28, 300, true);
      });
      break;
    case "crossbow-bolt":
      later(impact, () => {
        const at = tip();
        fx.flash({ at, color: GOLD, size: 0.6, life: 0.1 });
        fx.burst({ at, color: GOLD, count: 5, speed: 2.5, life: 0.25, size: 0.08, gravity: 3, dir: f, spread: 0.6 });
      });
      break;
    case "lucky-shot":
      // A flourish of gold, then a lucky circle and a hard shot.
      later(0.08, () =>
        fx.burst({ at: chest(), color: GOLD, color2: "#FFFFFF", count: 12, speed: 1.6, life: 0.5, size: 0.11, gravity: -1, drag: 2 }),
      );
      fx.circle({
        style: CIRCLES.lucky,
        size: 1.2,
        at: () => tip(),
        facing: facingAim(c.aim),
        formIn: impact,
        hold: 0.1,
        fadeOut: 0.3,
        turn: 5,
      });
      later(impact, () => {
        fx.flash({ at: tip(), color: GOLD, size: 1.5, life: 0.2 });
        fx.burst({ at: tip(), color: GOLD, color2: EMBER, count: 18, speed: 5, life: 0.45, size: 0.12, gravity: 2, dir: f, spread: 0.5 });
        if (mine) screenFlash(screen, "rgba(232,196,106,0.5)", 0.3, 220);
      });
      break;
    case "snare-trap":
      later(impact, () =>
        fx.burst({ at: ahead(0.4, 0.15), color: HEAL, color2: GOLD, count: 12, speed: 1.6, life: 0.5, size: 0.1, gravity: 2 }),
      );
      break;
  }
}

/** A hit landing on something: sparks in its colour, a flash, a bigger show for crits. */
export function impactFx(
  fx: FxApi | null,
  x: number,
  y: number,
  z: number,
  crit: boolean,
  color: string,
  screen: HTMLElement | null,
  mine: boolean,
) {
  if (!fx) return;
  const at = v(x, y, z);
  fx.burst({
    at,
    color,
    color2: "#FFFFFF",
    count: crit ? 22 : 9,
    speed: crit ? 6 : 3.5,
    life: crit ? 0.5 : 0.32,
    size: crit ? 0.15 : 0.11,
    gravity: 6,
  });
  fx.flash({ at, color, size: crit ? 1.6 : 0.8, life: crit ? 0.2 : 0.12 });
  if (crit) {
    fx.ring({ at: v(x, 0.06, z), color: GOLD, radius: 1.3, life: 0.3 });
    if (mine) screenFlash(screen, "rgba(255,243,214,0.7)", 0.3, 160);
  }
}

/** A monster falls: a burst of its glow, rising motes, a faint circle. */
export function deathFx(fx: FxApi | null, x: number, z: number, glow: string, big: boolean) {
  if (!fx) return;
  fx.burst({
    at: v(x, 0.8, z),
    color: glow,
    color2: "#FFFFFF",
    count: big ? 60 : 18,
    speed: big ? 5 : 2.5,
    life: big ? 1.2 : 0.8,
    size: 0.13,
    gravity: -1.5,
    drag: 1.5,
  });
  fx.ring({ at: v(x, 0.06, z), color: glow, radius: big ? 4 : 1.4, life: big ? 0.7 : 0.45 });
  if (big) fx.flash({ at: v(x, 1.4, z), color: glow, size: 5, life: 0.4 });
}

/** A monster rising from the floor: a summoning circle in its colour. */
export function spawnFx(fx: FxApi | null, x: number, z: number, glow: string, size: number) {
  if (!fx) return;
  fx.circle({
    style: { ...CIRCLES.hostile, color: glow, accent: "#FFFFFF" },
    size,
    at: v(x, 0.05, z),
    formIn: 0.45,
    hold: 0.5,
    fadeOut: 0.5,
    turn: -1.2,
  });
}
