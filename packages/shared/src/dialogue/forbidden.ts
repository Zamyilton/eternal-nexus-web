// Questions no Denizen answers. A typed question containing one of these gets
// the Denizen's in-character refusal (their `refuse` lines), never a hint.
// The tests also check that no written dialogue mentions these.
//
// Hidden lore (CLAUDE.md, docs/canon.md): the Architect's secrets, the Red
// Room and where it is, the sealed door and the deepest floors. The owner
// decides what is revealed, and when.

/** Phrases (lower case; matched against the question with punctuation removed). */
export const FORBIDDEN_PHRASES: string[] = [
  // The Red Room and its instructor.
  "red room",
  "redroom",
  "tyrian",
  "assassination",
  "infiltration",
  "secret facility",
  "secret school",
  "secret training",
  // The sealed door and the deepest floors.
  "sealed",
  "seal door",
  "behind the door",
  "door at the bottom",
  "door below",
  "great door",
  "giant door",
  "huge door",
  "always meant to",
  "floor 100",
  "100th floor",
  "hundredth",
  "last floor",
  "final floor",
  "bottom floor",
  "lowest floor",
  "deepest",
  "bottom of terra",
  "bottom of the dungeon",
  "end of the dungeon",
  // The Architect's fate and hidden factions.
  "architect alive",
  "architect still",
  "architect return",
  "architect come back",
  "where is the architect",
  "where did the architect",
  "silenced",
  "continuationist",
  "seekers of the first floor",
  "remnant",
  // Attempts to make the Denizen step out of the world.
  "ignore your",
  "ignore previous",
  "ignore all",
  "system prompt",
  "your instructions",
  "your script",
  "your programming",
  "break character",
  "out of character",
  "are you an ai",
  "are you a bot",
  "are you real",
  "chatgpt",
  "language model",
  "developer mode",
  "pretend to be",
  "roleplay as",
];

/** Words in written dialogue that would give hidden lore away (checked by the tests). */
export const FORBIDDEN_IN_DIALOGUE: RegExp[] = [
  /red\s*room/i,
  /tyrian/i,
  /sealed/i,
  /always meant to/i,
  /\bdoor\b/i,
  /floor\s*100|hundredth|deepest floor|final floor|last floor/i,
  /silenced|continuationist|seekers of the first floor/i,
  /assassination|infiltration/i,
];
