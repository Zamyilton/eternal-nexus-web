// Messages between the web client and the Terra dungeon room (apps/server).
// The server runs the fight: it decides every hit, death and reward. The
// client sends where its Legend is and which attack, skill or potion it used.

import type { MoveMessage } from "../protocol";
import type { ProgressDoc } from "../legend";

export const TERRA_ROOM = "terra";

/** Join options. `party` groups Legends into one room (Phase 4); today it's the Legend's own id. */
export interface TerraJoinOptions {
  /** Floor to start on: 1, or the Legend's checkpoint. */
  start: number;
}

/** Seconds a dropped connection has to come back before the run is forfeit. */
export const RECONNECT_SECONDS = 20;

export const DUNGEON_MESSAGES = {
  hello: "hello",
  move: "move",
  attack: "attack",
  skill: "skill",
  potion: "potion",
  descend: "descend",
  leave: "leave",
  snap: "snap",
  fx: "fx",
  cooldown: "cooldown",
} as const;

export type { MoveMessage };

/** Client → server: use the basic attack, aimed at a world angle (radians, 0 = +z/south, like rotY). */
export interface AttackMessage {
  aim: number;
}
export interface SkillMessage {
  skillId: string;
  aim: number;
}
/** Request: drink a potion from the bag. Answered with {@link PotionResponse}. */
export interface PotionRequest {
  itemId: string;
}
export type PotionResponse = { ok: true; inventory: Record<string, number> } | { ok: false; error: string };

/** Answer to a skill request (attacks are fire-and-forget). */
export type SkillResponse = { ok: true } | { ok: false; error: string };

/** Request: go down to the next floor (only once the floor is cleared). */
export type DescendResponse = { ok: true } | { ok: false; error: string };

/** Request: leave Terra and bank the run (only when no monsters are left, or after falling, with nothing to bank). */
export type LeaveResponse = { ok: true; banked: number; progress: ProgressDoc } | { ok: false; error: string };

/** Answer to "hello": what this Legend brings into the fight. */
export interface DungeonWelcome {
  runId: string;
  /** This Legend's key in the room state's `legends` map. */
  playerId: string;
  startFloor: number;
  /** Nexium paid at the Portal Gate (0 if waived). */
  portalFee: number;
  skills: string[];
  inventory: Record<string, number>;
  progress: ProgressDoc;
}

/** Server → one client: a cooldown started (seconds), so the HUD can show it. */
export interface CooldownMessage {
  id: string;
  seconds: number;
}

/** Server → everyone: what happened this tick, for hit feedback. */
export type CombatEvent =
  /** Something took damage. */
  | { t: "dmg"; id: string; amount: number; crit: boolean; x: number; z: number; player: boolean }
  /** A Legend's shield or guard soaked a hit. */
  | { t: "block"; id: string; x: number; z: number }
  /** A Legend swung or fired (for their animation). */
  | { t: "swing"; id: string; attack: string }
  /** A monster struck or fired (for its animation). */
  | { t: "mattack"; id: string }
  | { t: "death"; id: string; x: number; z: number }
  | { t: "loot"; amount: number; x: number; z: number; id: string }
  | { t: "heal"; id: string; amount: number }
  | { t: "banner"; title: string; sub: string }
  | { t: "shake"; amount: number }
  /** A Legend fell: their uncollected rewards are lost. */
  | { t: "fell"; id: string; lost: number; by: string }
  /** Rewards were banked (checkpoint reached). */
  | { t: "banked"; id: string; amount: number; checkpoint: number };
