"use client";

// Combat input shared by the keyboard, mouse, touch buttons and the scene
// (3D or 2D). Plain mutable fields read every frame, like controls.ts.
// Nothing here decides a hit: the scene sends the attack to the server.

import { BASIC_ATTACKS, SKILL_COMBAT, arenaFor, atExit, type ClassId } from "@eternal-nexus/shared";
import type { MonsterState, TerraConnection, TerraStateView } from "@/lib/terra";

export interface CombatInput {
  /** Attack button / mouse held: keep attacking whenever ready. */
  attackHeld: boolean;
  /** A single attack asked for (tap or key), performance.now(). */
  attackQueuedAt: number;
  /** Where the player clicked or tapped to aim, recently. */
  clickAim: { x: number; z: number; at: number } | null;
  /** A skill asked for, to be aimed and sent by the scene. */
  skillQueued: string | null;
}

export function createCombatInput(): CombatInput {
  return { attackHeld: false, attackQueuedAt: -Infinity, clickAim: null, skillQueued: null };
}

/** How far each class's basic attack reaches, for auto-aim. */
export function reachOf(classId: ClassId): number {
  const shape = BASIC_ATTACKS[classId].shape;
  return shape.kind === "melee" ? shape.range + 1 : shape.range;
}

/** Skill reach (attacks and aimed spells); utility skills aim where the Legend faces. */
export function skillReach(skillId: string): number {
  const e = SKILL_COMBAT[skillId]?.effect;
  if (!e) return 0;
  switch (e.kind) {
    case "attack":
      return e.attack.shape.kind === "melee" ? e.attack.shape.range + 1 : e.attack.shape.range;
    case "zone":
      return e.castRange > 0 ? e.castRange + e.radius * 0.5 : 0;
    case "chain":
    case "turret":
      return e.range;
    case "line":
      return e.len;
    case "wall":
      return e.castRange + 2;
    default:
      return 0;
  }
}

/** How far ahead to place an area spell: where the player clicked, else the monster it's aimed at, else part-way. */
export function aimDistance(state: TerraStateView | null, me: { x: number; z: number }, aim: number, max: number, input: CombatInput): number {
  const now = performance.now();
  if (input.clickAim && now - input.clickAim.at < 350) return Math.min(max, Math.hypot(input.clickAim.x - me.x, input.clickAim.z - me.z));
  let best = Infinity;
  state?.monsters.forEach((m) => {
    if (!isActive(m)) return;
    const d = Math.hypot(m.x - me.x, m.z - me.z);
    const a = Math.atan2(m.x - me.x, m.z - me.z);
    if (d <= max + 1 && Math.abs(Math.atan2(Math.sin(a - aim), Math.cos(a - aim))) < 0.5 && d < best) best = d;
  });
  return Number.isFinite(best) ? Math.min(max, best) : max * 0.6;
}

export const isActive = (m: MonsterState) => m.anim !== "dead" && m.anim !== "spawn" && m.y < 1.5;

/**
 * Where to aim (radians, 0 = +z): a recent click wins; otherwise the nearest
 * monster in reach, preferring ones in front; otherwise straight ahead.
 * "In front" is `front` when given (the crosshair's way, with the mouse
 * captured), else the way the Legend faces.
 */
export function chooseAim(
  state: TerraStateView | null,
  me: { x: number; z: number; rotY: number },
  reach: number,
  input: CombatInput,
  front: number | null = null,
): number {
  const ahead = front ?? me.rotY;
  const now = performance.now();
  if (input.clickAim && now - input.clickAim.at < 350) {
    return Math.atan2(input.clickAim.x - me.x, input.clickAim.z - me.z);
  }
  let best: number | null = null;
  let bestScore = Infinity;
  state?.monsters.forEach((m) => {
    if (!isActive(m)) return;
    const d = Math.hypot(m.x - me.x, m.z - me.z);
    if (d > reach + 2.5) return;
    const a = Math.atan2(m.x - me.x, m.z - me.z);
    const turn = Math.abs(Math.atan2(Math.sin(a - ahead), Math.cos(a - ahead)));
    // With the crosshair, only monsters near where it points (no swinging round at one behind).
    if (front !== null && turn > 1.1) return;
    const score = d + turn * 1.5; // closer and more in front is better
    if (score < bestScore) {
      bestScore = score;
      best = a;
    }
  });
  return best ?? ahead;
}

/**
 * One frame of the Legend's combat input, shared by the 3D and 2D views:
 * sends the basic attack (held or tapped) and any queued skill, aimed by
 * chooseAim, and walks through the open door. The server decides the rest.
 */
export function runCombatFrame(opts: {
  conn: TerraConnection;
  classId: ClassId;
  input: CombatInput;
  pos: { x: number; z: number; rotY: number };
  /** The crosshair's way along the ground while the mouse is captured (else null): aim there, not where the Legend faces. */
  front?: number | null;
  /** Turn the Legend to face the aim. */
  face: (aim: number) => void;
  /** Play an attack/cast on the Legend; `melee` says where to draw the swing; `attackId` is the basic attack's or the skill's id. */
  onAction: (kind: "attack" | "cast", aim: number, melee: { range: number; arc: number } | null, attackId: string) => void;
  onSkillError: (message: string) => void;
  lastDescendAt: { current: number };
}) {
  const { conn, classId, input, pos, face, onAction, onSkillError, lastDescendAt } = opts;
  const front = opts.front ?? null;
  const st = conn.state;
  const me = conn.me;
  if (!me?.alive || !conn.online) return;
  const now = performance.now();

  const basic = BASIC_ATTACKS[classId];
  if ((input.attackHeld || now - input.attackQueuedAt < 250) && conn.isReady(basic.id)) {
    input.attackQueuedAt = -Infinity;
    const aim = chooseAim(st, pos, reachOf(classId), input, front);
    conn.readyAt.set(basic.id, now + basic.cooldown * 1000);
    conn.attack(aim);
    face(aim);
    onAction("attack", aim, basic.shape.kind === "melee" ? basic.shape : null, basic.id);
  }

  const skillId = input.skillQueued;
  if (skillId) {
    input.skillQueued = null;
    const def = SKILL_COMBAT[skillId];
    if (def && conn.isReady(skillId)) {
      const aim = chooseAim(st, pos, skillReach(skillId) || reachOf(classId), input, front);
      const e = def.effect;
      if (e.kind === "attack" || e.kind === "chain" || e.kind === "line" || e.kind === "zone" || e.kind === "wall") face(aim);
      const dist = e.kind === "zone" && e.castRange > 0 ? aimDistance(st, pos, aim, e.castRange, input) : e.kind === "wall" // between the Legend and what's coming
          ? Math.max(1.5, aimDistance(st, pos, aim, e.castRange + 1.5, input) - 1.5)
          : undefined;
      void conn.skill(skillId, aim, dist).then((r) => {
        if (!r.ok) {
          onSkillError(r.error);
          return;
        }
        conn.readyAt.set(skillId, performance.now() + def.cooldown * 1000);
        const shape = def.effect.kind === "attack" ? def.effect.attack.shape : null;
        onAction(def.effect.kind === "attack" ? "attack" : "cast", aim, shape?.kind === "melee" ? shape : null, skillId);
      });
    }
  }

  // Walking into the open doorway takes the stairs down.
  if (st?.exitOpen && st.phase === "cleared" && atExit(arenaFor(st.floor), pos.x, pos.z) && now - lastDescendAt.current > 1200) {
    lastDescendAt.current = now;
    // In a party only the run leader opens the way down; say so to the others.
    void conn.descend().then((r) => !r.ok && onSkillError(r.error));
  }
}
