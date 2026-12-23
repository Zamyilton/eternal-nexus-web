"use client";

import { useEffect, useRef } from "react";
import {
  CROUCH_SPEED,
  ELEMENTS,
  MONSTER_FX,
  DODGE,
  DUEL,
  EMOTES,
  SPRINT_SPEED,
  WALK_SPEED,
  dodgeKindOf,
  isEmoteId,
  arenaFor,
  arenaWalkable,
  bandOf,
  monsterDef,
  parseGearLook,
  RARITY,
  REACTION_LABEL,
  type ClassId,
  type CombatEvent,
  type PanelState,
  type Rarity,
} from "@eternal-nexus/shared";
import type { TerraConnection } from "@/lib/terra";
import { getControlPrefs } from "@/lib/controlPrefs";
import { addTypingCheck, held, installInput, onPress, releaseAll } from "@/lib/input";
import type { Controls } from "../play/controls";
import { isActive, runCombatFrame, type CombatInput } from "./combatInput";
import { architectGlyphs, drawGlyphs } from "./glyphs";
import { Fx2D, drawCircle2D } from "../fx/fx2d";
import { CIRCLES } from "../fx/spells";
import { playSpell } from "@/lib/sound";
import { BUFF_COLOR, DASH_COLOR, STRIKE_COLOR, TURRET_LOOK, WALL_COLOR } from "./pathLooks";

// Terra for devices that can't run the 3D scene: the same fight, seen from
// above on a 2D canvas. Same server, same rules, same controls (the player's
// move keys or the joystick, click/tap or the Attack button to fight, the
// dodge roll, crouching). North is up. No jumping here, so orbs have to be
// walked around. Emotes show as a word under the name ("waves", "sits").

/** How an emote reads in 2D, under the Legend's name. */
const EMOTE_WORDS: Record<string, string> = {
  wave: "waves",
  cheer: "cheers",
  salute: "salutes",
  bow: "bows",
  beckon: "beckons",
  taunt: "taunts",
  sit: "sits",
  lie: "lies down",
  pushUps: "does push-ups",
  sitUps: "does sit-ups",
};

const SHOT_COLORS: Record<string, string> = {
  orb: "#E5484D",
  ring: "#B07CFF",
  spiral: "#FF5FA2",
  bolt: "#FFD27A",
  pulse: "#C9B8FF",
  quake: "#C8A070",
};

const PLAYER_SHOT_COLORS: Record<string, string> = {
  "staff-bolt": "#C9B6FF",
  "mana-bolt": "#A98BFF",
  "crossbow-bolt": "#E8C46A",
  "lucky-shot": "#FF8A3D",
  fireball: "#FF8A3D",
  "frost-bolt": "#8FD8FF",
  "lightning-bolt": "#FFE27A",
  "turret-bolt": "#E8C46A",
  "aimed-shot": "#EAF7EE",
  "piercing-arrow": "#BFF5D8",
  "death-mark": "#E5484D",
};

/** Lasting spell areas, from above. */
const FIELD_2D: Record<string, { fill: string; edge: string }> = {
  inferno: { fill: "rgba(255,138,61,0.28)", edge: "#FF8A3D" },
  blizzard: { fill: "rgba(143,216,255,0.22)", edge: "#EAF8FF" },
  thunderstorm: { fill: "rgba(40,36,60,0.45)", edge: "#FFE27A" },
  caltrops: { fill: "rgba(156,142,122,0.25)", edge: "#E8C46A" },
  smoke: { fill: "rgba(123,116,134,0.55)", edge: "#B9B2C4" },
  volley: { fill: "rgba(127,179,148,0.2)", edge: "#F4FFF6" },
  blades: { fill: "rgba(232,196,106,0.18)", edge: "#FFF3D6" },
  tempest: { fill: "rgba(169,139,255,0.25)", edge: "#EDE6FF" },
  contraband: { fill: "rgba(94,107,74,0.5)", edge: "#B5C27A" },
  curse: { fill: "rgba(90,42,74,0.45)", edge: "#E5484D" },
};

const GLYPHS = architectGlyphs(7);

/** "#RRGGBB" → "r,g,b" for rgba(). */
const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
};

const RANK: Record<Rarity, number> = { common: 0, rare: 1, elite: 2, legendary: 3 };

/** A buff's aura around a Legend: a pulsing ring of its colour. */
function drawBuff(ctx: CanvasRenderingContext2D, x: number, y: number, ppm: number, look: string, now: number) {
  ctx.strokeStyle = `rgba(${rgb(BUFF_COLOR[look] ?? "#E8C46A")},${0.55 + Math.sin(now / 160) * 0.25})`;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(x, y, 0.62 * ppm + Math.sin(now / 200) * 2, 0, Math.PI * 2);
  ctx.stroke();
}

/** The small glowing stats panel a Legend holds up while checking their stats (bars only: unreadable). */
function drawStatsCard(ctx: CanvasRenderingContext2D, x: number, y: number, shared: boolean, now: number) {
  const edge = shared ? "#7CF2B0" : "#E8C46A";
  const bob = Math.sin(now / 350) * 1.5;
  ctx.save();
  ctx.shadowColor = edge;
  ctx.shadowBlur = 10;
  ctx.fillStyle = "rgba(26,20,48,0.9)";
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x - 2, y - 20 + bob, 15, 19, 3);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = edge;
  for (let i = 0; i < 4; i++) ctx.fillRect(x + 1, y - 16 + bob + i * 4, 5 + ((i * 3) % 6), 1.5);
  ctx.restore();
}

/** The level-up light: a golden circle and rising rays for a couple of seconds. */
function drawLevelUp(ctx: CanvasRenderingContext2D, x: number, y: number, ppm: number, at: number | undefined, now: number) {
  if (!at) return;
  const t = (now - at) / 1000;
  if (t < 0 || t > 2.4) return;
  const k = Math.min(1, t / 0.25) * Math.min(1, (2.4 - t) / 0.8);
  drawCircle2D(
    ctx,
    x,
    y,
    1.2 * ppm,
    { color: "#E8C46A", accent: "#FFF3D6", points: 8, step: 3, runes: 24, spin: 2.5 },
    now / 400,
    Math.min(1, t / 0.6),
    k,
  );
  ctx.save();
  ctx.globalAlpha = 0.35 * k;
  const g = ctx.createLinearGradient(x, y, x, y - 3 * ppm);
  g.addColorStop(0, "rgba(232,196,106,0.9)");
  g.addColorStop(1, "rgba(232,196,106,0)");
  ctx.fillStyle = g;
  ctx.fillRect(x - 0.6 * ppm, y - 3 * ppm - t * ppm, 1.2 * ppm, 3 * ppm);
  ctx.restore();
}

interface Float {
  text: string;
  x: number;
  z: number;
  born: number;
  color: string;
}

/** Open ground for the 2D view (the wilds). */
export interface OpenGround {
  halfW: number;
  halfD: number;
  walkable: (x: number, z: number) => boolean;
  floor2d: string;
  /** Hazard colour ("r,g,b" source, a hex). */
  torch: string;
  /** Draws the ground in view: trees, the trail, gates, fire. */
  drawGround: (ctx: CanvasRenderingContext2D, X: (x: number) => number, Y: (z: number) => number, ppm: number, view: { x0: number; x1: number; z0: number; z1: number }, now: number) => void;
  /** Draws over everything (the dragon's shadow). */
  drawOver?: (ctx: CanvasRenderingContext2D, X: (x: number) => number, Y: (z: number) => number, ppm: number, now: number) => void;
  /** A line above another Legend's name (a bounty, a protection), in red when `danger`. */
  tagOf?: (id: string) => { text: string; danger: boolean } | null;
}

export function Dungeon2D({
  conn,
  classId,
  controls,
  input,
  onLoaded,
  onSkillError,
  onHurt,
  statsPanel = 0,
  speedMult = 1,
  open,
}: {
  /** The wilds: open ground that scrolls with the Legend (instead of a hall fitted to the screen). */
  open?: OpenGround;
  conn: TerraConnection;
  classId: ClassId;
  controls: Controls;
  input: CombatInput;
  onLoaded: () => void;
  onSkillError: (message: string) => void;
  onHurt: () => void;
  /** This Legend's stats panel is open (1) or open and shared (2): the small glowing panel shows above them. */
  statsPanel?: PanelState;
  /** Agility's speed bonus. */
  speedMult?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const panelRef = useRef(statsPanel);
  panelRef.current = statsPanel;
  const speedRef = useRef(speedMult);
  speedRef.current = speedMult;
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    // North is up the screen, as if the camera looked straight down from the south.
    controls.camera.yaw = 0;
    onLoaded();
  }, [onLoaded, controls]);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const pos = { x: 0, z: 0, rotY: Math.PI };
    /** A roll under way, and this Legend's emote (shown under their name). */
    let roll: { dir: number; start: number } | null = null;
    let myEmote: { id: string; until: number; seq: number } | null = null;
    /** Others' rolls (a streak behind them for a moment). */
    const rolls = new Map<string, number>();
    let placedFloor = 0;
    let view = { ppm: 20, ox: 0, oy: 0 };
    const floats: Float[] = [];
    /** Chain Lightning arcs and Stone Spikes, for a moment. */
    const arcs: Array<{ points: Array<[number, number]>; born: number }> = [];
    let spikes: Array<{ x: number; z: number; at: number }> = [];
    const lastDescendAt = { current: 0 };
    let shake = 0;
    let hurtAt = -Infinity;
    const fx = new Fx2D();
    /** When each Legend last levelled up (the 2D level-up light). */
    const levelUps = new Map<string, number>();
    /** Monsters seen so far (a new one rising gets a summoning circle). */
    const seenMonsters = new Set<string>();
    let raf = 0;
    let last = performance.now();
    let crouchedNow = false;

    conn.onTeleport = (spot) => {
      pos.x = spot.x;
      pos.z = spot.z;
    };
    const onFx = (events: CombatEvent[]) => {
      const mine = conn.welcome?.playerId;
      for (const e of events) {
        if (e.t === "dmg") {
          floats.push({
            text: e.crit ? `${e.amount}!` : String(e.amount),
            x: e.x,
            z: e.z,
            born: performance.now(),
            color: e.player ? "#E5484D" : e.crit ? "#FF8A3D" : "#EDE6D6",
          });
          fx.impact(e.x, e.z, e.crit, e.player ? "#E5484D" : e.el ? ELEMENTS[e.el].color : e.crit ? "#E8C46A" : "#FFF3D6");
          if (e.resist) floats.push({ text: "Resisted", x: e.x, z: e.z - 0.5, born: performance.now(), color: "#7CF2B0" });
          if (e.id === mine) {
            hurtAt = performance.now();
            onHurt();
          }
        } else if (e.t === "loot" && e.id === mine) {
          floats.push({ text: `+${e.amount} ◈`, x: e.x, z: e.z, born: performance.now(), color: "#E8C46A" });
          fx.burst(e.x, e.z, "#E8C46A", e.bonus ? 24 : 8, 2.5, 0.6);
        } else if (e.t === "shake") shake = Math.min(20, shake + e.amount);
        else if (e.t === "swing" && e.id !== mine) {
          const l = conn.state?.legends.get(e.id);
          if (l) fx.cast(e.attack, l.x, l.z, l.rotY);
        } else if (e.t === "death") {
          const m = conn.state?.monsters.get(e.id);
          const def = m ? monsterDef(m.kind) : null;
          fx.death(e.x, e.z, def?.look.glow ?? "#C9B6FF", def?.ai === "boss");
        } else if (e.t === "block") {
          fx.flash(e.x, e.z, 1, "#E8C46A");
          fx.ring(e.x, e.z, 0.9, "#E8C46A", 0.25);
        } else if (e.t === "roll" && e.id !== mine) {
          rolls.set(e.id, performance.now());
          const l = conn.state?.legends.get(e.id);
          if (l) fx.burst(l.x, l.z, "#C8B89A", 10, 1.6, 0.4);
        } else if (e.t === "dodge") {
          floats.push({ text: "Dodged", x: e.x, z: e.z, born: performance.now(), color: "#7CF2B0" });
          fx.burst(e.x, e.z, "#C8B89A", 8, 1.6, 0.4);
        } else if (e.t === "drop") {
          const best = e.items.reduce<Rarity | null>((c, i) => (i.rarity && (!c || RANK[i.rarity] > RANK[c]) ? i.rarity : c), null);
          const color = best ? RARITY[best].color : "#E8C46A";
          fx.burst(e.x, e.z, color, best ? 20 : 8, 1.4, 0.9);
          if (best && best !== "common") fx.ring(e.x, e.z, 1.3, color, 0.6);
          if (e.id === mine)
            e.items.forEach((i, n) =>
              floats.push({
                text: `${i.count > 1 ? `${i.count} × ` : ""}${i.name}`,
                x: e.x,
                z: e.z - n * 0.6,
                born: performance.now() + n * 120,
                color,
              }),
            );
        } else if (e.t === "levelup") {
          levelUps.set(e.id, performance.now());
          const l = conn.state?.legends.get(e.id);
          const at = e.id === mine ? pos : l;
          if (at) {
            fx.ring(at.x, at.z, 2.4, "#E8C46A", 0.9);
            fx.burst(at.x, at.z, "#E8C46A", 36, 2.2, 1.2);
          }
        } else if (e.t === "nullify") {
          // The wilds: a blow on a protected Legend, or a friend.
          floats.push({ text: "Nullified", x: e.x, z: e.z, born: performance.now(), color: "#A98BFF" });
          fx.ring(e.x, e.z, 1.1, "#A98BFF", 0.35);
        } else if (e.t === "pickup") {
          fx.burst(e.x, e.z, "#E8C46A", 20, 2, 0.8);
          if (e.id === mine) floats.push({ text: `+${e.nexium} ◈`, x: e.x, z: e.z, born: performance.now(), color: "#E8C46A" });
        } else if (e.t === "breath") {
          // The dragon's fire: a gout of flame along its cone.
          for (let i = 1; i <= 8; i++) {
            const d = (i / 8) * e.len;
            const spread = Math.tan(e.arc / 2) * d;
            fx.flash(e.x + Math.sin(e.angle) * d, e.z + Math.cos(e.angle) * d, Math.max(1, spread), "#FF8A3D", 0.5);
          }
          shake += 6;
        } else if (e.t === "heal") {
          const l = e.id === mine ? pos : conn.state?.legends.get(e.id);
          if (l && (e.id === mine || e.by)) {
            floats.push({ text: `+${e.amount}`, x: l.x, z: l.z, born: performance.now(), color: "#7CF2B0" });
            fx.burst(l.x, l.z, "#7CF2B0", 12, 1.2, 0.8);
          }
        } else if (e.t === "chain") {
          arcs.push({ points: e.points, born: performance.now() });
          e.points.slice(1).forEach(([x, z]) => fx.flash(x, z, 0.9, ELEMENTS.lightning.color));
          playSpell("lightning");
        } else if (e.t === "spikes" && e.look && e.look !== "spikes") {
          // Sky-Splitter's cut, Astral Beam's light: flashes racing down the line.
          const color = STRIKE_COLOR[e.look] ?? "#FFF3D6";
          const n = Math.max(4, Math.round(e.len / 1.2));
          for (let i = 0; i <= n; i++) {
            const d = (i / n) * e.len;
            const x = e.x + Math.sin(e.angle) * d;
            const z = e.z + Math.cos(e.angle) * d;
            window.setTimeout(() => fx.flash(x, z, e.width * 0.8, color, 0.22), 200 + i * 18);
          }
          window.setTimeout(() => playSpell(e.look === "beam" ? "light" : "steel"), 200);
        } else if (e.t === "buff") {
          const color = BUFF_COLOR[e.look] ?? "#E8C46A";
          const at = e.id === mine ? pos : conn.state?.legends.get(e.id);
          if (at) {
            fx.ring(at.x, at.z, 1.6, color, 0.6);
            fx.burst(at.x, at.z, color, 16, 2, 0.6);
          }
        } else if (e.t === "dash") {
          const color = DASH_COLOR[e.look] ?? "#E8C46A";
          const d = Math.hypot(e.x1 - e.x0, e.z1 - e.z0);
          const n = Math.max(3, Math.round(d / 0.6));
          for (let i = 0; i <= n; i++) fx.mote(e.x0 + ((e.x1 - e.x0) * i) / n, e.z0 + ((e.z1 - e.z0) * i) / n, color, 4);
          fx.flash(e.x1, e.z1, 0.9, color);
          playSpell(e.look === "lunge" ? "steel" : "light", 0.6);
        } else if (e.t === "spikes") {
          const n = Math.max(3, Math.round(e.len / 0.7));
          for (let i = 0; i < n; i++) {
            const d = (i + 0.7) * (e.len / n);
            spikes.push({ x: e.x + Math.sin(e.angle) * d, z: e.z + Math.cos(e.angle) * d, at: performance.now() + 300 + i * 25 });
          }
          window.setTimeout(() => playSpell("earth"), 300);
        } else if (e.t === "stagger") {
          floats.push({ text: "Staggered", x: e.x, z: e.z, born: performance.now(), color: "#E8C46A" });
          fx.burst(e.x, e.z, "#E8C46A", 12, 2, 0.5);
        } else if (e.t === "react") {
          // Elements met (magic.ts REACTIONS): the label and a burst in the element's colour.
          const col = ELEMENTS[e.el].color;
          floats.push({ text: REACTION_LABEL[e.kind], x: e.x, z: e.z - 0.6, born: performance.now(), color: col });
          fx.flash(e.x, e.z, 1.4, col);
          fx.ring(e.x, e.z, e.kind === "spread" ? 3.5 : 1.8, col, 0.45);
          fx.burst(e.x, e.z, col, 22, 4, 0.5);
          e.points?.slice(1).forEach(([x, z]) => fx.burst(x, z, col, 8, 3, 0.3));
        } else if (e.t === "push" && e.id === mine) {
          controls.push = { dx: e.dx, dz: e.dz, at: performance.now() };
        } else if (e.t === "parry") {
          floats.push({ text: "Parry!", x: e.x, z: e.z, born: performance.now(), color: "#E8C46A" });
          fx.flash(e.x, e.z, 1.2, "#FFF3D6");
          fx.burst(e.x, e.z, "#E8C46A", 14, 4, 0.3);
          playSpell("steel");
        } else if (e.t === "burst") {
          const c = e.el ? ELEMENTS[e.el] : null;
          fx.ring(e.x, e.z, e.r, c?.color ?? "#E8C46A", 0.4);
          fx.burst(e.x, e.z, c?.color ?? "#E8C46A", 18, e.r * 2.5, 0.45);
          if (e.el) playSpell(e.el, 0.7);
        } else if (e.t === "banked" && e.id === mine) {
          fx.ring(pos.x, pos.z, 3, "#E8C46A", 0.6);
          fx.burst(pos.x, pos.z, "#E8C46A", 30, 2.5, 1);
        }
      }
      if (floats.length > 40) floats.splice(0, floats.length - 40);
    };
    conn.fxListeners.add(onFx);

    // The player's keys (lib/input.ts): held ones are read each frame; these are the presses.
    installInput();
    const offTyping = addTypingCheck(() => controls.typing);
    const offPress = onPress((action) => {
      const prefs = getControlPrefs();
      if (action === "dodge") controls.dodgeQueuedAt = performance.now();
      else if (action === "sprint" && prefs.sprintMode === "toggle") controls.sprintToggle = !controls.sprintToggle;
      else if (action === "crouch" && prefs.crouchMode === "toggle") controls.crouchToggle = !controls.crouchToggle;
    });
    const click = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      const x = (e.clientX - r.left - view.ox) / view.ppm;
      const z = (e.clientY - r.top - view.oy) / view.ppm;
      input.clickAim = { x, z, at: performance.now() };
      input.attackQueuedAt = performance.now();
    };
    cv.addEventListener("pointerdown", click);

    const frame = () => {
      raf = requestAnimationFrame(frame);
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const st = conn.state;
      const me = conn.me;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#0E0B1A";
      ctx.fillRect(0, 0, w, h);
      const ground = openRef.current;
      if (!st || !me || (!st.floor && !ground)) return;
      const arena = arenaFor(Math.max(1, st.floor));
      const bounds = ground ?? arena;
      const walk = (x: number, z: number) => (ground ? ground.walkable(x, z) : arenaWalkable(arena, x, z, 0.4));
      if (placedFloor !== (st.floor || -1)) {
        placedFloor = st.floor || -1;
        pos.x = me.x;
        pos.z = me.z;
      }

      /* Move (north is up the screen). */
      if (controls.typing) releaseAll();
      const em = controls.emote;
      if (em && em.seq !== myEmote?.seq) {
        const def = EMOTES[em.id];
        myEmote = { id: em.id, seq: em.seq, until: def.kind === "hold" ? Infinity : now + def.seconds * 1000 };
      }
      if (myEmote && now > myEmote.until) myEmote = null;
      if (me.alive && !controls.typing) {
        const prefs = getControlPrefs();
        let ix = (held("right") ? 1 : 0) - (held("left") ? 1 : 0);
        let iz = (held("back") ? 1 : 0) - (held("forward") ? 1 : 0);
        let amount = ix || iz ? 1 : 0;
        if (!amount) {
          ix = controls.stick.x;
          iz = -controls.stick.y;
          amount = Math.min(1, Math.hypot(ix, iz));
        }
        const sprint = (prefs.sprintMode === "hold" && held("sprint")) || controls.sprintToggle;
        const crouch = !sprint && (prefs.crouchMode === "hold" ? held("crouch") : controls.crouchToggle);
        // The dodge roll: the way they're heading (or facing), a quick burst, a short cooldown.
        if (controls.standQueued) {
          controls.standQueued = false;
          myEmote = null;
          controls.emote = null;
        }
        if (!roll && now - controls.dodgeQueuedAt < 150 && now >= controls.dodgeReadyAt) {
          controls.dodgeQueuedAt = -Infinity;
          const dir = amount > 0.05 ? Math.atan2(ix, iz) : pos.rotY;
          const kind = dodgeKindOf(pos.rotY, dir);
          roll = { dir, start: now };
          controls.dodgeReadyAt = now + DODGE.cooldown * 1000;
          controls.crouchToggle = false;
          conn.dodge(dir, kind);
          fx.burst(pos.x, pos.z, "#C8B89A", 10, 1.6, 0.4);
        }
        if (roll && (now - roll.start) / 1000 >= DODGE.seconds) roll = null;
        if (roll || amount > 0.05) {
          myEmote = null;
          controls.emote = null;
          const t = roll ? (now - roll.start) / 1000 : 0;
          const dirX = roll ? Math.sin(roll.dir) : ix / Math.hypot(ix, iz);
          const dirZ = roll ? Math.cos(roll.dir) : iz / Math.hypot(ix, iz);
          const speed = roll
            ? (DODGE.distance / DODGE.seconds) * 2 * (1 - t / DODGE.seconds)
            : (crouch ? CROUCH_SPEED : sprint ? SPRINT_SPEED : WALK_SPEED) * speedRef.current * amount;
          const step = speed * dt;
          const nx = pos.x + dirX * step;
          const nz = pos.z + dirZ * step;
          if (walk(nx, nz)) {
            pos.x = nx;
            pos.z = nz;
          } else if (walk(nx, pos.z)) pos.x = nx;
          else if (walk(pos.x, nz)) pos.z = nz;
          if (!roll) pos.rotY = Math.atan2(ix, iz);
          conn.sendMove({ x: pos.x, z: pos.z, y: 0, rotY: pos.rotY, gait: roll || sprint ? 2 : 1, air: false, crouch: crouch && !roll });
        } else conn.sendMove({ x: pos.x, z: pos.z, y: 0, rotY: pos.rotY, gait: 0, air: false, crouch });
        crouchedNow = crouch && !roll;
        // Shoved by another Legend's blow: a quick slide the server allowed for.
        const shove = controls.push;
        if (shove) {
          const t = (now - shove.at) / 1000;
          if (t >= 0.25) controls.push = null;
          else {
            const k = (2 * (1 - t / 0.25) * dt) / 0.25;
            const nx = pos.x + shove.dx * k;
            const nz = pos.z + shove.dz * k;
            if (walk(nx, nz)) {
              pos.x = nx;
              pos.z = nz;
            }
          }
        }
      }
      runCombatFrame({
        conn,
        classId,
        input,
        pos,
        face: (aim) => (pos.rotY = aim),
        onAction: (_kind, aim, _melee, attackId) => {
          fx.cast(attackId, pos.x, pos.z, aim);
          fx.sound(attackId);
        },
        onSkillError,
        lastDescendAt,
      });

      /* Fit the hall to the screen. */
      const margin = 1.2;
      // Open ground scrolls with the Legend at a readable scale; a hall fits the screen.
      const ppm = ground
        ? Math.max(14, Math.min(34, Math.min(w, h) / 24))
        : Math.min(w / (arena.halfW * 2 + margin * 2), h / (arena.halfD * 2 + margin * 2));
      shake *= Math.exp(-dt * 8);
      const jx = shake > 0.3 ? (Math.random() - 0.5) * shake * 0.6 : 0;
      const jy = shake > 0.3 ? (Math.random() - 0.5) * shake * 0.6 : 0;
      // Portrait phones: a little above centre, clear of the thumb buttons.
      view = ground
        ? { ppm, ox: w / 2 - pos.x * ppm + jx, oy: (h < w ? h / 2 : h * 0.42) - pos.z * ppm + jy }
        : { ppm, ox: w / 2 + jx, oy: (h < w ? h / 2 : Math.max(h * 0.4, (arena.halfD + margin) * ppm + 120)) + jy };
      const X = (x: number) => view.ox + x * ppm;
      const Y = (z: number) => view.oy + z * ppm;

      // Floor and walls, in the colours of this stretch of the dungeon (or the wilds' ground).
      const theme = ground ? { floor2d: ground.floor2d, torch: ground.torch } : bandOf(st.floor).theme;
      if (ground) {
        ctx.fillStyle = ground.floor2d;
        ctx.fillRect(0, 0, w, h);
        ground.drawGround(ctx, X, Y, ppm, { x0: (0 - view.ox) / ppm, x1: (w - view.ox) / ppm, z0: (0 - view.oy) / ppm, z1: (h - view.oy) / ppm }, now);
      } else {
      ctx.fillStyle = theme.floor2d;
      ctx.fillRect(X(-arena.halfW), Y(-arena.halfD), arena.halfW * 2 * ppm, arena.halfD * 2 * ppm);
      ctx.strokeStyle = "rgba(237,230,214,0.06)";
      ctx.lineWidth = 1;
      for (const t of arena.tiles) ctx.strokeRect(X(t.x - 1.36), Y(t.z - 1.36), 2.72 * ppm, 2.72 * ppm);
      ctx.strokeStyle = "#4A3D70";
      ctx.lineWidth = Math.max(4, ppm * 0.6);
      ctx.strokeRect(X(-arena.halfW), Y(-arena.halfD), arena.halfW * 2 * ppm, arena.halfD * 2 * ppm);
      if (arena.sealedDoor) {
        // Floor 100: the sealed door, with the Architect's script (placeholder glyphs) across it.
        const d = arena.sealedDoor;
        ctx.fillStyle = "#2A2240";
        ctx.fillRect(X(d.x - d.w / 2), Y(-arena.halfD) - ppm * 0.9, d.w * ppm, ppm * 0.9);
        ctx.strokeStyle = "#E8C46A";
        ctx.lineWidth = 2;
        ctx.strokeRect(X(d.x - d.w / 2), Y(-arena.halfD) - ppm * 0.9, d.w * ppm, ppm * 0.9);
        ctx.strokeStyle = `rgba(232,196,106,${0.55 + Math.sin(now / 700) * 0.2})`;
        ctx.lineWidth = 1.5;
        drawGlyphs(ctx, GLYPHS, X(d.x), Y(-arena.halfD) - ppm * 0.45, ppm * 0.5);
      } else {
        // The door north.
        ctx.fillStyle = st.exitOpen ? "#E8C46A" : "#3A2A66";
        ctx.fillRect(X(arena.exit.x - 0.9), Y(arena.exit.z) - ppm * 0.45, 1.8 * ppm, ppm * 0.6);
      }
      // Spike tiles (they spring on a timer: watch for their warning circles).
      for (const sp of arena.spikes) {
        ctx.fillStyle = "rgba(14,11,26,0.45)";
        ctx.fillRect(X(sp.x - sp.r), Y(sp.z - sp.r), sp.r * 2 * ppm, sp.r * 2 * ppm);
        ctx.fillStyle = "rgba(237,230,214,0.35)";
        for (let i = -1; i <= 1; i++)
          for (let j = -1; j <= 1; j++) {
            ctx.beginPath();
            ctx.arc(X(sp.x + i * sp.r * 0.55), Y(sp.z + j * sp.r * 0.55), Math.max(1.2, ppm * 0.08), 0, Math.PI * 2);
            ctx.fill();
          }
      }
      // Pillars, clutter and half-walls.
      ctx.fillStyle = "#3B3152";
      for (const s of arena.solids) {
        ctx.beginPath();
        ctx.arc(X(s.x), Y(s.z), s.r * ppm, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const b of arena.boxes) ctx.fillRect(X(b.x - b.hw), Y(b.z - b.hd), b.hw * 2 * ppm, b.hd * 2 * ppm);
      }

      // Telegraphs and hazards (same shapes as the server's sim.ts).
      const hazardCol = rgb(theme.torch);
      // The whole floor is about to be hit: tint it first, then show the safe circles on top.
      st.marks.forEach((k) => {
        if (k.shape !== "room") return;
        const p = 1 - k.left / Math.max(0.05, k.duration);
        ctx.fillStyle = `rgba(229,72,77,${0.06 + p * 0.22})`;
        ctx.fillRect(X(-bounds.halfW), Y(-bounds.halfD), bounds.halfW * 2 * ppm, bounds.halfD * 2 * ppm);
      });
      st.marks.forEach((k) => {
        const p = k.hazard ? 0.6 : 1 - k.left / Math.max(0.05, k.duration);
        const col = k.hazard ? hazardCol : k.heavy ? "229,72,77" : "255,138,61";
        ctx.lineWidth = 2;
        switch (k.shape) {
          case "room":
            return;
          case "safe":
            ctx.fillStyle = `rgba(124,242,176,${0.2 + Math.sin(now / 200) * 0.08})`;
            ctx.strokeStyle = "rgba(124,242,176,0.95)";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(X(k.x), Y(k.z), k.r * ppm, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            return;
          case "circle":
            ctx.fillStyle = `rgba(${col},${k.hazard ? 0.3 + Math.sin(now / 180) * 0.08 : 0.12 + p * 0.25})`;
            ctx.beginPath();
            ctx.arc(X(k.x), Y(k.z), k.r * ppm, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = `rgba(${col},0.9)`;
            ctx.stroke();
            return;
          case "ring":
            ctx.fillStyle = `rgba(${col},${0.12 + p * 0.25})`;
            ctx.beginPath();
            ctx.arc(X(k.x), Y(k.z), k.r * ppm, 0, Math.PI * 2);
            ctx.arc(X(k.x), Y(k.z), k.inner * ppm, 0, Math.PI * 2, true);
            ctx.fill("evenodd");
            ctx.strokeStyle = `rgba(${col},0.9)`;
            ctx.beginPath();
            ctx.arc(X(k.x), Y(k.z), k.inner * ppm, 0, Math.PI * 2);
            ctx.stroke();
            return;
          case "cone": {
            // The sim's angle 0 points south (+z, down the screen).
            const mid = Math.PI / 2 - k.angle;
            ctx.fillStyle = `rgba(${col},${0.12 + p * 0.25})`;
            ctx.beginPath();
            ctx.moveTo(X(k.x), Y(k.z));
            ctx.arc(X(k.x), Y(k.z), k.r * ppm, mid - k.arc / 2, mid + k.arc / 2);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = `rgba(${col},0.9)`;
            ctx.stroke();
            return;
          }
          default: {
            ctx.save();
            ctx.translate(X(k.x), Y(k.z));
            ctx.rotate(-k.angle);
            ctx.fillStyle = k.hazard ? `rgba(${col},0.55)` : `rgba(${col},${0.15 + p * 0.25})`;
            ctx.fillRect((-k.width / 2) * ppm, 0, k.width * ppm, k.len * ppm);
            if (k.hazard) {
              ctx.fillStyle = "rgba(255,243,214,0.7)";
              ctx.fillRect((-k.width / 5) * ppm, 0, (k.width / 2.5) * ppm, k.len * ppm);
            }
            ctx.restore();
          }
        }
      });
      // Traps: small green circles, waiting.
      st.traps.forEach((t) => drawCircle2D(ctx, X(t.x), Y(t.z), t.r * ppm, CIRCLES.trap, now / 700, 1, 0.75 + Math.sin(now / 250) * 0.15));
      // Lasting spell areas, Terraform's walls and Clockwork Turrets.
      st.fields?.forEach((f) => {
        const look = FIELD_2D[f.look] ?? FIELD_2D.caltrops!;
        ctx.globalAlpha = Math.min(1, f.left / 0.6);
        ctx.fillStyle = look.fill;
        ctx.strokeStyle = look.edge;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 5]);
        ctx.lineDashOffset = -now / 60;
        ctx.beginPath();
        ctx.arc(X(f.x), Y(f.z), f.r * ppm, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        if (Math.random() < 0.5) {
          const a = Math.random() * Math.PI * 2;
          const r = Math.sqrt(Math.random()) * f.r;
          fx.mote(f.x + Math.cos(a) * r, f.z + Math.sin(a) * r, look.edge, f.look === "smoke" ? 6 : 2.5);
        }
        if (f.look === "thunderstorm" && Math.random() < 0.06) {
          const a = Math.random() * Math.PI * 2;
          const r = Math.sqrt(Math.random()) * f.r;
          fx.flash(f.x + Math.cos(a) * r, f.z + Math.sin(a) * r, 0.9, ELEMENTS.lightning.color);
        }
        ctx.globalAlpha = 1;
      });
      st.walls?.forEach((w) => {
        ctx.save();
        ctx.translate(X(w.x), Y(w.z));
        // Screen y grows with z (Y), so a world angle turns the other way on screen.
        ctx.rotate(-w.angle);
        ctx.fillStyle = w.look === "wood" ? WALL_COLOR.wood : WALL_COLOR.stone;
        ctx.strokeStyle = "#F2DFC0";
        ctx.lineWidth = 2;
        ctx.fillRect((-w.thick / 2) * ppm, (-w.len / 2) * ppm, w.thick * ppm, w.len * ppm);
        ctx.strokeRect((-w.thick / 2) * ppm, (-w.len / 2) * ppm, w.thick * ppm, w.len * ppm);
        ctx.restore();
      });
      st.turrets?.forEach((tu) => {
        ctx.fillStyle = (tu.look && TURRET_LOOK[tu.look]?.head) || "#B08A3E";
        ctx.strokeStyle = "#3A3940";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(X(tu.x), Y(tu.z), 0.3 * ppm, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(X(tu.x), Y(tu.z));
        ctx.lineTo(X(tu.x + Math.sin(tu.rotY) * 0.55), Y(tu.z + Math.cos(tu.rotY) * 0.55));
        ctx.stroke();
      });
      // Stone Spikes: little stone triangles bursting up along the line.
      spikes = spikes.filter((k) => now - k.at < 1400);
      for (const k of spikes) {
        const age = (now - k.at) / 1000;
        if (age < 0) continue;
        const up = age < 0.12 ? age / 0.12 : age > 1 ? Math.max(0, 1 - (age - 1) / 0.4) : 1;
        const r = 0.35 * ppm * up;
        ctx.fillStyle = "#8C7458";
        ctx.strokeStyle = "#F2DFC0";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(X(k.x), Y(k.z) - r);
        ctx.lineTo(X(k.x) + r * 0.85, Y(k.z) + r * 0.6);
        ctx.lineTo(X(k.x) - r * 0.85, Y(k.z) + r * 0.6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      // Circles and shockwaves on the ground.
      fx.drawGround(ctx, X, Y, ppm, now);
      // Chests.
      st.chests.forEach((c) => {
        ctx.fillStyle = c.opened ? "#6B5A2E" : c.gold ? "#FFD86B" : "#C9963A";
        ctx.fillRect(X(c.x) - ppm * 0.45, Y(c.z) - ppm * 0.32, ppm * 0.9, ppm * 0.64);
      });
      // Monsters (a new one rising from the floor gets a summoning circle).
      st.monsters.forEach((m, id) => {
        if (!seenMonsters.has(id)) {
          seenMonsters.add(id);
          if (m.anim === "spawn") {
            const d = monsterDef(m.kind);
            fx.spawn(m.x, m.z, d.look.glow, Math.max(1.6, d.radius * 3.2));
          }
        }
      });
      st.monsters.forEach((m) => {
        const def = monsterDef(m.kind);
        const r = def.radius * ppm;
        ctx.globalAlpha = m.anim === "dead" ? 0.3 : (isActive(m) ? 1 : 0.55) * Math.max(0.6, def.look.opacity);
        ctx.fillStyle = def.look.tint;
        ctx.strokeStyle = def.look.glow;
        ctx.lineWidth = 2;
        ctx.beginPath();
        if (def.look.body === "crystal") {
          // A boss's anchor: a diamond.
          ctx.moveTo(X(m.x), Y(m.z) - r * 1.3);
          ctx.lineTo(X(m.x) + r, Y(m.z));
          ctx.lineTo(X(m.x), Y(m.z) + r * 1.3);
          ctx.lineTo(X(m.x) - r, Y(m.z));
          ctx.closePath();
        } else ctx.arc(X(m.x), Y(m.z), r * (1 + m.y * 0.15), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (m.shielded) {
          ctx.strokeStyle = `rgba(${rgb(def.look.glow)},${0.6 + Math.sin(now / 150) * 0.3})`;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(X(m.x), Y(m.z), r * 1.5, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.strokeStyle = "#0E0B1A";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(X(m.x), Y(m.z));
        ctx.lineTo(X(m.x + Math.sin(m.rotY) * def.radius), Y(m.z + Math.cos(m.rotY) * def.radius));
        ctx.stroke();
        if (m.hp < m.maxHp && m.anim !== "dead") {
          ctx.fillStyle = "#0E0B1A";
          ctx.fillRect(X(m.x) - r, Y(m.z) - r - 7, r * 2, 4);
          ctx.fillStyle = "#E5484D";
          ctx.fillRect(X(m.x) - r, Y(m.z) - r - 7, r * 2 * Math.max(0, m.hp / m.maxHp), 4);
        }
        drawConditions(ctx, X(m.x), Y(m.z), r, m.fx ?? 0, now);
        ctx.globalAlpha = 1;
      });
      // Duel bubbles (canon: a visible combat bubble): a violet circle between each pair of duellists.
      st.legends.forEach((l, id) => {
        if (!l.duel || id > l.duel) return;
        const o = st.legends.get(l.duel);
        if (!o) return;
        const mine = conn.welcome?.playerId;
        const ax = id === mine ? pos.x : l.x;
        const az = id === mine ? pos.z : l.z;
        const bx = l.duel === mine ? pos.x : o.x;
        const bz = l.duel === mine ? pos.z : o.z;
        drawDuelBubble(ctx, X((ax + bx) / 2), Y((az + bz) / 2), DUEL.bubbleRadius * ppm, now);
      });
      // Party Legends.
      const party = new Set((conn.social.state.party?.members ?? []).map((m) => m.name));
      st.legends.forEach((l, id) => {
        if (id === conn.welcome?.playerId) return;
        // Dropped out: a faint ring where they'll come back.
        ctx.globalAlpha = l.away ? 0.3 : 1;
        // A roll leaves a short streak; crouching shows them smaller.
        const rolled = now - (rolls.get(id) ?? -Infinity);
        if (rolled < DODGE.seconds * 1000) {
          ctx.strokeStyle = `rgba(200,184,154,${(1 - rolled / (DODGE.seconds * 1000)) * 0.7})`;
          ctx.lineWidth = 0.6 * ppm;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(X(l.x), Y(l.z));
          ctx.lineTo(X(l.x - Math.sin(l.rotY) * 1.4), Y(l.z - Math.cos(l.rotY) * 1.4));
          ctx.stroke();
          ctx.lineCap = "butt";
        }
        ctx.fillStyle = l.alive ? "#7CF2B0" : "#555";
        ctx.beginPath();
        ctx.arc(X(l.x), Y(l.z), (l.crouch ? 0.34 : 0.45) * ppm, 0, Math.PI * 2);
        ctx.fill();
        if (l.alive) drawCombatWeapon2D(ctx, X(l.x), Y(l.z), l.rotY, Boolean(l.weaponDrawn), l.classId, ppm);
        if (l.buff && l.alive) drawBuff(ctx, X(l.x), Y(l.z), ppm, l.buff, now);
        if (l.alive) drawConditions(ctx, X(l.x), Y(l.z), 0.45 * ppm, l.fx ?? 0, now);
        const look = parseGearLook(l.gear);
        if (look.r && look.r !== "common") {
          ctx.strokeStyle = RARITY[look.r].color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(X(l.x), Y(l.z), 0.45 * ppm + 3, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (l.panel) drawStatsCard(ctx, X(l.x) + 0.45 * ppm, Y(l.z) - 0.45 * ppm - 4, l.panel === 2, now);
        drawLevelUp(ctx, X(l.x), Y(l.z), ppm, levelUps.get(id), now);
        ctx.font = "13px Grenze, serif";
        ctx.textAlign = "center";
        ctx.fillStyle = "#EDE6D6";
        ctx.fillText(`${l.name} · ${l.level ?? 1}`, X(l.x), Y(l.z) - 0.45 * ppm - 6);
        const tag = ground?.tagOf?.(id);
        if (tag) {
          ctx.font = "bold 12px Grenze, serif";
          ctx.fillStyle = tag.danger ? "#E5484D" : "#A98BFF";
          ctx.fillText(tag.text, X(l.x), Y(l.z) - 0.45 * ppm - 21);
        }
        if (isEmoteId(l.emote)) {
          ctx.font = "italic 13px Grenze, serif";
          ctx.fillStyle = "#E8C46A";
          ctx.fillText(EMOTE_WORDS[l.emote] ?? "", X(l.x), Y(l.z) + 0.45 * ppm + 14);
        }
        // Party members: a gold crest above the name (only your party sees it).
        if (party.has(l.name)) {
          const cx = X(l.x);
          const cy = Y(l.z) - 0.45 * ppm - 24 + Math.sin(now / 300) * 2;
          ctx.fillStyle = "#E8C46A";
          ctx.shadowColor = "#E8C46A";
          ctx.shadowBlur = 8;
          ctx.beginPath();
          ctx.moveTo(cx, cy - 6);
          ctx.lineTo(cx + 5, cy);
          ctx.lineTo(cx, cy + 7);
          ctx.lineTo(cx - 5, cy);
          ctx.closePath();
          ctx.fill();
          ctx.shadowBlur = 0;
        }
        ctx.globalAlpha = 1;
      });
      // Me.
      const hurt = now - hurtAt < 150;
      if (roll) {
        ctx.strokeStyle = "rgba(200,184,154,0.6)";
        ctx.lineWidth = 0.6 * ppm;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(X(pos.x), Y(pos.z));
        ctx.lineTo(X(pos.x - Math.sin(roll.dir) * 1.4), Y(pos.z - Math.cos(roll.dir) * 1.4));
        ctx.stroke();
        ctx.lineCap = "butt";
      }
      ctx.fillStyle = !me.alive ? "#555" : hurt ? "#FFFFFF" : "#E8C46A";
      ctx.beginPath();
      ctx.arc(X(pos.x), Y(pos.z), (crouchedNow ? 0.34 : 0.45) * ppm, 0, Math.PI * 2);
      ctx.fill();
      if (me.alive) drawCombatWeapon2D(ctx, X(pos.x), Y(pos.z), pos.rotY, Boolean(me.weaponDrawn), classId, ppm);
      if (me.buff && me.alive) drawBuff(ctx, X(pos.x), Y(pos.z), ppm, me.buff, now);
      if (me.alive) drawConditions(ctx, X(pos.x), Y(pos.z), 0.45 * ppm, me.fx ?? 0, now);
      if (myEmote) {
        ctx.font = "italic 13px Grenze, serif";
        ctx.textAlign = "center";
        ctx.fillStyle = "#E8C46A";
        ctx.fillText(EMOTE_WORDS[myEmote.id] ?? "", X(pos.x), Y(pos.z) + 0.45 * ppm + 14);
      }
      ctx.strokeStyle = "#0E0B1A";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(X(pos.x), Y(pos.z));
      ctx.lineTo(X(pos.x + Math.sin(pos.rotY) * 0.6), Y(pos.z + Math.cos(pos.rotY) * 0.6));
      ctx.stroke();
      if (panelRef.current) drawStatsCard(ctx, X(pos.x) + 0.45 * ppm, Y(pos.z) - 0.45 * ppm - 4, panelRef.current === 2, now);
      drawLevelUp(ctx, X(pos.x), Y(pos.z), ppm, levelUps.get(conn.welcome?.playerId ?? ""), now);
      if (me.guarding) drawCircle2D(ctx, X(pos.x), Y(pos.z), 0.95 * ppm, CIRCLES.guard, now / 500, 1, 0.9);
      if (me.warded) drawCircle2D(ctx, X(pos.x), Y(pos.z), 1.1 * ppm, CIRCLES.ward, -now / 800, 1, 0.9);
      // Shots, each leaving a trail of motes.
      st.shots.forEach((s) => {
        const color = s.hostile ? (SHOT_COLORS[s.kind] ?? "#E5484D") : (PLAYER_SHOT_COLORS[s.kind] ?? "#F2E3B0");
        if (Math.random() < 0.6) fx.mote(s.x, s.z, color, Math.max(1.5, s.radius * ppm * 0.6));
        const r = Math.max(2.5, s.radius * ppm);
        const g = ctx.createRadialGradient(X(s.x), Y(s.z), 0, X(s.x), Y(s.z), r * 2.2);
        g.addColorStop(0, "rgba(255,255,255,0.95)");
        g.addColorStop(0.35, `rgba(${rgb(color)},0.9)`);
        g.addColorStop(1, `rgba(${rgb(color)},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(X(s.x), Y(s.z), r * 2.2, 0, Math.PI * 2);
        ctx.fill();
      });
      // Chain Lightning: jagged arcs, flickering out.
      for (let i = arcs.length - 1; i >= 0; i--) {
        const a = arcs[i]!;
        const t = (now - a.born) / 1000;
        if (t > 0.35) {
          arcs.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = 1 - t / 0.35;
        ctx.strokeStyle = "#FFFFFF";
        ctx.shadowColor = ELEMENTS.lightning.color;
        ctx.shadowBlur = 12;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        a.points.forEach(([x, z], k) => {
          if (k === 0) ctx.moveTo(X(x), Y(z));
          else {
            const [px, pz] = a.points[k - 1]!;
            for (let s = 1; s < 5; s++) {
              const f = s / 5;
              ctx.lineTo(X(px + (x - px) * f) + (Math.random() - 0.5) * 10, Y(pz + (z - pz) * f) + (Math.random() - 0.5) * 10);
            }
            ctx.lineTo(X(x), Y(z));
          }
        });
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
      }
      // Light Orbs: a warm glow over each lit Legend's shoulder.
      st.legends.forEach((l, id) => {
        if (!l.light || !l.alive) return;
        const at = id === conn.welcome?.playerId ? pos : l;
        const ox = X(at.x) + 0.5 * ppm;
        const oy = Y(at.z) - 0.6 * ppm + Math.sin(now / 400) * 2;
        ctx.globalCompositeOperation = "lighter";
        const pool = ctx.createRadialGradient(X(at.x), Y(at.z), 0, X(at.x), Y(at.z), 4.5 * ppm);
        pool.addColorStop(0, "rgba(255,241,184,0.28)");
        pool.addColorStop(1, "rgba(255,241,184,0)");
        ctx.fillStyle = pool;
        ctx.fillRect(X(at.x) - 4.5 * ppm, Y(at.z) - 4.5 * ppm, 9 * ppm, 9 * ppm);
        const orb = ctx.createRadialGradient(ox, oy, 0, ox, oy, 0.35 * ppm);
        orb.addColorStop(0, "rgba(255,255,255,1)");
        orb.addColorStop(0.4, "rgba(255,241,184,0.85)");
        orb.addColorStop(1, "rgba(255,241,184,0)");
        ctx.fillStyle = orb;
        ctx.beginPath();
        ctx.arc(ox, oy, 0.35 * ppm, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = "source-over";
      });
      fx.drawAir(ctx, X, Y, ppm, now, dt);
      // The wilds' extras on top (the dragon's shadow).
      ground?.drawOver?.(ctx, X, Y, ppm, now);
      // Floating numbers.
      ctx.font = "bold 15px Grenze, serif";
      ctx.textAlign = "center";
      for (let i = floats.length - 1; i >= 0; i--) {
        const f = floats[i]!;
        const t = (now - f.born) / 1000;
        if (t > 0.9) {
          floats.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = t > 0.55 ? 1 - (t - 0.55) / 0.35 : 1;
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, X(f.x), Y(f.z) - 14 - t * 30);
      }
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      conn.fxListeners.delete(onFx);
      conn.onTeleport = null;
      offPress();
      offTyping();
      cv.removeEventListener("pointerdown", click);
    };
  }, [conn, classId, controls, input, onSkillError, onHurt]);

  return <canvas ref={canvas} className="terra-2d" aria-label="The dungeon floor, seen from above" />;
}

/** Conditions on a monster or Legend, from above: flames, frost, an ice shell, stars, a root ring, drips, rays, a dark haze (MONSTER_FX bits). */
function drawConditions(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, bits: number, now: number) {
  if (!bits) return;
  if (bits & MONSTER_FX.burning) {
    ctx.strokeStyle = `rgba(255,138,61,${0.6 + Math.sin(now / 80) * 0.3})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, r + 3, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (bits & MONSTER_FX.frozen) {
    ctx.fillStyle = "rgba(191,234,255,0.55)";
    ctx.strokeStyle = "#EAF8FF";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      ctx[k === 0 ? "moveTo" : "lineTo"](x + Math.cos(a) * (r + 5), y + Math.sin(a) * (r + 5));
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (bits & MONSTER_FX.slowed) {
    ctx.strokeStyle = "rgba(143,216,255,0.8)";
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.arc(x, y, r + 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (bits & MONSTER_FX.rooted) {
    ctx.strokeStyle = "#C8A070";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, r + 7, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (bits & MONSTER_FX.soaked) {
    ctx.fillStyle = "rgba(63,169,245,0.85)";
    for (let k = 0; k < 3; k++) {
      const fall = ((now / 500 + k / 3) % 1) * (r + 6);
      ctx.beginPath();
      ctx.arc(x + (k - 1) * r * 0.6, y - r + fall, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (bits & MONSTER_FX.radiant) {
    ctx.strokeStyle = `rgba(255,241,176,${0.55 + Math.sin(now / 120) * 0.35})`;
    ctx.lineWidth = 2;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + now / 900;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * (r + 3), y + Math.sin(a) * (r + 3));
      ctx.lineTo(x + Math.cos(a) * (r + 8), y + Math.sin(a) * (r + 8));
      ctx.stroke();
    }
  }
  if (bits & MONSTER_FX.gloom) {
    ctx.fillStyle = "rgba(122,79,214,0.28)";
    ctx.beginPath();
    ctx.arc(x, y, r + 6 + Math.sin(now / 260) * 2, 0, Math.PI * 2);
    ctx.fill();
  }
  if (bits & (MONSTER_FX.stunned | MONSTER_FX.staggered)) {
    ctx.fillStyle = "#FFE27A";
    for (let k = 0; k < 3; k++) {
      const a = now / 200 + (k * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * (r * 0.8), y - r - 6 + Math.sin(a) * 3, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** A duel's bubble from above: a faint violet disc with a bright, slowly dashed rim. */
export function drawDuelBubble(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, now: number) {
  ctx.fillStyle = "rgba(169,139,255,0.10)";
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(169,139,255,0.85)";
  ctx.lineWidth = 2.5;
  ctx.setLineDash([12, 6]);
  ctx.lineDashOffset = -now / 60;
  ctx.stroke();
  ctx.setLineDash([]);
}

// The top-down fallback has no rigged bones; this marks the actual state
// replicated by the server: drawn in front; put away, a Merchant's gadget
// holsters while a sword or Mage staff appears only in combat.
function drawCombatWeapon2D(
  ctx: CanvasRenderingContext2D, x: number, y: number, rot: number, drawn: boolean, classId: string, ppm: number,
) {
  // Put away, swords and staffs aren't carried (owner's request); only Merchant gadgets holster.
  if (!drawn && (classId === "mage" || classId === "swordsman")) return;
  ctx.save();
  const angle = drawn ? rot : rot + Math.PI * 0.5;
  const reach = drawn ? 0.98 * ppm : 0.5 * ppm;
  const start = drawn ? 0.26 * ppm : 0.15 * ppm;
  const sx = x + Math.sin(angle) * start;
  const sy = y + Math.cos(angle) * start;
  ctx.strokeStyle = classId === "mage" ? "#C8A2FF" : drawn ? "#FFF2B0" : "#A8A5AA";
  ctx.lineWidth = drawn ? 3.7 : 2.8;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + Math.sin(angle) * reach, sy + Math.cos(angle) * reach);
  ctx.stroke();
  if (drawn && classId === "mage") {
    ctx.shadowBlur = 9;
    ctx.shadowColor = "#A98BFF";
    ctx.beginPath();
    ctx.arc(sx + Math.sin(angle) * reach, sy + Math.cos(angle) * reach, 4, 0, Math.PI * 2);
    ctx.fillStyle = "#E0CDFF";
    ctx.fill();
  }
  ctx.restore();
}
