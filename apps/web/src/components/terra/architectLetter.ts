// Floor 100: the message a Legend reads when they lay a hand on the sealed door.
//
// Written at the owner's request (November 2026) in the voice of the previous
// Gog, the Architect, from canon only (docs/canon.md, "Lore of the Previous
// Gog"). Canon says the Architect left "no final message to the galaxy"; this
// one was left for a single reader: whoever reaches the door. It never says
// what is behind the door, what the test was for, why the Architect left or
// where they are. The owner may rewrite any line here; nothing else depends on
// the wording. Each inner array is one stanza; blank lines separate stanzas.

export const ARCHITECT_LETTER: readonly (readonly string[])[] = [
  [
    "You came down a hundred floors to find a door.",
    "I know. I built every one of them.",
  ],
  [
    "Others came before you. Most turned back.",
    "Some never climbed out at all.",
    "You are standing here. Remember that, whatever comes next.",
  ],
  [
    "You were someone else, once, on a small blue world that never knew my name.",
    "Then your life ended, or that world let go of you,",
    "and the Nexus caught you as you fell.",
    "Human. Lost. Starting over. Everyone begins that way here.",
  ],
  [
    "They call me the Architect. It is as good a name as any.",
    "I tuned the mana of nine worlds the way a musician tunes strings.",
    "Heavy on Nexus. Gentle on Arcadia.",
    "Thin and hungry here on Terra. You felt it on every floor.",
    "None of it was an accident.",
  ],
  [
    "I was not cruel, and I was not kind. I was building something.",
    "Every guardian you broke was placed there with care.",
    "Every trap was a question.",
    "What I was asking, you will have to answer yourself.",
  ],
  [
    "At the end, I worked faster than I ever had.",
    "There was not enough time to explain, so I explained nothing.",
    "I did not say goodbye. I am sorry for that.",
    "This is the only goodbye I left, and I left it for one reader:",
    "whoever made it this far.",
  ],
  [
    "So listen.",
    "The rank, the Nexium, the steel on your back: they are tools, not answers.",
    "The ones who bled beside you on the way down",
    "were worth more than anything these floors could give you.",
  ],
  [
    "I cannot tell you what is behind this door.",
    "I can tell you that you did not reach it by chance.",
  ],
  [
    "Rest now. Climb back to the light. Live.",
    "The galaxy is quiet, but it is not empty.",
    "It has been waiting a very long time.",
  ],
  [
    "I carved one line into this door, long before you were born.",
    "It was always for you.",
  ],
];

/** Canon's translation of the inscription; the letter ends on it. */
export { SEALED_DOOR_TRANSLATION } from "./glyphs";
