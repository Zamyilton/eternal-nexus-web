"use client";

import { architectGlyphs, type Glyph } from "../terra/glyphs";
import type { CircleStyle } from "./MagicCircle";
import { quality } from "./quality";
import { SKILL_COMBAT, skillElement } from "@eternal-nexus/shared";
import { playSpell } from "@/lib/sound";
import { CIRCLES, elementLook, skillSound } from "./spells";

// The 2D dungeon's version of the 3D effects: the same magic circles (rings,
// a band of the Architect's glyphs, a star polygram), sparks, shockwave rings
// and flashes, drawn on the canvas seen from above. Lighter by design, and
// lighter still on lower graphics settings.

const GLYPHS: Glyph[] = architectGlyphs(32);

/** "#RRGGBB" → "r,g,b". */
const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
};

/**
 * One magic circle at (cx, cy), `r` pixels across the outer ring. `turn`
 * spins it, `form` 0 → 1 draws its layers round in turn (as in 3D).
 */
export function drawCircle2D(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  style: CircleStyle,
  turn: number,
  form: number,
  alpha: number,
) {
  if (alpha <= 0.01 || form <= 0.01 || r < 3) return;
  const detail = quality().circleDetail;
  const col = rgb(style.color);
  const acc = rgb(style.accent ?? style.color);
  const sweep = (delay: number) => Math.max(0, Math.min(1, (form - delay) / 0.6)) * Math.PI * 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineCap = "round";
  if (detail >= 2) {
    ctx.shadowColor = style.color;
    ctx.shadowBlur = Math.min(12, r * 0.15);
  }
  const arc = (rad: number, width: number, delay: number, a = 1) => {
    const end = sweep(delay);
    if (end <= 0) return;
    ctx.strokeStyle = `rgba(${col},${alpha * a})`;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(0, 0, rad, -Math.PI / 2 + turn, -Math.PI / 2 + turn + end);
    ctx.stroke();
  };
  // Rim, rune band edges, inner ring.
  arc(r, Math.max(1.5, r * 0.035), 0);
  arc(r * 0.92, Math.max(1, r * 0.018), 0, 0.8);
  arc(r * 0.7, Math.max(1, r * 0.02), 0.1, 0.85);
  arc(r * 0.44, Math.max(1, r * 0.018), 0.35, 0.8);
  // Ticks on the rim.
  if (detail >= 1) {
    const ticks = 48;
    const end = sweep(0);
    ctx.strokeStyle = `rgba(${col},${alpha * 0.7})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < ticks; i++) {
      const a = (i / ticks) * Math.PI * 2;
      if (a > end) break;
      const t = -Math.PI / 2 + turn * 0.4 + a;
      const inner = i % 6 === 0 ? 0.88 : 0.94;
      ctx.moveTo(Math.cos(t) * r * inner, Math.sin(t) * r * inner);
      ctx.lineTo(Math.cos(t) * r * 0.99, Math.sin(t) * r * 0.99);
    }
    ctx.stroke();
  }
  // The glyph band, turning slowly.
  const count = Math.min(GLYPHS.length, style.runes ?? 16, Math.max(6, Math.floor(r / 4)));
  const size = r * 0.16;
  const endRunes = sweep(0.12);
  ctx.strokeStyle = `rgba(${acc},${alpha})`;
  ctx.lineWidth = Math.max(1, r * 0.022);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    if (a > endRunes) break;
    const t = -Math.PI / 2 + turn * 0.6 + a;
    ctx.save();
    ctx.translate(Math.cos(t) * r * 0.81, Math.sin(t) * r * 0.81);
    ctx.rotate(t + Math.PI / 2);
    ctx.beginPath();
    for (const [x1, y1, x2, y2] of GLYPHS[i]!) {
      ctx.moveTo((x1 - 0.5) * size * 0.7, (y1 - 0.5) * size);
      ctx.lineTo((x2 - 0.5) * size * 0.7, (y2 - 0.5) * size);
    }
    ctx.stroke();
    ctx.restore();
  }
  // The star polygram, turning the other way.
  if (detail >= 1 && form > 0.25) {
    const n = style.points ?? 6;
    const step = style.step ?? 2;
    const k = Math.min(1, (form - 0.25) / 0.5);
    ctx.strokeStyle = `rgba(${col},${alpha * 0.9 * k})`;
    ctx.lineWidth = Math.max(1, r * 0.016);
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const j = (i * step) % n;
      const a = -Math.PI / 2 - turn * 0.8 + (j / n) * Math.PI * 2;
      const x = Math.cos(a) * r * 0.69;
      const y = Math.sin(a) * r * 0.69;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // Core glow.
  if (form > 0.6) {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.45);
    g.addColorStop(0, `rgba(${acc},${alpha * 0.35 * (form - 0.6) * 2.5})`);
    g.addColorStop(1, `rgba(${acc},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

interface Circle2D {
  x: number;
  z: number;
  size: number;
  style: CircleStyle;
  born: number;
  formIn: number;
  hold: number;
  fadeOut: number;
  spin: number;
}
interface Spark {
  x: number;
  z: number;
  vx: number;
  vz: number;
  life: number;
  age: number;
  color: string;
  size: number;
}
interface Ring2D {
  x: number;
  z: number;
  radius: number;
  color: string;
  born: number;
  life: number;
}

/** The 2D effects of one dungeon canvas. World metres in, the view's mapping out. */
export class Fx2D {
  private circles: Circle2D[] = [];
  private sparks: Spark[] = [];
  private rings: Ring2D[] = [];
  private flashes: Ring2D[] = [];

  circle(x: number, z: number, size: number, style: CircleStyle, formIn = 0.25, hold = 0.3, fadeOut = 0.35, spin = 1) {
    if (this.circles.length > 12) this.circles.shift();
    this.circles.push({ x, z, size, style, born: performance.now(), formIn, hold, fadeOut, spin });
  }

  burst(x: number, z: number, color: string, count: number, speed: number, life = 0.5, size = 2.5) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const n = Math.max(1, Math.round(count * quality().burst));
    const cap = Math.round(quality().particles / 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      this.sparks.push({ x, z, vx: Math.cos(a) * s, vz: Math.sin(a) * s, life: life * (0.6 + Math.random() * 0.8), age: 0, color, size });
    }
    if (this.sparks.length > cap) this.sparks.splice(0, this.sparks.length - cap);
  }

  mote(x: number, z: number, color: string, size = 2) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    this.sparks.push({ x, z, vx: (Math.random() - 0.5) * 0.4, vz: (Math.random() - 0.5) * 0.4, life: 0.35, age: 0, color, size });
  }

  ring(x: number, z: number, radius: number, color: string, life = 0.4) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    if (!quality().shockwaves) return;
    this.rings.push({ x, z, radius, color, born: performance.now(), life });
  }

  flash(x: number, z: number, radius: number, color: string, life = 0.15) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    this.flashes.push({ x, z, radius, color, born: performance.now(), life });
  }

  /** An attack or skill (same timing as the 3D moves, without the bodies). */
  cast(attackId: string, x: number, z: number, aim: number) {
    const fx = x + Math.sin(aim) * 0.7;
    const fz = z + Math.cos(aim) * 0.7;
    switch (attackId) {
      case "sword-strike":
        this.burst(x + Math.sin(aim) * 1.3, z + Math.cos(aim) * 1.3, "#FFF3D6", 6, 3, 0.25);
        break;
      case "rising-slash":
        this.circle(x, z, 2.4, CIRCLES.rising, 0.24, 0.15, 0.35, 2);
        window.setTimeout(() => {
          this.ring(x, z, 2.6, "#E8C46A");
          this.burst(fx, fz, "#E8C46A", 20, 5, 0.5);
          this.flash(fx, fz, 1.6, "#E8C46A");
        }, 240);
        break;
      case "guard-stance":
        this.circle(fx, fz, 1.4, CIRCLES.guard, 0.14, 0.45, 0.35, 0.5);
        break;
      case "staff-bolt":
        this.circle(fx, fz, 0.8, CIRCLES.staffBolt, 0.13, 0.06, 0.2, 4);
        break;
      case "mana-bolt":
        this.circle(fx, fz, 1.5, CIRCLES.manaBolt, 0.3, 0.12, 0.3, 3);
        this.circle(x, z, 2.2, CIRCLES.manaBolt, 0.3, 0.15, 0.4, -1);
        window.setTimeout(() => {
          this.flash(fx, fz, 1.4, "#A98BFF");
          this.burst(fx, fz, "#A98BFF", 14, 4, 0.4);
        }, 300);
        break;
      case "arcane-ward":
        this.circle(x, z, 2.4, CIRCLES.ward, 0.28, 0.6, 0.5, 0.8);
        window.setTimeout(() => this.burst(x, z, "#7CF2B0", 16, 1.5, 0.8), 280);
        break;
      case "crossbow-bolt":
        this.flash(fx, fz, 0.5, "#E8C46A", 0.1);
        break;
      case "lucky-shot":
        this.circle(fx, fz, 1.2, CIRCLES.lucky, 0.38, 0.1, 0.3, 5);
        window.setTimeout(() => {
          this.flash(fx, fz, 1.2, "#E8C46A");
          this.burst(fx, fz, "#E8C46A", 14, 4, 0.45);
        }, 380);
        break;
      case "snare-trap":
        this.burst(fx, fz, "#7CF2B0", 10, 1.5, 0.5);
        break;
      default:
        this.skill(attackId, x, z, aim);
    }
  }

  /** The elemental spells, the Church's magic and the newer skills: the circle in the element's colour, then its burst. */
  private skill(skillId: string, x: number, z: number, aim: number) {
    const e = SKILL_COMBAT[skillId]?.effect;
    if (!e) return;
    const look = elementLook(skillElement(skillId) ?? (e.kind === "heal" ? "holy" : e.kind === "light" ? "light" : undefined));
    const fx = x + Math.sin(aim) * 0.7;
    const fz = z + Math.cos(aim) * 0.7;
    const later = (ms: number, fn: () => void) => window.setTimeout(fn, ms);
    if (e.kind === "attack" && e.attack.shape.kind === "shot") {
      this.circle(fx, fz, 1.3, look.style, 0.3, 0.1, 0.3, 3);
      later(300, () => {
        this.flash(fx, fz, 1.3, look.color);
        this.burst(fx, fz, look.color, 12, 4, 0.4);
      });
    } else if (e.kind === "attack" && e.attack.shape.kind === "melee") {
      const shape = e.attack.shape;
      const all = shape.arc >= 359;
      this.circle(x, z, shape.range * (all ? 2 : 1.2), look.style, 0.3, 0.15, 0.4, 2);
      later(300, () => {
        if (all) this.ring(x, z, shape.range, look.color, 0.45);
        const cx = all ? x : x + Math.sin(aim) * shape.range * 0.6;
        const cz = all ? z : z + Math.cos(aim) * shape.range * 0.6;
        this.burst(cx, cz, look.color, all ? 34 : 24, shape.range * 2, 0.45);
        this.flash(cx, cz, all ? 2.4 : 1.6, look.color);
      });
    } else if (e.kind === "heal") {
      this.circle(x, z, e.target === "area" ? e.radius * 2 : 2.4, look.style, 0.3, 0.5, 0.5, 0.7);
      later(300, () => this.burst(x, z, look.color, 16, 1.4, 0.9));
    } else if (e.kind === "light") {
      this.circle(x, z, 1.2, look.style, 0.25, 0.1, 0.3, 2);
    } else {
      this.circle(x, z, 2, look.style, 0.3, 0.25, 0.4, 1.6);
    }
  }

  /** The own Legend's cast also makes its sound (the 3D view does this in castFx). */
  sound(skillId: string) {
    const s = skillSound(skillId);
    if (s) playSpell(s, 0.9);
  }

  impact(x: number, z: number, crit: boolean, color: string) {
    this.burst(x, z, color, crit ? 16 : 7, crit ? 5 : 3, crit ? 0.45 : 0.3);
    this.flash(x, z, crit ? 1.2 : 0.6, color, crit ? 0.18 : 0.1);
    if (crit) this.ring(x, z, 1.3, "#E8C46A", 0.3);
  }

  death(x: number, z: number, glow: string, big: boolean) {
    this.burst(x, z, glow, big ? 50 : 14, big ? 5 : 2.5, big ? 1.1 : 0.7, 3);
    this.ring(x, z, big ? 4 : 1.4, glow, big ? 0.7 : 0.45);
  }

  spawn(x: number, z: number, glow: string, size: number) {
    this.circle(x, z, size, { ...CIRCLES.hostile, color: glow, accent: "#FFFFFF" }, 0.45, 0.5, 0.5, -1.2);
  }

  /** Ground layer (circles, shockwaves): draw before the bodies. */
  drawGround(ctx: CanvasRenderingContext2D, X: (x: number) => number, Y: (z: number) => number, ppm: number, now: number) {
    for (let i = this.circles.length - 1; i >= 0; i--) {
      const c = this.circles[i]!;
      const age = (now - c.born) / 1000;
      if (age > c.formIn + c.hold + c.fadeOut) {
        this.circles.splice(i, 1);
        continue;
      }
      const form = Math.min(1, age / c.formIn);
      const fade = age < c.formIn + c.hold ? 1 : 1 - (age - c.formIn - c.hold) / c.fadeOut;
      const grow = 0.55 + 0.45 * (1 - (1 - form) ** 3);
      drawCircle2D(ctx, X(c.x), Y(c.z), (c.size / 2) * ppm * grow, c.style, age * c.spin, form, Math.max(0, fade));
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]!;
      const k = (now - r.born) / 1000 / r.life;
      if (k >= 1) {
        this.rings.splice(i, 1);
        continue;
      }
      const e = 1 - (1 - k) ** 3;
      ctx.strokeStyle = `rgba(${rgb(r.color)},${(1 - k) * (1 - k)})`;
      ctx.lineWidth = Math.max(1.5, ppm * 0.12 * (1 - k));
      ctx.beginPath();
      ctx.arc(X(r.x), Y(r.z), Math.max(1, r.radius * ppm * (0.15 + 0.85 * e)), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  /** Air layer (sparks, flashes): draw after the bodies. */
  drawAir(ctx: CanvasRenderingContext2D, X: (x: number) => number, Y: (z: number) => number, ppm: number, now: number, dt: number) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]!;
      const k = (now - f.born) / 1000 / f.life;
      if (k >= 1) {
        this.flashes.splice(i, 1);
        continue;
      }
      const rad = f.radius * ppm * (0.6 + k * 0.8);
      const g = ctx.createRadialGradient(X(f.x), Y(f.z), 0, X(f.x), Y(f.z), rad);
      g.addColorStop(0, `rgba(255,255,255,${0.9 * (1 - k)})`);
      g.addColorStop(0.3, `rgba(${rgb(f.color)},${0.6 * (1 - k)})`);
      g.addColorStop(1, `rgba(${rgb(f.color)},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(X(f.x), Y(f.z), rad, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i]!;
      s.age += dt;
      if (s.age >= s.life) {
        this.sparks.splice(i, 1);
        continue;
      }
      const drag = Math.max(0, 1 - 2 * dt);
      s.vx *= drag;
      s.vz *= drag;
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      const k = s.age / s.life;
      ctx.fillStyle = `rgba(${rgb(s.color)},${1 - k * k})`;
      ctx.beginPath();
      ctx.arc(X(s.x), Y(s.z), Math.max(1, s.size * (1 - k * 0.5)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
