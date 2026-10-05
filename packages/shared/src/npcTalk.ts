// Talking to Aetheria's Denizens. A Legend standing next to a Denizen can ask
// a short question; the game server answers in that Denizen's voice (Claude
// Haiku, with a curated summary of what they'd know), or with a scripted line
// when the daily caps are reached or the model can't be reached. The client
// only sends the question and shows the answer.
//
// Also here: the short lines Denizens say to themselves now and then
// (placeholders, docs/decisions.md), shown in speech bubbles by the client.

import type { NpcId } from "./economy";

export const NPC_TALK_LIMITS = {
  /** Longest question, in characters. */
  maxQuestion: 160,
  /** Questions one Legend can ask per day (midnight WAT to midnight WAT), across all Denizens. */
  perPlayerDaily: 15,
  /** Questions answered by the model per day for everyone together; the rest get scripted replies. */
  globalDaily: 1000,
  /** Smallest gap between two questions from one Legend. */
  minGapMs: 2500,
} as const;

/** Client → server (room.request in Aetheria). */
export interface NpcAskRequest {
  npcId: NpcId;
  text: string;
}

/**
 * The answer. `source` says where it came from: "ai" (the model), "scripted"
 * (a fallback line: caps reached, model unavailable, or a question the
 * Denizen won't answer). `left` is how many questions this Legend has left today.
 */
export type NpcAskResponse =
  | { ok: true; npcId: NpcId; question: string; answer: string; source: "ai" | "scripted"; left: number }
  | { ok: false; error: string; left?: number };

/** Client → server: how many questions are left today (opening the panel). */
export type NpcTalkStatus = { left: number; perDay: number };

export const NPC_TALK_MESSAGES = {
  ask: "npc:ask",
  status: "npc:status",
} as const;

/**
 * Lines a Denizen says aloud now and then, in a speech bubble. Placeholders
 * written for this edition (canon gives none); the owner may replace them.
 * `greet` lines are said to a Legend who walks up; `call` lines (the Market
 * Trader) are called out to passers-by.
 */
export const NPC_AMBIENT_LINES: Record<NpcId, { idle: string[]; greet: string[]; call?: string[] }> = {
  kaelan: {
    idle: [
      "Again. The blade remembers what the arm forgets.",
      "Footwork first. A sword is only as fast as the feet beneath it.",
      "Nine in ten sword skills I can teach. The tenth you find yourself.",
      "Breathe out on the cut. Never in.",
      "The guild tournament waits for no one who skips their forms.",
    ],
    greet: ["You have the stance of a beginner. Good. Beginners still listen.", "Come to train, Legend? Show me your guard."],
  },
  thalorin: {
    idle: [
      "Mana flows like water. Shape the vessel, not the stream.",
      "Fire, frost, storm, stone. Each answers a different patience.",
      "Hmm. The third ring of this circle is drifting again.",
      "Every spell is a sentence. Most students mumble.",
      "Steady now. A rushed circle is a broken circle.",
    ],
    greet: ["Ah, a new mind. Do try not to set the tower alight.", "Welcome to the Tower. Mind the circles on the floor."],
  },
  rorik: {
    idle: [
      "Line up! Shoulders square, eyes forward!",
      "Fists up. Your guard is your shield when the sword is gone.",
      "A plan survives until the first blow. Train for the second.",
      "Again! Terra will not wait for you to be ready.",
      "Sloppy. Ten more, and mean it this time.",
    ],
    greet: ["Stand straight when you report, Legend.", "Fresh recruit? Good. I have drills for that."],
  },
  "market-trader": {
    idle: [
      "Potions stacked, boots polished, charms all in a row.",
      "Hmm, the red ones sell faster on Terra days.",
      "One more crate and the stall is perfect.",
      "Prices are fair, and fairer still for a silver tongue.",
    ],
    greet: ["Welcome, welcome! Have a look, no charge for looking.", "A Legend with an eye for quality! Step closer."],
    call: [
      "Potions! Fresh potions for the Portal Gate!",
      "Heading to Terra? Don't go without a Health Potion!",
      "Boots, caps and charms! Gear for your first floors!",
      "Fair prices here, friend! Merchants pay even less!",
    ],
  },
};

/** Scripted replies, used when the model isn't available or a cap is reached. In each Denizen's voice. */
export const NPC_FALLBACK_LINES: Record<NpcId, { busy: string[]; refuse: string[] }> = {
  kaelan: {
    busy: [
      "Not now. I am mid-form. Come back tomorrow and ask again.",
      "Enough questions for today. Let your blade do the asking.",
    ],
    refuse: ["That is not a question for a swordsman. Ask me of the blade.", "Some paths I will not walk with you. Ask me of swords."],
  },
  thalorin: {
    busy: [
      "My circles need tending. Return tomorrow and I shall answer.",
      "The Tower has heard enough questions for one day. Rest your mind.",
    ],
    refuse: [
      "Some knowledge is sealed for good reason. Ask me of spellcraft instead.",
      "That is not a door I will open for you. Ask me of mana and the elements.",
    ],
  },
  rorik: {
    busy: ["Drills first, questions tomorrow. Dismissed.", "I've answered enough for one day. Back in line, Legend."],
    refuse: ["Not your concern, recruit. Ask me about fighting.", "That's above your rank and mine. Ask me about tactics."],
  },
  "market-trader": {
    busy: [
      "Busy, busy! Come back tomorrow and I'll chat all you like.",
      "My voice is spent for today, friend. The wares still speak for themselves!",
    ],
    refuse: ["Ha! I sell potions, not secrets.", "That's not on my shelves, friend. Potions? Boots?"],
  },
};
