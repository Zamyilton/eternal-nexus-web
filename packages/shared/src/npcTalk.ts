// Talking to Aetheria's Denizens. A Legend standing next to a Denizen picks a
// question from their menu or types one; the game server answers in that
// Denizen's voice from the written dialogue (dialogue/), fitted to the Legend.
// The client only sends the choice or the typed words and shows the answer,
// so the answering side can change (a smarter engine later) without touching
// the UI.

import type { DialogueOption } from "./dialogue/types";
import type { NpcId } from "./economy";
import type { CivilianId } from "./town/civilians";
export type NpcSpeakerId = NpcId | CivilianId;

export const NPC_TALK_LIMITS = {
  /** Longest typed question, in characters. */
  maxQuestion: 150,
  /** Smallest gap between two typed questions from one Legend. */
  minGapMs: 1200,
  /** Menu choices and questions together, per Legend, per 10 seconds. */
  burst: 12,
} as const;

/**
 * Client → server (room.request in Aetheria). Send nothing but `npcId` to
 * open the conversation (the greeting and the menu), a `topicId` for a menu
 * choice, or `text` for a typed question.
 */
export interface NpcTalkRequest {
  npcId: NpcSpeakerId;
  topicId?: string;
  text?: string;
}

export type NpcTalkResponse =
  | {
      ok: true;
      npcId: NpcId;
      /** What the Legend asked, as it should appear in the conversation (null when opening). */
      asked: string | null;
      answer: string;
      /** greeting, topic (menu choice), matched (typed), unknown or refused. */
      result: "greeting" | "topic" | "matched" | "unknown" | "refused";
      /** Follow-up questions for this answer. */
      next: DialogueOption[];
      /** The Denizen's opening menu. */
      menu: DialogueOption[];
    }
  | { ok: false; error: string };

export const NPC_TALK_MESSAGES = {
  talk: "npc:talk",
} as const;
