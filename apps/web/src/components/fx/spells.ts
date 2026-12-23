"use client";

import * as THREE from "three";
import type { MoveName } from "../avatar/moves";
import { MOVES } from "../avatar/moves";
import type { FxApi } from "./FxLayer";
import type { CircleStyle } from "./MagicCircle";
import { POWER_OF_ABILITY, POWERS, SKILL_COMBAT, skillElement, type ElementId } from "@eternal-nexus/shared";
import { playSpell, type SpellSound } from "@/lib/sound";
import { getCastingStyle } from "@/lib/castingStyles";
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
  // The web edition's own affinities (magic.ts): water, wind and dark (light shares the Church's pale gold).
  tide: { color: "#3FA9F5", accent: "#CDEBFF", points: 6, step: 2, runes: 20, spin: 1.3 },
  gale: { color: "#9FE8C8", accent: "#F0FFF8", points: 5, step: 1, runes: 18, spin: 3.2 },
  dusk: { color: "#7A4FD6", accent: "#D9C8FF", points: 7, step: 3, runes: 22, spin: -1.2 },
  // The Church: healing and light.
  holy: { color: HEAL, accent: "#FFF6D6", points: 8, step: 3, runes: 24, spin: 0.9 },
  light: { color: "#FFF1B8", accent: "#FFFFFF", points: 6, step: 1, runes: 16, spin: 1.4 },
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
    // The Archer's Lodge (any class) and the Red Room's thrown needle.
    case "aimed-shot":
    case "piercing-arrow":
    case "arrow-volley":
    case "death-mark":
      return "shoot";
    case "hawk-eye":
      return "ward";
    case "vanish":
      return "trap";
    case "backstab":
      return "stab";
    case "lucky-shot":
      return "luckyShot";
    case "snare-trap":
    case "caltrops":
    case "smoke-bomb":
    case "clockwork-turret":
      return "trap";
    case "fireball":
    case "frost-bolt":
    case "lightning-bolt":
    case "chain-lightning":
    case "water-jet":
    case "gale-blade":
    case "light-lance":
    case "dusk-bolt":
    case "arcane-orb":
      return "magicShoot";
    case "repulse":
    case "gust":
    case "tidal-wave":
    case "radiant-burst":
    case "withering-grasp":
      return "magicRaise";
    case "maelstrom":
    case "cyclone":
    case "dawn-pillar":
    case "nightfall":
      return "conjure";
    case "flame-wave":
    case "frost-nova":
    case "earthquake":
    case "stone-spikes":
    case "inferno":
    case "blizzard":
    case "thunderstorm":
    case "terraform":
    case "light-orb":
      return "conjure";
    case "mend":
    case "restoring-touch":
    case "sanctuary":
      return "ward";
    case "shield-bash":
      return "thrust";
    case "parry":
      return "guard";
    case "whirlwind":
    case "blade-dance":
      return "spin";
    case "leap-strike":
      return "leap";
    case "piercing-thrust":
      return "stab";
    case "fan-of-bolts":
      return "fanShot";
    case "flash-kick":
      return "kickHard";
    default: {
      // Special Powers: the body follows what the power does.
      if (POWER_OF_ABILITY[attackId]) {
        const e = SKILL_COMBAT[attackId]?.effect;
        if (!e) return "conjure";
        if (e.kind === "attack") return e.attack.shape.kind === "shot" ? "magicShoot" : "magicRaise";
        if (e.kind === "dash") return e.look === "blink" ? "conjure" : "leap";
        if (e.kind === "guard" || e.kind === "ward" || e.kind === "buff" || e.kind === "heal") return "ward";
        if (e.kind === "line") return "magicRaise";
        return "conjure";
      }
      return "attack";
    }
  }
}

/** Circle style and colours for an element (or the Church). */
export function elementLook(el: ElementId | "holy" | "light" | undefined): { style: CircleStyle; color: string; accent: string } {
  switch (el) {
    case "fire":
      return { style: CIRCLES.fire, color: CIRCLES.fire.color, accent: CIRCLES.fire.accent };
    case "ice":
      return { style: CIRCLES.frost, color: CIRCLES.frost.color, accent: CIRCLES.frost.accent };
    case "lightning":
      return { style: CIRCLES.storm, color: CIRCLES.storm.color, accent: CIRCLES.storm.accent };
    case "earth":
      return { style: CIRCLES.stone, color: CIRCLES.stone.color, accent: CIRCLES.stone.accent };
    case "water":
      return { style: CIRCLES.tide, color: CIRCLES.tide.color, accent: CIRCLES.tide.accent };
    case "wind":
      return { style: CIRCLES.gale, color: CIRCLES.gale.color, accent: CIRCLES.gale.accent };
    case "dark":
      return { style: CIRCLES.dusk, color: CIRCLES.dusk.color, accent: CIRCLES.dusk.accent };
    case "holy":
      return { style: CIRCLES.holy, color: CIRCLES.holy.color, accent: CIRCLES.holy.accent };
    case "light":
      return { style: CIRCLES.light, color: CIRCLES.light.color, accent: CIRCLES.light.accent };
    default:
      return { style: CIRCLES.guard, color: GOLD, accent: "#FFF3D6" };
  }
}

/** The sound a skill makes as it goes off (lib/sound.ts). */
export function skillSound(skillId: string): SpellSound | null {
  const el = skillElement(skillId);
  if (el) return el;
  const e = SKILL_COMBAT[skillId]?.effect;
  if (!e) return null;
  if (e.kind === "heal") return "holy";
  if (e.kind === "light") return "light";
  if (e.kind === "turret" || e.kind === "trap" || (e.kind === "zone" && !e.element)) return "gadget";
  if (["shield-bash", "parry", "whirlwind", "blade-dance", "leap-strike", "piercing-thrust", "flash-kick"].includes(skillId)) return "steel";
  if (skillId === "fan-of-bolts") return "gadget";
  return null;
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
    default:
      skillFx(fx, attackId, impact, c, { f, tip, ahead, chest }, screen, mine);
  }
  if (mine) {
    const sound = skillSound(attackId);
    if (sound) later(impact * 0.6, () => playSpell(sound, 0.9));
  }
}

/**
 * The elemental spells, the Church's magic and the newer Swordsman and
 * Merchant skills: a circle in the element's colour as it forms, then a
 * burst shaped by what the skill does (a cone, a ring all round, a bolt from
 * the hand). Lasting areas, walls, turrets, chains and spikes are drawn from
 * the fight's state and events (SpellFields.tsx).
 */
function skillFx(
  fx: FxApi,
  skillId: string,
  impact: number,
  c: Caster,
  h: { f: THREE.Vector3; tip: () => THREE.Vector3; ahead: (d: number, y: number) => THREE.Vector3; chest: () => THREE.Vector3 },
  screen: HTMLElement | null,
  mine: boolean,
) {
  const e = SKILL_COMBAT[skillId]?.effect;
  if (!e) return;
  const el = skillElement(skillId);
  // A Special Power wears its own colours (powers.ts).
  const power = POWER_OF_ABILITY[skillId];
  const look = power
    ? { style: { color: POWERS[power].color, accent: POWERS[power].accent, points: 7, step: 3, runes: 26, spin: 1.7 }, color: POWERS[power].color, accent: POWERS[power].accent }
    : elementLook(el ?? (e.kind === "heal" ? "holy" : e.kind === "light" ? "light" : undefined));
  const ground = v(c.x, 0.05, c.z);
  const tint = (alpha: number) => {
    const col = new THREE.Color(look.color);
    return `rgba(${Math.round(col.r * 255)},${Math.round(col.g * 255)},${Math.round(col.b * 255)},${alpha})`;
  };
  const gesture = mine && skillId !== "disintegration" ? getCastingStyle(skillId) : "one-hand";
  const gestureCircle = mine && ["two-hands", "hands-raised", "stomp", "grimoire-swipe"].includes(gesture);
  if (mine) {
    // Player-selected casting gestures, separate from spell damage and server
    // timing. The ordinary circle still appears when using one hand.
    if (gesture === "two-hands") {
      for (const side of [-1, 1]) {
        fx.circle({ style: look.style, size: 1.15,
          at: () => v(c.x + side * 0.55, 1.25, c.z), facing: facingAim(c.aim),
          formIn: impact, hold: 0.2, fadeOut: 0.27, turn: side * 3 });
      }
    } else if (gesture === "hands-raised") {
      fx.circle({ style: look.style, size: 2.5,
        at: v(c.x, 2.6, c.z), formIn: impact, hold: 0.3, fadeOut: 0.5, turn: -2 });
      later(impact, () => fx.burst({ at: v(c.x, 2.6, c.z), color: look.color,
        color2: look.accent, count: 22, speed: 3, life: 0.55, size: 0.15, gravity: -1.3 }));
    } else if (gesture === "stomp") {
      fx.circle({ style: look.style, size: 4.1,
        at: ground, formIn: impact, hold: 0.35, fadeOut: 0.5, turn: 2 });
      later(impact, () => fx.ring({ at: ground, color: look.color, radius: 2.9, life: 0.6 }));
    } else if (gesture === "grimoire-swipe") {
      fx.circle({ style: look.style, size: 2.6,
        at: () => v(c.x, 1.4, c.z).addScaledVector(h.f, 0.9),
        facing: facingAim(c.aim), formIn: impact, hold: 0.25, fadeOut: 0.5, turn: 4 });
      later(impact, () => fx.burst({ at: h.ahead(1.1, 1.4),
        color: look.color, color2: look.accent,
        count: 30, speed: 5, life: 0.4, size: 0.12, dir: h.f, spread: 0.9 }));
    }
  }
  if (skillId === "disintegration") {
    fx.circle({ style: CIRCLES.dusk, size: 11.5, at: ground, formIn: impact, hold: 0.85, fadeOut: 0.75, turn: -2.8 });
    later(impact, () => {
      fx.ring({ at: ground, color: "#9B52FF", radius: 8, life: 0.7 });
      fx.burst({ at: h.chest(), color: "#29003A", color2: "#EBC7FF", count: 80, speed: 10, life: 0.8, size: 0.22, gravity: -1, drag: 0.7 });
      fx.flash({ at: h.chest(), color: "#CB80FF", size: 8, life: 0.35 });
      if (mine) screenFlash(screen, "rgba(124,39,201,0.85)", 0.65, 450);
    });
    return;
  }
  switch (e.kind) {
    case "attack": {
      const shape = e.attack.shape;
      if (shape.kind === "shot") {
        // A bolt from the hand: a small circle there, a bigger one underfoot.
        if (!gestureCircle) fx.circle({ style: look.style, size: 1.4, at: () => h.tip(), facing: facingAim(c.aim), formIn: impact, hold: 0.1, fadeOut: 0.3, turn: 3 });
        later(impact, () => {
          fx.flash({ at: h.tip(), color: look.color, size: 1.6, life: 0.2 });
          fx.burst({ at: h.tip(), color: look.color, color2: look.accent, count: 18, speed: 5, life: 0.35, size: 0.12, gravity: 0, dir: h.f, spread: 0.7 });
          if (mine) screenFlash(screen, tint(0.45), 0.3, 220);
        });
      } else {
        // A cone or a ring all round: the circle underfoot, then the blast along the ground.
        const all = shape.arc >= 359;
        if (!gestureCircle) fx.circle({ style: look.style, size: shape.range * (all ? 2 : 1.2), at: ground, formIn: impact, hold: 0.15, fadeOut: 0.4, turn: all ? 1.5 : 2.5 });
        later(impact, () => {
          if (all) {
            fx.ring({ at: v(c.x, 0.08, c.z), color: look.color, radius: shape.range, life: 0.45 });
            fx.burst({ at: v(c.x, 0.4, c.z), color: look.color, color2: look.accent, count: 50, speed: shape.range * 2.4, life: 0.5, size: 0.15, gravity: el === "earth" ? 9 : 1, up: el === "earth" ? 1 : 0 });
          } else {
            fx.burst({ at: h.ahead(0.6, 0.6), color: look.color, color2: look.accent, count: 40, speed: shape.range * 2.6, life: 0.45, size: 0.15, gravity: el === "fire" ? -1.5 : 2, dir: h.f, spread: (shape.arc * Math.PI) / 360 });
          }
          fx.flash({ at: h.ahead(all ? 0 : 1, 1), color: look.color, size: all ? 3 : 2.2, life: 0.22 });
          if (mine) screenFlash(screen, tint(0.5), 0.35, 280);
        });
      }
      break;
    }
    case "zone":
    case "wall":
    case "line":
    case "chain":
      if (!gestureCircle) fx.circle({ style: look.style, size: 2.2, at: ground, formIn: impact, hold: 0.25, fadeOut: 0.4, turn: 1.6 });
      later(impact, () => fx.burst({ at: h.chest(), color: look.color, color2: look.accent, count: 14, speed: 1.8, life: 0.5, size: 0.11, gravity: -1.5, drag: 2 }));
      break;
    case "heal":
      if (!gestureCircle) fx.circle({ style: look.style, size: e.kind === "heal" && e.target === "area" ? e.radius * 2 : 2.4, at: ground, formIn: impact, hold: 0.5, fadeOut: 0.5, turn: 0.7 });
      later(impact, () => {
        fx.burst({ at: v(c.x, 0.2, c.z), color: look.color, color2: look.accent, count: 22, speed: 1.4, life: 1, size: 0.12, gravity: -2.4, drag: 1 });
        if (mine) screenFlash(screen, "rgba(124,242,176,0.45)", 0.25, 320, true);
      });
      break;
    case "light":
      if (!gestureCircle) fx.circle({ style: look.style, size: 1.2, at: () => h.tip(), facing: facingAim(c.aim), formIn: impact, hold: 0.1, fadeOut: 0.3, turn: 2 });
      later(impact, () => fx.flash({ at: v(c.x, 2.1, c.z), color: look.color, size: 1.4, life: 0.3 }));
      break;
    case "parry":
      fx.circle({ style: CIRCLES.guard, size: 1.4, at: h.ahead(0.55, 1), facing: facingAim(c.aim), formIn: 0.1, hold: 0.6, fadeOut: 0.3, turn: 1.2 });
      break;
    case "turret":
      fx.circle({ style: CIRCLES.trap, size: 1.6, at: h.ahead(0.9, 0.05), formIn: impact, hold: 0.3, fadeOut: 0.4, turn: 2 });
      break;
    default:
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
