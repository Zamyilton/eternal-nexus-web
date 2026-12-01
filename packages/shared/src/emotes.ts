// Emotes, crouching, sitting and the dodge roll: what a Legend can do with
// their body besides walking. Shared by the web client (animations, the emote
// wheel) and the game server (which checks them and tells everyone else).
//
// The KayKit Character Animations pack provides wave, cheer, taunt, sitting
// (on the floor or a seat), lying down, push-ups and sit-ups. It has no salute
// or bow; those two are keyframed by the client (apps/web avatar/moves.ts).

/** A held pose with a way in and a way out. "sitChair" is only for seats (benches); the others are emotes. */
export type PostureId = "sitFloor" | "sitChair" | "lie" | "pushUps" | "sitUps";

export type EmoteId = "wave" | "cheer" | "salute" | "bow" | "beckon" | "taunt" | "rally" | "sit" | "lie" | "pushUps" | "sitUps";

export interface EmoteDef {
  id: EmoteId;
  name: string;
  /** once: plays and ends by itself; hold: a posture held until the Legend moves. */
  kind: "once" | "hold";
  /** How long a "once" emote lasts, seconds (the server clears it after). */
  seconds: number;
  posture?: PostureId;
}

export const EMOTES: Record<EmoteId, EmoteDef> = {
  wave: { id: "wave", name: "Wave", kind: "once", seconds: 2.1 },
  cheer: { id: "cheer", name: "Cheer", kind: "once", seconds: 1.6 },
  salute: { id: "salute", name: "Salute", kind: "once", seconds: 1.7 },
  bow: { id: "bow", name: "Bow", kind: "once", seconds: 1.9 },
  beckon: { id: "beckon", name: "Beckon", kind: "once", seconds: 1.4 },
  taunt: { id: "taunt", name: "Taunt", kind: "once", seconds: 1.1 },
  /** Battle cry: a raised fist while the Legend calls out their catchphrase (voices.ts), heard by those nearby. */
  rally: { id: "rally", name: "Battle cry", kind: "once", seconds: 2.4 },
  sit: { id: "sit", name: "Sit", kind: "hold", seconds: 0, posture: "sitFloor" },
  lie: { id: "lie", name: "Lie down", kind: "hold", seconds: 0, posture: "lie" },
  pushUps: { id: "pushUps", name: "Push-ups", kind: "hold", seconds: 0, posture: "pushUps" },
  sitUps: { id: "sitUps", name: "Sit-ups", kind: "hold", seconds: 0, posture: "sitUps" },
};

/** Order around the emote wheel (clockwise from the top). */
export const EMOTE_WHEEL: EmoteId[] = ["wave", "cheer", "salute", "bow", "beckon", "taunt", "rally", "sit", "lie", "pushUps", "sitUps"];

export const isEmoteId = (v: unknown): v is EmoteId => typeof v === "string" && Object.prototype.hasOwnProperty.call(EMOTES, v);

/** Least time between two emotes from one Legend, ms (the server refuses quicker ones). */
export const EMOTE_COOLDOWN_MS = 600;

/** Crouched walking (sneaking) speed, metres per second. */
export const CROUCH_SPEED = 1.5;

/**
 * The dodge roll: a quick burst of `distance` metres over `seconds`, untouchable
 * for the first `invulnerable` seconds, then `cooldown` seconds before the
 * next. The server checks the cooldown and allows the extra distance; in
 * Terra it also makes the Legend untouchable for that moment.
 */
export const DODGE = { distance: 3, seconds: 0.45, invulnerable: 0.35, cooldown: 1.2 } as const;

/** Which way a roll goes, relative to where the Legend faces (it picks the animation). */
export type DodgeKind = "forward" | "back" | "left" | "right";
export const isDodgeKind = (v: unknown): v is DodgeKind => v === "forward" || v === "back" || v === "left" || v === "right";

/** Which way a roll in world direction `dir` goes for a Legend facing `rotY` (both radians, 0 = +Z). */
export function dodgeKindOf(rotY: number, dir: number): DodgeKind {
  const d = Math.atan2(Math.sin(dir - rotY), Math.cos(dir - rotY));
  if (Math.abs(d) <= Math.PI / 4) return "forward";
  if (Math.abs(d) >= (3 * Math.PI) / 4) return "back";
  return d > 0 ? "left" : "right";
}

/** Client → server: start an emote (answered with {@link EmoteResponse}). */
export interface EmoteRequest {
  emote: EmoteId;
}
export type EmoteResponse = { ok: true } | { ok: false; error: string };

/** Client → server: roll in world direction `dir` (fire-and-forget; the server ignores one too soon). */
export interface DodgeMessage {
  dir: number;
  kind: DodgeKind;
}

/** Client → server (Aetheria): sit on a seat (answered with {@link SitResponse}). */
export interface SitRequest {
  seatId: string;
}
export type SitResponse = { ok: true; x: number; z: number; rotY: number } | { ok: false; error: string };

/** How close (metres) a Legend must be to a seat to sit on it. */
export const SEAT_REACH = 1.8;
