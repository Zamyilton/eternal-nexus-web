import type { DodgeKind, EmoteId } from "@eternal-nexus/shared";
import type { MoveName } from "./moves";

// Which move (moves.ts) plays for each quick emote and each way of rolling,
// for the player's own Legend and everyone else's alike.

/** The move each emote plays (moves.ts), for the quick ones. */
export const EMOTE_MOVE: Partial<Record<EmoteId, MoveName>> = {
  wave: "wave",
  cheer: "cheer",
  salute: "salute",
  bow: "bow",
  beckon: "beckon",
  taunt: "taunt",
  // Battle cry: fists up while the catchphrase rings out (voice.ts).
  rally: "taunt",
};
/** The roll each direction plays. */
export const DODGE_MOVE: Record<DodgeKind, MoveName> = { forward: "dodge", back: "dodgeBack", left: "dodgeLeft", right: "dodgeRight" };
