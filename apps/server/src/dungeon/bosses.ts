// Scripts for the floor guardians of floors 20–90 (the floor 10 Warden keeps
// its own brain in sim.ts). Each boss draws from one shared toolkit of
// telegraphed moves (rings, lanes, cones, beams, safe circles, leaps…) but has
// its own mix, pacing and phase-two twist, so no two fights play the same.
//
// Every move telegraphs first (a mark on the floor for at least ~0.8 s) and
// lands on the server; clients only draw. Names, numbers and patterns are
// placeholders (docs/decisions.md): canon names none of these bosses.

import { PLAYER_COMBAT, arenaWalkable, clampToArena, type PoolSpec } from "@eternal-nexus/shared";
import type { DungeonSim, SimMonster, SimPlayer } from "./sim";

const TAU = Math.PI * 2;
const dirX = (a: number) => Math.sin(a);
const dirZ = (a: number) => Math.cos(a);
const angleTo = (fromX: number, fromZ: number, toX: number, toZ: number) => Math.atan2(toX - fromX, toZ - fromZ);

type Target = { p: SimPlayer; d: number } | null;
type MarkInput = Parameters<DungeonSim["addMark"]>[0];
/** A move starts its telegraphs and returns how long the boss is busy with it (seconds). */
type Move = (d: BossDirector) => number;

interface Script {
  /** Distance it likes to keep from its target (0: walks right up). */
  range: number;
  phase1: Array<[weight: number, move: Move]>;
  phase2: Array<[weight: number, move: Move]>;
  phase2Banner: { title: string; sub: string };
  onStart?: (d: BossDirector) => void;
  onPhase2?: (d: BossDirector) => void;
}

/** Leaps and charges move the boss over several ticks. */
type Motion =
  | { kind: "leap"; ox: number; oz: number; tx: number; tz: number; t: number; dur: number; land: () => void }
  | { kind: "dash"; angle: number; speed: number; t: number; hit: Set<string>; pool: PoolSpec | null; poolAt: number; done: () => void };

export class BossDirector {
  phase: 1 | 2 = 1;
  private busy = 2.2;
  private last: Move | null = null;
  private motion: Motion | null = null;
  spin = 0;
  private started = false;
  private readonly script: Script;

  constructor(
    readonly sim: DungeonSim,
    readonly m: SimMonster,
  ) {
    this.script = SCRIPTS[m.kind]!;
  }

  /* ---------- Helpers the moves use ---------- */

  get alive() {
    return this.m.anim !== "dead";
  }
  /** Phase two is quicker: telegraph times shrink a little (never below what's dodgeable). */
  get pace() {
    return this.phase === 2 ? 0.85 : 1;
  }
  dmg(k: number) {
    return this.sim.dmgOf(this.m) * k;
  }
  rand() {
    return this.sim.rand();
  }
  /** Runs `fn` after `seconds` if the boss still stands. */
  after(seconds: number, fn: () => void) {
    this.sim.telegraph([], seconds, () => {
      if (this.alive) fn();
    });
  }
  mark(m: Partial<MarkInput> & Pick<MarkInput, "shape" | "x" | "z">): MarkInput {
    return { r: 0, len: 0, width: 0, angle: 0, duration: 1, heavy: true, ...m };
  }
  /** Telegraph `marks` for `delay`, then hit every Legend inside any of them (once). */
  strike(marks: MarkInput[], delay: number, k: number, tag: string, then?: () => void) {
    this.sim.telegraph(marks, delay, () => {
      if (!this.alive) return;
      const hit = new Set<SimPlayer>();
      for (const mk of marks) for (const p of this.sim.playersIn({ arc: 0, inner: 0, ...mk })) hit.add(p);
      for (const p of hit) this.sim.hurtPlayer(p, this.dmg(k), `${this.m.kind}:${tag}`);
      if (hit.size) this.sim.emit({ t: "shake", amount: 6 });
      then?.();
    });
  }
  target(): SimPlayer | null {
    return this.sim.nearestPlayer(this.m.x, this.m.z)?.p ?? null;
  }
  aim(): number {
    const t = this.target();
    return t ? angleTo(this.m.x, this.m.z, t.x, t.z) : this.m.rotY;
  }
  /** A random open spot on the floor, at least `awayFrom` metres from every Legend. */
  spot(pad = 1.5, awayFrom = 0): { x: number; z: number } {
    const a = this.sim.arena;
    for (let i = 0; i < 40; i++) {
      const p = { x: (this.rand() * 2 - 1) * (a.halfW - pad), z: (this.rand() * 2 - 1) * (a.halfD - pad) };
      if (!arenaWalkable(a, p.x, p.z, pad * 0.6)) continue;
      if (awayFrom > 0 && this.sim.bossFoes(this.m).some((pl) => Math.hypot(pl.x - p.x, pl.z - p.z) < awayFrom)) continue;
      return p;
    }
    return { x: 0, z: 0 };
  }
  living(filter: (o: SimMonster) => boolean = () => true) {
    return [...this.sim.monsters.values()].filter((o) => o.anim !== "dead" && o !== this.m && filter(o));
  }
  orb(angle: number, speed: number, k: number, kind = "orb", radius = 0.3) {
    this.sim.fireOrb(this.m, angle, speed, this.dmg(k), radius, kind);
  }

  /* ---------- Tick ---------- */

  update(target: Target, dt: number) {
    const m = this.m;
    if (!this.started) {
      this.started = true;
      this.script.onStart?.(this);
    }
    if (this.phase === 1 && m.hp < m.maxHp * 0.5) {
      this.phase = 2;
      this.sim.emit({ t: "banner", ...this.script.phase2Banner });
      this.sim.emit({ t: "shake", amount: 16 });
      this.script.onPhase2?.(this);
      this.busy = Math.max(this.busy, 1.2);
    }
    this.spin += dt * (this.phase === 2 ? 1.5 : 0.9);

    if (this.motion) {
      this.updateMotion(dt);
      return;
    }
    if (!target) {
      m.anim = "idle";
      return;
    }
    const a = angleTo(m.x, m.z, target.p.x, target.p.z);
    m.rotY = a;
    this.busy -= dt;
    if (this.busy > 0) {
      // Between moves it closes in or keeps its distance; while a move plays it mostly holds still.
      if (this.busy < 0.9 || this.last === null) {
        const range = this.script.range;
        const toward = target.d > range + 1 ? 1 : range > 0 && target.d < range - 1.5 ? -0.6 : 0;
        if (toward) this.sim.moveMonster(m, a, m.speed * toward * (this.phase === 2 ? 1.2 : 1), dt);
        m.anim = toward ? "walk" : "idle";
      } else m.anim = "attack";
      return;
    }
    const pool = this.phase === 2 ? this.script.phase2 : this.script.phase1;
    const choices = pool.filter(([, mv]) => mv !== this.last || pool.length === 1);
    let roll = this.rand() * choices.reduce((s, [w]) => s + w, 0);
    let move = choices[0]![1];
    for (const [w, mv] of choices) {
      roll -= w;
      if (roll <= 0) {
        move = mv;
        break;
      }
    }
    this.last = move;
    m.anim = "attack";
    this.sim.emit({ t: "mattack", id: m.id });
    const busy = move(this);
    this.busy = busy + (1.1 + this.rand() * 0.7) * (this.phase === 2 ? 0.75 : 1);
  }

  private updateMotion(dt: number) {
    const m = this.m;
    const mo = this.motion!;
    mo.t += dt;
    if (mo.kind === "leap") {
      const k = Math.min(1, mo.t / mo.dur);
      m.x = mo.ox + (mo.tx - mo.ox) * k;
      m.z = mo.oz + (mo.tz - mo.oz) * k;
      m.y = Math.sin(k * Math.PI) * 3.4;
      m.anim = "run";
      if (k >= 1) {
        m.y = 0;
        this.motion = null;
        mo.land();
      }
      return;
    }
    // Dash: straight along the telegraphed line, hurting each Legend once.
    m.anim = "run";
    m.rotY = mo.angle;
    const bx = m.x;
    const bz = m.z;
    m.x += dirX(mo.angle) * mo.speed * dt;
    m.z += dirZ(mo.angle) * mo.speed * dt;
    clampToArena(this.sim.arena, m, m.radius);
    for (const p of this.sim.bossFoes(this.m)) {
      if (mo.hit.has(p.id)) continue;
      if (Math.hypot(p.x - m.x, p.z - m.z) < m.radius + PLAYER_COMBAT.radius + 0.1) {
        mo.hit.add(p.id);
        this.sim.hurtPlayer(p, this.dmg(1.1), `${m.kind}:charge`);
        this.sim.emit({ t: "shake", amount: 8 });
      }
    }
    if (mo.pool && mo.t >= mo.poolAt) {
      mo.poolAt = mo.t + 0.35;
      this.sim.addHazard(m.x, m.z, mo.pool, `${m.kind}:pool`);
    }
    const stuck = Math.hypot(m.x - bx, m.z - bz) < mo.speed * dt * 0.3;
    if (stuck || mo.t > 2.2) {
      if (stuck) this.sim.emit({ t: "shake", amount: 6 });
      this.motion = null;
      mo.done();
    }
  }

  /** A minion of this boss (anchor or split copy) fell. */
  onMinionDown(_minion: SimMonster) {
    if (this.m.shielded && this.living((o) => o.ownerId === this.m.id && o.kind === "phylactery").length === 0) {
      this.m.shielded = false;
      this.sim.emit({ t: "banner", title: "The ward breaks", sub: "Strike now" });
      this.sim.emit({ t: "shake", amount: 12 });
    }
  }

  /* ---------- Movement the moves start ---------- */

  leapTo(tx: number, tz: number, dur: number, land: () => void) {
    this.motion = { kind: "leap", ox: this.m.x, oz: this.m.z, tx, tz, t: 0, dur, land };
  }
  dash(angle: number, speed: number, pool: PoolSpec | null, done: () => void) {
    this.motion = { kind: "dash", angle, speed, t: 0, hit: new Set(), pool, poolAt: 0.15, done };
  }
}

/* ---------- The toolkit ---------- */

/** Rings of orbs with gaps to slip through; each volley turns half a gap. */
const ring =
  (count: number, volleys: number, speed = 5.2): Move =>
  (d) => {
    const warn = 0.55 * d.pace;
    d.sim.addMark(d.mark({ shape: "circle", x: d.m.x, z: d.m.z, r: 2.2, duration: warn, heavy: false }));
    for (let v = 0; v < volleys; v++)
      d.after(warn + v * 0.42, () => {
        const off = (v * Math.PI) / count + d.rand() * 0.2;
        for (let i = 0; i < count; i++) d.orb(off + (i * TAU) / count, speed, 0.4, "ring", 0.28);
        d.sim.emit({ t: "shake", amount: 2 });
      });
    return warn + volleys * 0.42;
  };

/** Arms of orbs turning out from the boss. */
const spiral =
  (arms: number, seconds: number, speed = 4.6): Move =>
  (d) => {
    const dir = d.rand() < 0.5 ? 1 : -1;
    const base = d.rand() * TAU;
    d.sim.addMark(d.mark({ shape: "circle", x: d.m.x, z: d.m.z, r: 2, duration: 0.5, heavy: false }));
    const n = Math.floor(seconds / 0.13);
    for (let i = 0; i < n; i++)
      d.after(0.5 + i * 0.13, () => {
        for (let k = 0; k < arms; k++) d.orb(base + dir * i * 0.23 + (k * TAU) / arms, speed, 0.3, "spiral");
      });
    return 0.5 + seconds;
  };

/** Raises helpers around itself (they drop nothing), never more than `cap` others at once. */
const summon =
  (kinds: string[], hpScale = 0.6, cap = 10): Move =>
  (d) => {
    const room = Math.max(0, cap - d.living().length);
    const pts: Array<{ x: number; z: number; kind: string }> = [];
    for (let i = 0; i < Math.min(kinds.length, room); i++) {
      const a = (i * TAU) / kinds.length + d.rand();
      const p = { x: d.m.x + dirX(a) * 3.2, z: d.m.z + dirZ(a) * 3.2, kind: kinds[i]! };
      clampToArena(d.sim.arena, p, 0.6);
      pts.push(p);
    }
    if (!pts.length) return 0.3;
    d.sim.telegraph(
      pts.map((p) => d.mark({ shape: "circle", x: p.x, z: p.z, r: 0.7, duration: 0.9, heavy: false })),
      0.9,
      () => {
        if (!d.alive) return;
        for (const p of pts) {
          const s = d.sim.spawn(p.kind, p.x, p.z, 0.5);
          s.hp = s.maxHp = Math.round(s.maxHp * hpScale);
          s.damage *= 0.75;
          s.summoned = true;
        }
      },
    );
    return 1.1;
  };

/** Leaps onto a Legend's spot; the landing hurts and throws a ring of orbs. */
const leap =
  (radius: number, chain = 1): Move =>
  (d) => {
    const one = (left: number) => {
      const t = d.target();
      if (!t) return;
      const a = d.sim.arena;
      const pad = 2.2;
      const tx = Math.max(-a.halfW + pad, Math.min(a.halfW - pad, t.x));
      const tz = Math.max(-a.halfD + pad, Math.min(a.halfD - pad, t.z));
      const dur = 1.3 * d.pace;
      const mk = d.mark({ shape: "circle", x: tx, z: tz, r: radius, duration: dur });
      const id = d.sim.addMark(mk);
      d.leapTo(tx, tz, dur, () => {
        d.sim.marks.delete(id);
        for (const p of d.sim.playersIn({ arc: 0, inner: 0, ...mk })) d.sim.hurtPlayer(p, d.dmg(1.3), `${d.m.kind}:leap`);
        d.sim.emit({ t: "shake", amount: 18 });
        for (let i = 0; i < 10; i++) d.orb((i * TAU) / 10 + d.rand() * 0.3, 5.5, 0.4, "ring");
        if (left > 1) d.after(0.5, () => one(left - 1));
      });
    };
    one(chain);
    return chain * (1.3 * d.pace + 0.5);
  };

/** Lines out from the boss, telegraphed, then they strike all at once. */
const lanes =
  (aim: "player" | "cross" | "diagonal" | "each-player" | "fan", count = 3, width = 1.6, delay = 1.05): Move =>
  (d) => {
    const base = d.aim();
    let angles: number[];
    if (aim === "cross") angles = [0, 1, 2, 3].map((i) => (i * Math.PI) / 2 + d.spin);
    else if (aim === "diagonal") angles = [0, 1, 2, 3].map((i) => (i * Math.PI) / 2 + Math.PI / 4 + d.spin);
    else if (aim === "each-player") angles = d.sim.bossFoes(d.m).map((p) => angleTo(d.m.x, d.m.z, p.x, p.z));
    else if (aim === "fan") angles = Array.from({ length: count }, (_, i) => base - 0.9 + (1.8 * i) / Math.max(1, count - 1));
    else angles = Array.from({ length: count }, (_, i) => base + (i - (count - 1) / 2) * 0.55);
    const marks = angles.map((angle) => d.mark({ shape: "line", x: d.m.x, z: d.m.z, len: 30, width, angle, duration: delay * d.pace }));
    d.strike(marks, delay * d.pace, 1, "lane");
    return delay * d.pace + 0.2;
  };

/** Rows across the whole floor, every other one; then the others. Keep moving between them. */
const volley =
  (waves = 2, stripes = 6): Move =>
  (d) => {
    const a = d.sim.arena;
    const w = (a.halfD * 2) / stripes;
    const gap = 1.25 * d.pace;
    const first = d.rand() < 0.5 ? 0 : 1;
    for (let v = 0; v < waves; v++) {
      d.after(v * gap, () => {
        const marks: MarkInput[] = [];
        for (let i = (first + v) % 2; i < stripes; i += 2) {
          const z = -a.halfD + w * (i + 0.5);
          marks.push(
            d.mark({
              shape: "line",
              x: -a.halfW - 1,
              z,
              len: a.halfW * 2 + 2,
              width: w * 0.92,
              angle: Math.PI / 2,
              duration: 1.1 * d.pace,
              heavy: false,
            }),
          );
        }
        d.strike(marks, 1.1 * d.pace, 0.9, "volley");
      });
    }
    return (waves - 1) * gap + 1.2 * d.pace;
  };

/** A fan of aimed orbs, shown as short lines first. */
const fan =
  (shots: number, spread: number, speed = 8): Move =>
  (d) => {
    const base = d.aim();
    const angles = Array.from({ length: shots }, (_, i) => base - spread / 2 + (spread * i) / Math.max(1, shots - 1));
    const warn = 0.7 * d.pace;
    for (const a of angles)
      d.sim.addMark(d.mark({ shape: "line", x: d.m.x, z: d.m.z, len: 9, width: 0.45, angle: a, duration: warn, heavy: false }));
    d.after(warn, () => {
      for (const a of angles) d.orb(a, speed, 0.45, "bolt", 0.3);
    });
    return warn + 0.2;
  };

/** Strikes that chase each Legend: a circle where they stand, again and again. */
const strikes =
  (count: number, radius: number, interval: number, pool: PoolSpec | null = null): Move =>
  (d) => {
    for (let i = 0; i < count; i++)
      d.after(i * interval * d.pace, () => {
        for (const p of d.sim.bossFoes(d.m)) {
          const mk = d.mark({ shape: "circle", x: p.x, z: p.z, r: radius, duration: 0.95, heavy: false });
          d.strike([mk], 0.95, 0.75, "strike", () => {
            if (pool) d.sim.addHazard(mk.x, mk.z, pool, `${d.m.kind}:pool`);
          });
        }
      });
    return count * interval * d.pace + 0.6;
  };

/** Circles rain across the floor (and one under each Legend). */
const storm =
  (count: number, radius: number, pool: PoolSpec | null = null): Move =>
  (d) => {
    const marks: MarkInput[] = [];
    for (let i = 0; i < count; i++) {
      const p = d.spot(radius);
      marks.push(d.mark({ shape: "circle", x: p.x, z: p.z, r: radius, duration: 1.25 * d.pace }));
    }
    for (const p of d.sim.bossFoes(d.m)) marks.push(d.mark({ shape: "circle", x: p.x, z: p.z, r: radius, duration: 1.25 * d.pace }));
    d.strike(marks, 1.25 * d.pace, 1, "storm", () => {
      if (pool) for (const mk of marks.slice(0, 3)) d.sim.addHazard(mk.x, mk.z, pool, `${d.m.kind}:pool`);
    });
    return 1.4 * d.pace;
  };

/** Wide cones from the boss: one after another, swinging side to side (or front and back at once). */
const cones =
  (arc: number, radius: number, sweeps: number, frontBack = false): Move =>
  (d) => {
    const step = 1.0 * d.pace;
    for (let i = 0; i < sweeps; i++)
      d.after(i * step, () => {
        const base = d.aim() + (frontBack ? 0 : (i % 2 === 0 ? -1 : 1) * arc * 0.35);
        const angles = frontBack ? [base, base + Math.PI] : [base];
        d.strike(
          angles.map((angle) => d.mark({ shape: "cone", x: d.m.x, z: d.m.z, r: radius, angle, arc, duration: 0.95 * d.pace })),
          0.95 * d.pace,
          1.2,
          "sweep",
        );
      });
    return sweeps * step + 0.2;
  };

/** Beams that spin out from the boss: warned first, then they hurt while you stand in them. */
const beams =
  (arms: number, seconds: number, turn: number, dps: number): Move =>
  (d) => {
    const base = d.rand() * TAU;
    const dir = d.rand() < 0.5 ? 1 : -1;
    const warn = 1.1;
    for (let i = 0; i < arms; i++)
      d.sim.addMark(
        d.mark({ shape: "line", x: d.m.x, z: d.m.z, len: 26, width: 1.1, angle: base + (i * TAU) / arms, duration: warn, heavy: false }),
      );
    d.after(warn, () => {
      for (let i = 0; i < arms; i++) d.sim.addBeam(d.m, base + (i * TAU) / arms, 26, 1.1, dps, seconds, turn * dir);
    });
    return warn + seconds;
  };

/** Get out, then get in: a blast around the boss, then a ring around that. */
const outIn =
  (inner: number, outer: number, reverse = false): Move =>
  (d) => {
    const x = d.m.x;
    const z = d.m.z;
    const t = 1.1 * d.pace;
    const near = d.mark({ shape: "circle", x, z, r: inner, duration: t });
    const far = d.mark({ shape: "ring", x, z, r: outer, inner, duration: t });
    const [a, b] = reverse ? [far, near] : [near, far];
    d.strike([a], t, 1.2, "nova", () => d.strike([{ ...b, duration: t }], t, 1.2, "nova"));
    return t * 2 + 0.2;
  };

/** Everything but a few safe circles is about to be hit: find one. */
const safeZones =
  (count: number, radius: number, delay = 2.4): Move =>
  (d) => {
    const safe: Array<{ x: number; z: number }> = [];
    // One within a short run (3–6 m) of each Legend, so it's always reachable in time; the rest anywhere.
    for (const pl of d.sim.bossFoes(d.m).slice(0, count)) {
      for (let tries = 0; tries < 30; tries++) {
        const a = d.rand() * TAU;
        const r = 3 + d.rand() * 3;
        const p = { x: pl.x + dirX(a) * r, z: pl.z + dirZ(a) * r };
        if (!arenaWalkable(d.sim.arena, p.x, p.z, radius * 0.6)) continue;
        if (safe.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < radius * 2.5)) continue;
        safe.push(p);
        break;
      }
    }
    for (let tries = 0; safe.length < count && tries < 30; tries++) {
      const p = d.spot(radius + 0.5);
      if (safe.every((s) => Math.hypot(s.x - p.x, s.z - p.z) > radius * 3)) safe.push(p);
    }
    const t = delay * (d.phase === 2 ? 0.92 : 1);
    const marks = [
      d.mark({ shape: "room", x: 0, z: 0, duration: t }),
      ...safe.map((s) => d.mark({ shape: "safe", x: s.x, z: s.z, r: radius, duration: t, heavy: false })),
    ];
    d.sim.emit({ t: "banner", title: "Find the light", sub: "Stand in a safe circle" });
    d.sim.telegraph(marks, t, () => {
      if (!d.alive) return;
      for (const p of d.sim.bossFoes(d.m)) {
        if (safe.some((s) => Math.hypot(p.x - s.x, p.z - s.z) < radius)) continue;
        d.sim.hurtPlayer(p, d.dmg(1.5), `${d.m.kind}:wail`);
      }
      d.sim.emit({ t: "shake", amount: 14 });
    });
    return t + 0.3;
  };

/** Vanishes and reappears somewhere marked, bursting orbs where it lands. */
const blink =
  (burst = 10): Move =>
  (d) => {
    const to = d.spot(2.2, 3.5);
    const mk = d.mark({ shape: "circle", x: to.x, z: to.z, r: 2.2, duration: 0.85 * d.pace });
    d.strike([mk], 0.85 * d.pace, 1, "blink", () => {
      d.m.x = to.x;
      d.m.z = to.z;
      for (let i = 0; i < burst; i++) d.orb((i * TAU) / burst + d.rand(), 5, 0.4, "ring");
    });
    return 0.85 * d.pace + 0.3;
  };

/** A shockwave of low orbs along the ground: jump it or slip through the gap. */
const stomp =
  (count = 28, waves = 1): Move =>
  (d) => {
    const warn = 0.9 * d.pace;
    d.sim.addMark(d.mark({ shape: "circle", x: d.m.x, z: d.m.z, r: 3, duration: warn }));
    for (let v = 0; v < waves; v++)
      d.after(warn + v * 0.7, () => {
        d.sim.emit({ t: "shake", amount: 14 });
        const gap = d.rand() * TAU;
        for (let i = 0; i < count; i++) {
          const a = (i * TAU) / count;
          if (Math.abs(Math.atan2(Math.sin(a - gap), Math.cos(a - gap))) < 0.35) continue;
          d.orb(a, 6, 0.55, "quake", 0.34);
        }
      });
    return warn + (waves - 1) * 0.7 + 0.4;
  };

/** Telegraphed charges in a chain, maybe leaving a trail of something nasty. */
const charge =
  (chain: number, pool: PoolSpec | null = null): Move =>
  (d) => {
    const one = (left: number) => {
      const angle = d.aim();
      const warn = 0.85 * d.pace;
      d.sim.addMark(d.mark({ shape: "line", x: d.m.x, z: d.m.z, len: 16, width: d.m.radius * 2.2, angle, duration: warn }));
      d.after(warn, () =>
        d.dash(angle, 13, pool, () => {
          if (left > 1) d.after(0.35, () => one(left - 1));
        }),
      );
    };
    one(chain);
    return chain * 2.1 * d.pace;
  };

/** Raises phylacteries that shield the boss until all of them are broken. */
const shield =
  (count: number): Move =>
  (d) => {
    const a = d.sim.arena;
    const have = d.living((o) => o.kind === "phylactery").length;
    const n = Math.max(0, count - have);
    for (let i = 0; i < n; i++) {
      const ang = (i * TAU) / n + d.rand();
      const p = { x: dirX(ang) * a.halfW * 0.6, z: dirZ(ang) * a.halfD * 0.6 };
      if (!arenaWalkable(a, p.x, p.z, 0.7)) Object.assign(p, d.spot(1.5));
      const s = d.sim.spawn("phylactery", p.x, p.z, 0.9);
      s.ownerId = d.m.id;
      s.summoned = true;
    }
    if (d.living((o) => o.kind === "phylactery").length + n > 0) {
      d.m.shielded = true;
      d.sim.emit({ t: "banner", title: "A ward rises", sub: "Break the phylacteries to strike the Sovereign" });
    }
    return 1.2;
  };

/* ---------- The bosses ---------- */

/** The dragon's breath (the wilds' world boss): sweeping cones of fire that set the ground alight. */
const breath =
  (arc: number, radius: number, sweeps: number): Move =>
  (d) => {
    const step = 1.1 * d.pace;
    for (let i = 0; i < sweeps; i++)
      d.after(i * step, () => {
        const angle = d.aim() + (i % 2 === 0 ? -1 : 1) * arc * 0.3;
        const mk = d.mark({ shape: "cone", x: d.m.x, z: d.m.z, r: radius, angle, arc, duration: 1.0 * d.pace });
        d.strike([mk], 1.0 * d.pace, 1.25, "breath", () => {
          d.sim.emit({ t: "breath", id: d.m.id, x: d.m.x, z: d.m.z, angle, len: radius, arc });
          // The fire takes hold along the cone.
          for (const k of [0.35, 0.6, 0.85]) d.sim.scorch(d.m.x + dirX(angle) * radius * k, d.m.z + dirZ(angle) * radius * k, radius * k * Math.sin(arc / 2));
        });
      });
    return sweeps * step + 0.3;
  };

/** Fire rains on everyone near: a circle under each Legend, again and again, each leaving the ground burning. */
const fireRain =
  (count: number, radius: number): Move =>
  (d) => {
    for (let i = 0; i < count; i++)
      d.after(i * 0.9 * d.pace, () => {
        for (const p of d.sim.bossFoes(d.m)) {
          const mk = d.mark({ shape: "circle", x: p.x, z: p.z, r: radius, duration: 1.0, heavy: true });
          d.strike([mk], 1.0, 0.8, "firefall", () => d.sim.scorch(mk.x, mk.z, radius));
        }
      });
    return count * 0.9 * d.pace + 0.6;
  };

const SCRIPTS: Record<string, Script> = {
  // The wilds' world boss (world/events.ts): Emberwing hovers, sweeps fire across the ground, rains it on
  // everyone near, and throws rings of flame. Its fire sets the plains alight (wilds/fire.ts).
  "sky-tyrant": {
    range: 6,
    phase1: [
      [3, breath(1.1, 12, 2)],
      [2, fireRain(3, 2.4)],
      [2, ring(14, 2, 6)],
    ],
    phase2: [
      [3, breath(1.3, 14, 3)],
      [2, fireRain(4, 2.7)],
      [2, ring(16, 3, 6.5)],
      [1, spiral(3, 2.4, 5)],
    ],
    phase2Banner: { title: "Emberwing rages", sub: "The sky itself burns" },
  },
  // Floor 20: a commander. Arrow volleys sweep the hall row by row while it leaps in.
  "bone-marshal": {
    range: 3.5,
    phase1: [
      [3, volley(2)],
      [2, fan(5, 0.7)],
      [2, leap(2.8)],
      [1, summon(["thrall", "thrall", "bone-archer"])],
    ],
    phase2: [
      [3, volley(3)],
      [2, fan(7, 1)],
      [2, leap(2.8, 2)],
      [2, lanes("player", 3)],
      [1, summon(["thrall", "grave-knight"])],
    ],
    phase2Banner: { title: "The Bone Marshal calls the fallen", sub: "Its volleys quicken" },
    onPhase2: (d) => void summon(["thrall", "thrall", "bone-archer", "bone-archer"])(d),
  },
  // Floor 30: a ghost. It flickers about, and its wail hits everything outside the light.
  "weeping-herald": {
    range: 7,
    phase1: [
      [2, blink()],
      [2, safeZones(3, 1.9)],
      [2, spiral(3, 2.2)],
      [2, ring(12, 2)],
    ],
    phase2: [
      [2, blink(14)],
      [2, safeZones(2, 1.8)],
      [2, strikes(4, 1.5, 0.8)],
      [2, spiral(4, 2.4)],
      [1, summon(["wraith", "wraith", "wailer"])],
    ],
    phase2Banner: { title: "The Herald's lament deepens", sub: "Fewer lights remain" },
  },
  // Floor 40: a machine. Spinning beams and grid lanes from the middle; it barely moves.
  "forge-engine": {
    range: 0,
    phase1: [
      [3, beams(2, 4.5, 0.55, 22)],
      [2, lanes("cross", 4, 1.8)],
      [2, lanes("diagonal", 4, 1.8)],
      [2, stomp(26)],
      [1, summon(["spark-mine", "spark-mine", "clockwork"])],
    ],
    phase2: [
      [3, beams(4, 5, 0.5, 26)],
      [2, lanes("cross", 4, 2)],
      [2, lanes("diagonal", 4, 2)],
      [2, stomp(30, 2)],
      [1, summon(["spark-mine", "spark-mine", "iron-colossus"])],
    ],
    phase2Banner: { title: "The Forge Engine overheats", sub: "More beams, faster" },
  },
  // Floor 50: lightning that hunts you, and storms that leave scorched ground.
  "storm-conduit": {
    range: 6,
    phase1: [
      [3, strikes(5, 1.5, 0.7)],
      [2, storm(6, 1.8, { radius: 1.4, dps: 10, seconds: 4 })],
      [2, ring(14, 2, 5.6)],
      [2, fan(5, 0.8, 9)],
    ],
    phase2: [
      [3, strikes(8, 1.5, 0.55, { radius: 1.2, dps: 10, seconds: 3 })],
      [2, storm(8, 1.8, { radius: 1.4, dps: 10, seconds: 4 })],
      [2, beams(3, 4, 0.7, 24)],
      [1, ring(16, 3, 5.6)],
    ],
    phase2Banner: { title: "The Storm Conduit surges", sub: "The air itself turns on you" },
  },
  // Floor 60: a beast stitched from many. It charges trailing bile and, wounded, splits.
  "the-grafted": {
    range: 2,
    phase1: [
      [3, charge(2, { radius: 1.3, dps: 10, seconds: 5 })],
      [2, cones(1.6, 4.5, 2)],
      [1, summon(["spawnling", "spawnling", "spawnling", "spawnling"])],
      [1, stomp(22)],
    ],
    phase2: [
      [3, charge(3, { radius: 1.3, dps: 12, seconds: 5 })],
      [2, cones(1.8, 4.8, 3)],
      [1, summon(["spawnling", "spawnling", "spawnling", "bile-spitter"])],
    ],
    phase2Banner: { title: "The Grafted tears itself apart", sub: "Its pieces fight on" },
    onPhase2: (d) => {
      for (const side of [-1, 1]) {
        const p = { x: d.m.x + side * 2.6, z: d.m.z };
        clampToArena(d.sim.arena, p, 1);
        const s = d.sim.spawn("graft-spawn", p.x, p.z, 0.6);
        // Two pieces of a boss already half beaten: half the health a Graft-Spawn would have on its own.
        s.hp = s.maxHp = Math.round(s.maxHp * 0.5);
        s.ownerId = d.m.id;
      }
    },
  },
  // Floor 70: a giant. Huge sweeping cones, quakes to jump, boulders from above.
  titan: {
    range: 3,
    phase1: [
      [3, cones(2.1, 6.5, 2)],
      [2, stomp(30)],
      [2, storm(5, 2.3)],
      [2, leap(3.4)],
    ],
    phase2: [
      [3, cones(2.1, 7, 2, true)],
      [2, stomp(32, 2)],
      [2, storm(7, 2.3)],
      [2, leap(3.4, 2)],
    ],
    phase2Banner: { title: "The Titan roars", sub: "It strikes front and back" },
  },
  // Floor 80: a demon of the Veil. Get out, get in; fire chases you and lingers.
  "veil-render": {
    range: 2.5,
    phase1: [
      [3, outIn(4, 12)],
      [2, strikes(4, 1.6, 0.75, { radius: 1.5, dps: 14, seconds: 5 })],
      [2, spiral(4, 2.2, 5)],
      [2, blink(12)],
    ],
    phase2: [
      [3, outIn(4, 12, true)],
      [2, strikes(5, 1.6, 0.65, { radius: 1.5, dps: 14, seconds: 5 })],
      [2, safeZones(3, 1.8, 2.2)],
      [1, spiral(5, 2.4, 5)],
      [1, summon(["imp", "imp", "imp"])],
    ],
    phase2Banner: { title: "The Veil tears wider", sub: "Its fire burns longer" },
  },
  // Floor 90: the last guardian before the Remnant Deep.
  "lich-sovereign": {
    range: 6.5,
    phase1: [
      [3, lanes("each-player", 1, 1.8)],
      [2, spiral(3, 2.2, 5)],
      [2, ring(14, 2, 5.4)],
      [2, storm(6, 1.9)],
      [1, summon(["thrall", "thrall"], 0.4, 6)],
    ],
    phase2: [
      [3, lanes("fan", 5, 1.6)],
      [2, safeZones(2, 1.9, 2.2)],
      [2, spiral(4, 2.4, 5)],
      [2, storm(8, 1.9)],
      [1, summon(["thrall", "thrall", "lich-adept"], 0.4, 7)],
    ],
    phase2Banner: { title: "The Lich Sovereign rises in wrath", sub: "A new ward forms" },
    onStart: (d) => void shield(3)(d),
    onPhase2: (d) => void shield(3)(d),
  },
  // Floor 100: the Arbiter decides whether Legends are fit even to stand
  // before the Architect's door. Readable, punishing and deliberately long.
  "nexus-arbiter": {
    range: 5,
    phase1: [
      [3, lanes("each-player", 2, 1.75)],
      [2, ring(18, 3, 6)],
      [2, strikes(5, 1.8, 0.95, { radius: 1.8, dps: 15, seconds: 4 })],
      [2, safeZones(3, 2.5, 2.8)],
      [1, summon(["death-knight", "lich-adept"], 0.45, 7)],
    ],
    phase2: [
      [3, outIn(4.2, 14, true)],
      [3, spiral(5, 3.1, 6)],
      [2, storm(8, 2.1, { radius: 1.4, dps: 16, seconds: 5 })],
      [2, lanes("fan", 6, 1.65)],
      [2, safeZones(3, 2.2, 2.7)],
      [1, summon(["death-knight", "hellcaller", "lich-adept"], 0.35, 8)],
    ],
    phase2Banner: { title: "THE FINAL VERDICT", sub: "The Arbiter unseals its second form. Break the ward." },
    onStart: (d) => {
      d.sim.emit({ t: "banner", title: "THE NEXUS ARBITER", sub: "Survive the judgment. The Architect still waits beyond." });
      void shield(3)(d);
    },
    onPhase2: (d) => void shield(4)(d),
  },
};

export function hasBossScript(kind: string): boolean {
  return kind in SCRIPTS;
}

/** Terra's scripted bosses, for tests (the wilds' world boss is scripted too, but lives outside Terra). */
export const SCRIPTED_BOSSES = Object.keys(SCRIPTS).filter((id) => id !== "sky-tyrant");
