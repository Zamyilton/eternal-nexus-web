"use client";

// E2E tests only (NEXT_PUBLIC_E2E=1, never in a deployed build): plays the
// run like a person would, by pushing the joystick and pressing Attack, the
// skill buttons and potions. It never touches game state; the server still
// decides everything. Driven by the same scripted bot as the server tests.

import { DungeonBot, MONSTERS, arenaFor, type ClassId } from "@eternal-nexus/shared";
import type { TerraConnection } from "@/lib/terra";
import type { Controls } from "../play/controls";
import type { CombatInput } from "./combatInput";

export function startAutopilot(opts: {
  conn: TerraConnection;
  controls: Controls;
  input: CombatInput;
  classId: ClassId;
  skills: string[];
  potions: number;
  drink: (itemId: string) => void;
}): () => void {
  const { conn, controls, input, classId } = opts;
  const bot = new DungeonBot(classId, opts.skills, opts.potions);
  let last = performance.now();
  const id = setInterval(() => {
    const st = conn.state;
    const me = conn.me;
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!st || !me || !st.floor) return;
    const monsters: Array<{ x: number; z: number; radius: number; kind: string; active: boolean }> = [];
    st.monsters.forEach((m) =>
      monsters.push({
        x: m.x,
        z: m.z,
        radius: MONSTERS[m.kind as keyof typeof MONSTERS]?.radius ?? 0.5,
        kind: m.kind,
        active: m.anim !== "dead" && m.anim !== "spawn" && m.y < 1.5,
      }),
    );
    const marks: Array<{ shape: string; x: number; z: number; r: number; len: number; width: number; angle: number }> = [];
    st.marks.forEach((k) => marks.push(k));
    const shots: Array<{ hostile: boolean; x: number; z: number; vx: number; vz: number }> = [];
    st.shots.forEach((s) => shots.push(s));
    const chests: Array<{ x: number; z: number; opened: boolean }> = [];
    st.chests.forEach((c) => chests.push(c));
    const a = bot.think({ arena: arenaFor(st.floor), phase: st.phase, exitOpen: st.exitOpen, me, monsters, marks, shots, chests }, dt);

    // Joystick toward where the bot wants to be, relative to the camera (as a thumb would).
    if (a.move) {
      const dx = a.move.x - me.x;
      const dz = a.move.z - me.z;
      const len = Math.hypot(dx, dz) || 1;
      const fx = -Math.sin(controls.camera.yaw);
      const fz = -Math.cos(controls.camera.yaw);
      controls.stick.x = (dx * -fz + dz * fx) / len;
      controls.stick.y = (dx * fx + dz * fz) / len;
      controls.sprintToggle = true;
    } else {
      controls.stick.x = 0;
      controls.stick.y = 0;
    }
    input.attackHeld = a.attack !== null;
    if (a.skill) input.skillQueued = a.skill.id;
    if (a.potion) opts.drink(a.potion);
  }, 50);
  return () => {
    clearInterval(id);
    controls.stick.x = 0;
    controls.stick.y = 0;
    input.attackHeld = false;
  };
}
