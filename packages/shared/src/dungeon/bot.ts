// A scripted Legend that plays the Terra dungeon, for automated tests only:
// it fights, steps out of telegraphs, sidesteps orbs, drinks potions, opens
// the chest and takes the exit. The same brain drives the server's sim and
// WebSocket tests, and the web client's E2E autopilot (which only presses the
// same controls a player would), through a small read-only view of the fight.

import type { ClassId } from "../classes";
import { SPRINT_SPEED } from "../protocol";
import { arenaWalkable, atExit, type Arena } from "./arenas";
import { BASIC_ATTACKS, SKILL_COMBAT } from "./combat";

export interface BotView {
  arena: Arena;
  phase: string;
  exitOpen: boolean;
  me: { x: number; z: number; hp: number; maxHp: number; mana: number; alive: boolean };
  monsters: Array<{ x: number; z: number; radius: number; kind: string; active: boolean }>;
  marks: Array<{ shape: string; x: number; z: number; r: number; len: number; width: number; angle: number }>;
  shots: Array<{ hostile: boolean; x: number; z: number; vx: number; vz: number }>;
  chests: Array<{ x: number; z: number; opened: boolean }>;
}

export interface BotAction {
  move: { x: number; z: number; rotY: number } | null;
  attack: number | null;
  skill: { id: string; aim: number } | null;
  potion: "health-potion" | "mana-potion" | null;
  descend: boolean;
}

const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

export class DungeonBot {
  private readyAt = new Map<string, number>();
  private time = 0;
  potions = 0;

  constructor(
    readonly classId: ClassId,
    readonly skills: string[],
    potions = 0,
  ) {
    this.potions = potions;
  }

  think(v: BotView, dt: number): BotAction {
    this.time += dt;
    const out: BotAction = { move: null, attack: null, skill: null, potion: null, descend: false };
    const me = v.me;
    if (!me.alive) return out;

    if (me.hp < me.maxHp * 0.45 && this.potions > 0 && this.ready("potion")) {
      out.potion = "health-potion";
      this.potions--;
      this.cool("potion", 1.6);
    }

    const ranged = this.classId !== "swordsman";
    const live = v.monsters.filter((m) => m.active);
    let goal: { x: number; z: number } | null = null;
    let keep = 0;
    let target: (typeof live)[number] | null = null;

    if (live.length) {
      // Minions near me first, then whatever is closest.
      target = live.reduce((a, b) =>
        dist(me.x, me.z, a.x, a.z) - (a.kind === "warden" ? 3 : 0) <= dist(me.x, me.z, b.x, b.z) - (b.kind === "warden" ? 3 : 0) ? a : b,
      );
      goal = target;
      keep = ranged ? 5.5 : target.radius + 1.2;
    } else if (v.phase === "cleared" || v.phase === "victory") {
      const chest = v.chests.find((c) => !c.opened);
      if (chest) goal = chest;
      else if (v.phase === "cleared") {
        if (atExit(v.arena, me.x, me.z)) out.descend = true;
        goal = { x: v.arena.exit.x, z: v.arena.exit.z + 0.6 };
      }
    }

    // Steering: towards (or away from) the goal, out of telegraphs, across orbs.
    let sx = 0;
    let sz = 0;
    if (goal) {
      const d = dist(me.x, me.z, goal.x, goal.z);
      if (d > 1e-3) {
        const k = target ? Math.max(-1, Math.min(1, (d - keep) / 1.5)) : 1;
        sx += ((goal.x - me.x) / d) * k;
        sz += ((goal.z - me.z) / d) * k;
      }
    }
    for (const m of v.marks) {
      if (m.shape === "circle") {
        const d = dist(me.x, me.z, m.x, m.z);
        if (d < m.r + 0.9) {
          const ax = d > 0.01 ? (me.x - m.x) / d : 1;
          const az = d > 0.01 ? (me.z - m.z) / d : 0;
          sx += ax * 3;
          sz += az * 3;
        }
      } else {
        const ux = Math.sin(m.angle);
        const uz = Math.cos(m.angle);
        const rx = me.x - m.x;
        const rz = me.z - m.z;
        const along = rx * ux + rz * uz;
        const across = rx * uz - rz * ux;
        if (along > -0.5 && along < m.len + 0.5 && Math.abs(across) < m.width / 2 + 0.8) {
          const s = across >= 0 ? 1 : -1;
          sx += uz * s * 3;
          sz += -ux * s * 3;
        }
      }
    }
    for (const s of v.shots) {
      if (!s.hostile) continue;
      const rx = me.x - s.x;
      const rz = me.z - s.z;
      const sp = Math.hypot(s.vx, s.vz) || 1;
      const ux = s.vx / sp;
      const uz = s.vz / sp;
      const along = rx * ux + rz * uz;
      const across = rx * uz - rz * ux;
      if (along > 0 && along < 3.5 && Math.abs(across) < 0.9) {
        const side = across >= 0 ? 1 : -1;
        sx += uz * side * 1.5;
        sz += -ux * side * 1.5;
      }
    }

    const len = Math.hypot(sx, sz);
    if (len > 0.05) {
      const step = Math.min(SPRINT_SPEED * 0.95 * dt, Math.max(len, 0.2) * SPRINT_SPEED * dt);
      const base = Math.atan2(sx, sz);
      for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4]) {
        const a = base + turn;
        const nx = me.x + Math.sin(a) * step;
        const nz = me.z + Math.cos(a) * step;
        if (arenaWalkable(v.arena, nx, nz, 0.45)) {
          out.move = { x: nx, z: nz, rotY: a };
          break;
        }
      }
    }

    if (target) {
      const aim = Math.atan2(target.x - me.x, target.z - me.z);
      const d = dist(me.x, me.z, target.x, target.z);
      const basic = BASIC_ATTACKS[this.classId];
      const reach = basic.shape.kind === "melee" ? basic.shape.range + target.radius : basic.shape.range;
      for (const id of this.skills) {
        const sk = SKILL_COMBAT[id];
        if (!sk || !this.ready(id)) continue;
        const e = sk.effect;
        const useful =
          e.kind === "attack"
            ? d < (e.attack.shape.kind === "melee" ? e.attack.shape.range + target.radius : e.attack.shape.range)
            : e.kind === "trap"
              ? d < 4
              : me.hp < me.maxHp * 0.8;
        if (useful && me.mana >= 8) {
          out.skill = { id, aim };
          this.cool(id, sk.cooldown + 0.1);
          break;
        }
      }
      if (!out.skill && d < reach && this.ready("basic")) {
        out.attack = aim;
        this.cool("basic", basic.cooldown + 0.02);
      }
    }
    return out;
  }

  private ready(key: string) {
    return (this.readyAt.get(key) ?? 0) <= this.time;
  }
  private cool(key: string, s: number) {
    this.readyAt.set(key, this.time + s);
  }
}
