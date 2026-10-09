// A scripted Legend that plays the Terra dungeon, for automated tests only:
// it fights, steps out of telegraphs, sidesteps orbs, drinks potions, opens
// the chest and takes the exit. The same brain drives the server's sim and
// WebSocket tests, and the web client's E2E autopilot (which only presses the
// same controls a player would), through a small read-only view of the fight.

import type { ClassId } from "../classes";
import { SPRINT_SPEED } from "../protocol";
import { arenaWalkable, atExit, type Arena } from "./arenas";
import { BASIC_ATTACKS, SKILL_COMBAT } from "./combat";
import { monsterDef } from "./monsters";

export interface BotView {
  arena: Arena;
  phase: string;
  exitOpen: boolean;
  me: { x: number; z: number; hp: number; maxHp: number; mana: number; maxMana?: number; alive: boolean };
  monsters: Array<{ x: number; z: number; radius: number; kind: string; active: boolean; shielded?: boolean }>;
  marks: Array<{ shape: string; x: number; z: number; r: number; len: number; width: number; angle: number; arc?: number; inner?: number }>;
  shots: Array<{ hostile: boolean; x: number; z: number; vx: number; vz: number }>;
  chests: Array<{ x: number; z: number; opened: boolean }>;
}

export interface BotAction {
  move: { x: number; z: number; rotY: number } | null;
  attack: number | null;
  skill: { id: string; aim: number; dist?: number } | null;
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
      // Minions near me first, then whatever is closest (anchors and summoners first); never a shielded boss while its anchors stand.
      const cost = (m: (typeof live)[number]) =>
        dist(me.x, me.z, m.x, m.z) -
        (monsterDef(m.kind).ai === "boss" ? 3 : 0) -
        (monsterDef(m.kind).ai === "anchor" ? 6 : 0) -
        (monsterDef(m.kind).ai === "summoner" ? 3 : 0) +
        (m.shielded ? 100 : 0);
      target = live.reduce((a, b) => (cost(a) <= cost(b) ? a : b));
      goal = target;
      keep = ranged ? 5.5 : target.radius + 1.2;
    } else if (v.phase === "cleared") {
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
    // "Find the light": everything outside the safe circles is about to be hit.
    const safe = v.marks.filter((m) => m.shape === "safe");
    if (safe.length) {
      const s = safe.reduce((a, b) => (dist(me.x, me.z, a.x, a.z) <= dist(me.x, me.z, b.x, b.z) ? a : b));
      const d = dist(me.x, me.z, s.x, s.z);
      if (d > s.r * 0.5) {
        sx = ((s.x - me.x) / d) * 4;
        sz = ((s.z - me.z) / d) * 4;
      } else {
        sx = 0;
        sz = 0;
      }
    }
    for (const m of v.marks) {
      if (m.shape === "safe" || m.shape === "room") continue;
      if (m.shape === "ring") {
        // Inside the ring's hole is safe.
        const d = dist(me.x, me.z, m.x, m.z);
        const inner = m.inner ?? 0;
        if (d > inner - 1 && d < m.r + 0.9 && d > 0.01) {
          sx += ((m.x - me.x) / d) * 3;
          sz += ((m.z - me.z) / d) * 3;
        }
      } else if (m.shape === "cone") {
        const d = dist(me.x, me.z, m.x, m.z);
        const a = Math.atan2(me.x - m.x, me.z - m.z);
        const off = Math.atan2(Math.sin(a - m.angle), Math.cos(a - m.angle));
        if (d < m.r + 1 && Math.abs(off) < (m.arc ?? 1) / 2 + 0.35) {
          // Out of the cone sideways (towards its nearer edge), and away.
          const side = off >= 0 ? 1 : -1;
          const t = a + (side * Math.PI) / 2;
          sx += Math.sin(t) * 3 + Math.sin(a) * 1.5;
          sz += Math.cos(t) * 3 + Math.cos(a) * 1.5;
        }
      } else if (m.shape === "circle") {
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
              : e.kind === "zone"
                ? d < (e.castRange > 0 ? e.castRange : e.radius)
                : e.kind === "chain" || e.kind === "turret"
                  ? d < e.range
                  : e.kind === "line"
                    ? d < e.len
                    : e.kind === "heal"
                      ? me.hp < me.maxHp * 0.6
                      : e.kind === "wall" || e.kind === "light"
                        ? false
                        : e.kind === "buff"
                          ? d < 6
                          : e.kind === "dash"
                            ? e.damage > 0
                              ? d > 2 && d < e.distance
                              : me.hp < me.maxHp * 0.5
                            : me.hp < me.maxHp * 0.8;
        // Mana comes back slowly in a fight (MANA_RULES): keep a reserve for guarding, warding, parrying and healing.
        const defensive = e.kind === "guard" || e.kind === "ward" || e.kind === "parry" || e.kind === "heal";
        const reserve = defensive ? 8 : Math.max(8, (me.maxMana ?? 0) * 0.3);
        if (useful && me.mana >= reserve) {
          out.skill = e.kind === "zone" && e.castRange > 0 ? { id, aim, dist: d } : { id, aim };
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
