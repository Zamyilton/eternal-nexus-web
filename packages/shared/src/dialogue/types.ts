// The shape of a Denizen's dialogue. Each Denizen has one data file in this
// folder (kaelan.ts, thalorin.ts, rorik.ts, lyanna.ts, marketTrader.ts, reallocator.ts,
// blacksmith.ts). To add or change
// what they say, edit only those files:
//
//   topics    the questions a Legend can pick from the menu, or type.
//             - id:       a short unique name, used for follow-ups.
//             - ask:      the question as it appears on the menu button.
//             - keywords: words and phrases a typed question can contain to reach
//                         this answer. Synonyms are handled for you (synonyms.ts:
//                         "train", "learn" and "skill" all count as "teach"), so
//                         list the main word once. A phrase ("portal gate")
//                         counts double when all its words appear together.
//             - answer:   what the Denizen says. Either one text, or a list of
//                         variants checked top to bottom: the first whose `when`
//                         fits the Legend is used (put the general one last,
//                         without `when`). A text can be a list too, and one is
//                         picked at random.
//             - next:     follow-up questions offered after the answer (topic ids).
//             - menu:     false keeps a topic out of the opening menu (follow-ups only).
//             - show:     offer the topic only to Legends it fits.
//   greeting  said when a Legend opens the conversation.
//   unknown   the in-character "I don't know about that" replies.
//   refuse    said when a Legend asks about hidden matters (forbidden.ts) or
//             tries to make the Denizen break character. Never hint at details.
//   ambient   lines said aloud in a speech bubble now and then (idle), to a
//             Legend who walks up (greet), and called to passers-by (call).
//
// Texts can use these placeholders, filled in for the Legend talking:
//   {name}          the Legend's name            {class}       Swordsman, Mage or Merchant
//   {level}         their level                  {rank}        their Martial Arts rank
//   {checkpoint}    highest checkpoint floor     {nextBoss}    the next guardian's floor
//   {missionsLeft}  daily missions not done yet  {nextMission} the first unfinished mission
//   {skills}        what this Denizen teaches the Legend's class, with prices
//   {wares}         what this Denizen sells, with prices
//   {fee}           the Stat Reallocator's fee at the Legend's level
//
// Never write anything about the Architect beyond common hearsay, the Red
// Room or where it is, the sealed door, or what lies on the deepest floors.
// The tests check every line for these.

import type { ClassId } from "../classes";
import type { NpcId } from "../economy";

/** Who a line or topic is for. Every field given must fit. */
export interface When {
  /** The Legend's class (one or several). */
  class?: ClassId | ClassId[];
  /** Highest checkpoint floor reached is at least / at most this (0 = none yet). */
  minCheckpoint?: number;
  maxCheckpoint?: number;
  minLevel?: number;
  maxLevel?: number;
  /** Today's daily missions: some still open, all done. */
  missions?: "open" | "done";
  /** Has (true) or hasn't (false) learned a skill this Denizen teaches. */
  trained?: boolean;
}

/** One text, or several to pick from at random. */
export type Text = string | string[];

/** An answer: plain, or only for Legends it fits. */
export type Line = Text | { when: When; text: Text };

export interface Topic {
  id: string;
  ask: string;
  keywords: string[];
  answer: Line[];
  next?: string[];
  menu?: boolean;
  show?: When;
}

export interface NpcDialogue {
  npcId: NpcId;
  greeting: Line[];
  topics: Topic[];
  unknown: Text;
  refuse: Text;
  ambient: { idle: string[]; greet: string[]; call?: string[] };
}

/** What the answers can depend on (filled in by the game server). */
export interface DialogueContext {
  name: string;
  classId: ClassId;
  level: number;
  /** Martial Arts rank name. */
  rank: string;
  checkpointFloor: number;
  /** Today's missions that aren't done, as labels ("Clear 3 floors"). */
  openMissions: string[];
  /** How many missions today (0 if none drawn yet). */
  missionCount: number;
  /** Skill ids the Legend has learned. */
  skills: string[];
}

/** A question the Legend can pick next. */
export interface DialogueOption {
  id: string;
  label: string;
}
