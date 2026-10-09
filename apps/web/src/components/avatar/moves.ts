// Procedural moves layered over the KayKit clips. The free Adventurers pack
// has no sword swings, spell casts or dodges, so those are keyframed here as
// small rotations of the rig's bones (in the character's own space: +Z ahead,
// +Y up, the character's right is -X), plus whole-body offsets (a lunge, a
// hop, a turn, a roll). Where the pack has a fitting clip (hit reactions,
// deaths, picking something up, reaching out) the move plays it underneath.
//
// Every move has a wind-up, an impact and a follow-through. `impact` is when
// the blow lands or the spell leaves (seconds), for effects to sync with.
//
// Angles are in degrees. Rotation order is Y·X·Z: Z swings a limb out to the
// side (−Z lifts the right arm outward, +Z the left), X swings it forward
// (−X) or back (+X), and Y then turns it around the vertical (+Y towards the
// character's left). For the spine, chest and head, +X leans forward and +Y
// turns left.

import type { ClipName } from "./legendParts";

export type BoneName =
  | "hips"
  | "spine"
  | "chest"
  | "head"
  | "upperarm.l"
  | "lowerarm.l"
  | "wrist.l"
  | "upperarm.r"
  | "lowerarm.r"
  | "wrist.r"
  | "upperleg.l"
  | "lowerleg.l"
  | "upperleg.r"
  | "lowerleg.r";

/** Parents before children, so offsets compose down the chain. */
export const POSE_BONES: BoneName[] = [
  "hips",
  "spine",
  "chest",
  "head",
  "upperarm.l",
  "lowerarm.l",
  "wrist.l",
  "upperarm.r",
  "lowerarm.r",
  "wrist.r",
  "upperleg.l",
  "lowerleg.l",
  "upperleg.r",
  "lowerleg.r",
];

export type Rot = readonly [x: number, y: number, z: number];

export interface Pose {
  bones?: Partial<Record<BoneName, Rot>>;
  /** Forward step (metres). */
  lunge?: number;
  /** Rise (metres; negative crouches the whole body a little). */
  lift?: number;
  /** Whole-body turn (degrees, + to the left). */
  turn?: number;
  /** Whole-body roll forward (degrees; 360 is a somersault). */
  flip?: number;
}

export interface PoseKey extends Pose {
  /** Seconds from the start of the move. */
  at: number;
  /** How the pose eases in from the previous key: smooth (default), snap (fast then settles: strikes), hold (no change). */
  ease?: "smooth" | "snap" | "linear";
}

export interface MoveDef {
  /** A pack clip to play underneath (played once, then back to the base animation). */
  clip?: ClipName;
  /** If the clip hasn't arrived yet (the extra clips load after the scene), play this move instead. */
  fallback?: MoveName;
  /** An emote: walking off ends it at once. */
  stopOnMove?: boolean;
  clipSpeed?: number;
  duration: number;
  /** When the blow lands or the spell leaves (seconds). */
  impact: number;
  /** Keys between the rest pose at 0 and the rest pose at `duration`. */
  keys: PoseKey[];
}

export type MoveName =
  // Kept for older callers: the pack's Throw and Use_Item clips.
  | "attack"
  | "cast"
  // Being hurt and getting out of the way.
  | "hit"
  | "hitHeavy"
  /** A blow caught on the guard. */
  | "blockHit"
  /** The dodge roll: forward (a somersault), back, or to either side. */
  | "dodge"
  | "dodgeBack"
  | "dodgeLeft"
  | "dodgeRight"
  // The class moves on the pack's combat clips: a full spinning slash, a leaping chop, a driving thrust,
  // a Mage's shot and raised blast, a fan of bolts, a hard kick.
  | "spin"
  | "leap"
  | "stab"
  | "magicShoot"
  | "magicRaise"
  | "fanShot"
  | "kickHard"
  // Swordsman.
  | "slash"
  | "slashBack"
  | "thrust"
  | "rising"
  | "guard"
  // Mage.
  | "bolt"
  | "channel"
  | "ward"
  | "conjure"
  // Merchant.
  | "shoot"
  | "luckyShot"
  | "trap"
  // Monsters.
  | "cleave"
  | "claw"
  | "slam"
  // Denizens.
  | "punch"
  | "punchLeft"
  | "point"
  | "callOut"
  | "beckon"
  | "nod"
  | "arrange"
  | "reach"
  | "hammer"
  // Growth: the level-up moment (and the Cheer emote).
  | "cheer"
  | "cheerSimple"
  // Emotes (emotes.ts in shared): waved, saluted, bowed, taunted.
  | "wave"
  | "waveSimple"
  | "salute"
  | "bow"
  | "taunt"
  // Commander Rorik's drills.
  | "kick";

/** Stances held for a while (blended in and out): guarding, a monster's wind-up, a Denizen's habits. */
export type StanceName =
  | "guarding"
  | "ready"
  | "fists"
  | "handsBehind"
  | "armsCrossed"
  | "windHeavy"
  | "windAim"
  | "windCast"
  | "windClaw"
  // Checking stats in public: the left hand held out, palm up, eyes on it.
  | "presentStats";

const R = (x: number, y = 0, z = 0): Rot => [x, y, z];

/* ---------- Emotes ---------- */

const EMOTE_MOVES = {
  wave: { clip: "wave", duration: 2.1, impact: 0.4, keys: [], fallback: "waveSimple", stopOnMove: true },
  // Until the pack's wave has loaded: a hand raised high and swung side to side.
  waveSimple: {
    stopOnMove: true,
    duration: 1.6,
    impact: 0.3,
    keys: [
      { at: 0.25, bones: { head: R(-4), "upperarm.r": R(-20, 0, -150), "lowerarm.r": R(-20), "wrist.r": R(0, 0, -20) } },
      { at: 0.55, bones: { head: R(-4), "upperarm.r": R(-20, 0, -150), "lowerarm.r": R(-45), "wrist.r": R(0, 0, 20) } },
      { at: 0.85, bones: { head: R(-4), "upperarm.r": R(-20, 0, -150), "lowerarm.r": R(-20), "wrist.r": R(0, 0, -20) } },
      { at: 1.15, bones: { head: R(-4), "upperarm.r": R(-20, 0, -150), "lowerarm.r": R(-45), "wrist.r": R(0, 0, 20) } },
    ],
  },
  // Heels together, the right hand snapped up to the brow, held, then down. (Not in the pack: keyframed here.)
  salute: {
    stopOnMove: true,
    duration: 1.7,
    impact: 0.3,
    keys: [
      {
        at: 0.3,
        ease: "snap",
        bones: { spine: R(-4), head: R(-6), "upperarm.r": R(-35, 40, -95), "lowerarm.r": R(-135), "wrist.r": R(0, 0, -25) },
        lift: 0.02,
      },
      {
        at: 1.25,
        bones: { spine: R(-4), head: R(-6), "upperarm.r": R(-35, 40, -95), "lowerarm.r": R(-135), "wrist.r": R(0, 0, -25) },
        lift: 0.02,
      },
    ],
  },
  // A courtly bow: the right hand to the heart, the left swept back, bending low from the waist.
  bow: {
    stopOnMove: true,
    duration: 1.9,
    impact: 0.6,
    keys: [
      { at: 0.25, bones: { "upperarm.r": R(-30, 45, 5), "lowerarm.r": R(-110), "upperarm.l": R(20, 0, 25) } },
      {
        at: 0.65,
        bones: {
          spine: R(30),
          chest: R(14),
          head: R(16),
          "upperarm.r": R(-45, 45, 5),
          "lowerarm.r": R(-110),
          "upperarm.l": R(35, 0, 35),
          "upperleg.r": R(-8),
        },
      },
      {
        at: 1.25,
        bones: {
          spine: R(30),
          chest: R(14),
          head: R(16),
          "upperarm.r": R(-45, 45, 5),
          "lowerarm.r": R(-110),
          "upperarm.l": R(35, 0, 35),
          "upperleg.r": R(-8),
        },
      },
    ],
  },
  taunt: { clip: "taunt", clipSpeed: 1, duration: 1.0, impact: 0.3, keys: [], fallback: "beckon", stopOnMove: true },
  kick: { clip: "kick", clipSpeed: 1.2, duration: 0.8, impact: 0.35, keys: [], fallback: "punch" },
} satisfies Partial<Record<MoveName, MoveDef>>;

export const MOVES: Record<MoveName, MoveDef> = {
  attack: { clip: "attack", clipSpeed: 1.8, duration: 0.6, impact: 0.25, keys: [] },
  // Whirlwind, Blade Dance: the pack's spinning slash turns the whole body once round, blade out.
  spin: { clip: "spinSlash", clipSpeed: 1.1, duration: 0.62, impact: 0.3, keys: [{ at: 0.1, bones: { "upperarm.l": R(-20, 0, 40) }, lift: -0.05 }] },
  // Leap Strike: up and forward, the blade brought down on landing (the dash carries the body).
  leap: {
    clip: "jumpChop",
    clipSpeed: 1.35,
    duration: 0.95,
    impact: 0.55,
    keys: [
      { at: 0.25, lift: 0.7 },
      { at: 0.5, ease: "snap", lift: 0 },
    ],
  },
  // Piercing Thrust: the pack's stab, quickened, with a step into it.
  stab: { clip: "stab", clipSpeed: 2, duration: 0.7, impact: 0.3, keys: [{ at: 0.28, ease: "snap", lunge: 0.35 }, { at: 0.5, lunge: 0.1 }] },
  // Mage spells from the hand: the pack's shot (bolts, lances, orbs).
  magicShoot: { clip: "magicShoot", clipSpeed: 1.6, duration: 0.55, impact: 0.22, keys: [] },
  // A raised blast in front (Repulse, Gust, Tidal Wave, Radiant Burst, Withering Grasp).
  magicRaise: { clip: "magicRaise", clipSpeed: 2.2, duration: 0.85, impact: 0.42, keys: [] },
  // Fan of Bolts: a braced two-handed shot.
  fanShot: { clip: "gunShoot", clipSpeed: 1.5, duration: 0.65, impact: 0.18, keys: [{ at: 0.18, ease: "snap", lunge: -0.12 }] },
  // Flash Kick: the drill kick, harder (falls back to a punch until the extra clips arrive).
  kickHard: { clip: "kick", clipSpeed: 1.5, duration: 0.65, impact: 0.28, keys: [{ at: 0.25, ease: "snap", lunge: 0.2 }], fallback: "punch" },
  cast: { clip: "cast", clipSpeed: 1.6, duration: 0.8, impact: 0.35, keys: [] },

  hit: {
    clip: "hit",
    clipSpeed: 1.5,
    duration: 0.42,
    impact: 0,
    keys: [
      { at: 0.06, ease: "snap", bones: { spine: R(-14), head: R(-12, 8) }, lunge: -0.12 },
      { at: 0.22, bones: { spine: R(-5), head: R(-4) }, lunge: -0.08 },
    ],
  },
  hitHeavy: {
    clip: "hitB",
    clipSpeed: 1.3,
    duration: 0.6,
    impact: 0,
    keys: [
      { at: 0.07, ease: "snap", bones: { spine: R(-12, -8), head: R(-12, 10) }, lunge: -0.18 },
      { at: 0.3, bones: { spine: R(-5) }, lunge: -0.14 },
    ],
  },

  blockHit: {
    clip: "blockHit",
    clipSpeed: 1.6,
    duration: 0.55,
    impact: 0,
    keys: [{ at: 0.08, ease: "snap", lunge: -0.1 }],
  },

  // A forward roll: tucked, a full turn, back on the feet.
  dodge: {
    duration: 0.55,
    impact: 0.27,
    keys: [
      {
        at: 0.08,
        ease: "snap",
        bones: {
          spine: R(18),
          chest: R(10),
          head: R(20),
          "upperarm.l": R(-60, 0, -10),
          "upperarm.r": R(-60, 0, 10),
          "upperleg.l": R(-70),
          "upperleg.r": R(-70),
          "lowerleg.l": R(90),
          "lowerleg.r": R(90),
        },
        lift: -0.2,
        flip: 30,
      },
      {
        at: 0.38,
        ease: "linear",
        bones: {
          spine: R(35),
          chest: R(20),
          head: R(25),
          "upperarm.l": R(-70, 0, -10),
          "upperarm.r": R(-70, 0, 10),
          "upperleg.l": R(-95),
          "upperleg.r": R(-95),
          "lowerleg.l": R(120),
          "lowerleg.r": R(120),
        },
        lift: -0.15,
        flip: 330,
      },
      {
        at: 0.48,
        bones: { spine: R(10), "upperleg.l": R(-20), "upperleg.r": R(-20), "lowerleg.l": R(30), "lowerleg.r": R(30) },
        flip: 360,
      },
    ],
  },

  // Dodging back or to the side: the pack's quick hops, low and leaning away.
  dodgeBack: {
    clip: "dodgeBack",
    clipSpeed: 0.9,
    duration: 0.45,
    impact: 0.2,
    keys: [{ at: 0.15, bones: { spine: R(-10), head: R(-8) }, lift: -0.06 }],
  },
  dodgeLeft: {
    clip: "dodgeLeft",
    clipSpeed: 0.9,
    duration: 0.45,
    impact: 0.2,
    keys: [{ at: 0.15, bones: { spine: R(0, 0, -12) }, lift: -0.06 }],
  },
  dodgeRight: {
    clip: "dodgeRight",
    clipSpeed: 0.9,
    duration: 0.45,
    impact: 0.2,
    keys: [{ at: 0.15, bones: { spine: R(0, 0, 12) }, lift: -0.06 }],
  },

  /* ---------- Swordsman ---------- */

  // Forehand: the blade drawn back over the right shoulder, then cut across, right to left.
  slash: {
    duration: 0.44,
    impact: 0.14,
    keys: [
      {
        at: 0.09,
        bones: {
          spine: R(-4, -25),
          chest: R(0, -18),
          "upperarm.r": R(-20, -25, -115),
          "lowerarm.r": R(-70),
          "wrist.r": R(-20),
          "upperarm.l": R(-25, 0, 25),
          "upperleg.r": R(10),
          "upperleg.l": R(-12),
        },
        lift: -0.04,
      },
      {
        at: 0.15,
        ease: "snap",
        bones: {
          spine: R(8, 28),
          chest: R(4, 22),
          "upperarm.r": R(-85, 75, -10),
          "lowerarm.r": R(-10),
          "upperarm.l": R(-10, 0, 30),
          "upperleg.r": R(-18),
          "upperleg.l": R(14),
          "lowerleg.l": R(16),
        },
        lunge: 0.22,
        lift: -0.07,
      },
      {
        at: 0.27,
        bones: {
          spine: R(8, 36),
          chest: R(4, 22),
          "upperarm.r": R(-60, 100, 20),
          "lowerarm.r": R(-20),
          "upperleg.r": R(-10),
          "lowerleg.l": R(8),
        },
        lunge: 0.2,
        lift: -0.05,
      },
    ],
  },
  // Backhand: the return cut, left to right.
  slashBack: {
    duration: 0.44,
    impact: 0.14,
    keys: [
      {
        at: 0.09,
        bones: {
          spine: R(-2, 26),
          chest: R(0, 20),
          "upperarm.r": R(-70, 70, 30),
          "lowerarm.r": R(-70),
          "upperarm.l": R(-10, 0, 20),
          "upperleg.l": R(10),
        },
        lift: -0.03,
      },
      {
        at: 0.15,
        ease: "snap",
        bones: {
          spine: R(8, -30),
          chest: R(4, -24),
          "upperarm.r": R(-90, -45, 0),
          "lowerarm.r": R(-8),
          "wrist.r": R(110),
          "upperarm.l": R(-20, 0, 35),
          "upperleg.r": R(-16),
          "lowerleg.r": R(14),
          "upperleg.l": R(12),
        },
        lunge: 0.24,
        lift: -0.07,
      },
      {
        at: 0.27,
        bones: { spine: R(5, -26), chest: R(2, -16), "upperarm.r": R(-70, -80, -10), "lowerarm.r": R(-20), "wrist.r": R(100) },
        lunge: 0.2,
        lift: -0.04,
      },
    ],
  },
  // A straight lunge: blade drawn to the hip, driven ahead.
  thrust: {
    duration: 0.5,
    impact: 0.17,
    keys: [
      {
        at: 0.11,
        bones: {
          spine: R(-6, -18),
          "upperarm.r": R(30, 0, -25),
          "lowerarm.r": R(-95),
          "wrist.r": R(90),
          "upperarm.l": R(-40, 0, 30),
          "upperleg.r": R(12),
        },
        lunge: -0.08,
      },
      {
        at: 0.18,
        ease: "snap",
        bones: {
          spine: R(16, 10),
          chest: R(6),
          "upperarm.r": R(-85, 10, 0),
          "lowerarm.r": R(-5),
          "wrist.r": R(125),
          "upperarm.l": R(10, 0, 40),
          "upperleg.l": R(-35),
          "lowerleg.l": R(25),
          "upperleg.r": R(20),
        },
        lunge: 0.4,
        lift: -0.12,
      },
      {
        at: 0.32,
        bones: { spine: R(10, 6), "upperarm.r": R(-75), "wrist.r": R(120), "upperleg.l": R(-25), "lowerleg.l": R(18) },
        lunge: 0.35,
        lift: -0.08,
      },
    ],
  },
  // Rising Slash: drop low, then rip the blade up through the foe and rise with it.
  rising: {
    duration: 0.7,
    impact: 0.24,
    keys: [
      {
        at: 0.14,
        bones: {
          spine: R(22, -25),
          chest: R(10, -15),
          "upperarm.r": R(25, -10, -35),
          "lowerarm.r": R(-40),
          "upperarm.l": R(-30, 0, 30),
          "upperleg.l": R(-40),
          "lowerleg.l": R(60),
          "upperleg.r": R(-20),
          "lowerleg.r": R(50),
        },
        lift: -0.2,
      },
      {
        at: 0.25,
        ease: "snap",
        bones: {
          spine: R(-14, 15),
          chest: R(-10, 10),
          head: R(-15),
          "upperarm.r": R(-175, 30, -15),
          "lowerarm.r": R(-10),
          "wrist.r": R(150),
          "upperarm.l": R(-10, 0, 55),
          "upperleg.l": R(-10),
          "upperleg.r": R(15),
          "lowerleg.r": R(20),
        },
        lift: 0.3,
        lunge: 0.35,
      },
      {
        at: 0.42,
        bones: { spine: R(-8, 10), head: R(-8), "upperarm.r": R(-160, 20, -10), "wrist.r": R(140), "upperarm.l": R(-5, 0, 45) },
        lift: 0.12,
        lunge: 0.35,
      },
      { at: 0.58, bones: { spine: R(-2), "upperarm.r": R(-60, 10), "lowerarm.r": R(-30), "wrist.r": R(40) }, lunge: 0.3 },
    ],
  },
  // Guard Stance: the blade snapped across the body (then the stance holds it).
  guard: {
    duration: 0.5,
    impact: 0.12,
    keys: [
      {
        at: 0.12,
        ease: "snap",
        bones: {
          spine: R(8),
          "upperarm.r": R(-50, 35, -10),
          "lowerarm.r": R(-75),
          "wrist.r": R(90),
          "upperarm.l": R(-55, -35, 15),
          "lowerarm.l": R(-80),
          "upperleg.l": R(-25),
          "lowerleg.l": R(30),
          "upperleg.r": R(15),
        },
        lift: -0.1,
      },
      {
        at: 0.4,
        bones: {
          spine: R(6),
          "upperarm.r": R(-45, 30, -10),
          "lowerarm.r": R(-70),
          "wrist.r": R(90),
          "upperarm.l": R(-50, -35, 15),
          "lowerarm.l": R(-75),
        },
        lift: -0.06,
      },
    ],
  },

  /* ---------- Mage ---------- */

  // Staff bolt: a short push of the staff, the bolt leaves its head.
  bolt: {
    duration: 0.48,
    impact: 0.13,
    keys: [
      {
        at: 0.08,
        bones: {
          spine: R(-5, -12),
          "upperarm.r": R(-15, 0, -15),
          "lowerarm.r": R(-55),
          "wrist.r": R(50),
          "upperarm.l": R(-55, -30, 25),
          "lowerarm.l": R(-40),
        },
        lunge: -0.05,
      },
      {
        at: 0.14,
        ease: "snap",
        bones: {
          spine: R(10, 8),
          "upperarm.r": R(-70, 10, 0),
          "lowerarm.r": R(-15),
          "wrist.r": R(125),
          "upperarm.l": R(-30, 0, 30),
          "lowerarm.l": R(-20),
        },
        lunge: 0.12,
      },
      { at: 0.28, bones: { spine: R(4, 4), "upperarm.r": R(-55, 5), "lowerarm.r": R(-20), "wrist.r": R(95) }, lunge: 0.06 },
    ],
  },
  // Mana Bolt: both hands gather mana before a heavier release, with recoil.
  channel: {
    duration: 0.75,
    impact: 0.3,
    keys: [
      {
        at: 0.2,
        bones: {
          spine: R(-10, -15),
          chest: R(-6),
          head: R(-6),
          "upperarm.r": R(-10, 0, -30),
          "lowerarm.r": R(-60),
          "wrist.r": R(40),
          "upperarm.l": R(-70, -40, 40),
          "lowerarm.l": R(-35),
          "upperleg.r": R(10),
        },
        lift: 0.02,
        lunge: -0.1,
      },
      {
        at: 0.31,
        ease: "snap",
        bones: {
          spine: R(14, 6),
          chest: R(6),
          "upperarm.r": R(-80, 15, 0),
          "lowerarm.r": R(-10),
          "wrist.r": R(140),
          "upperarm.l": R(-85, -10, 10),
          "lowerarm.l": R(-5),
          "upperleg.l": R(-25),
          "lowerleg.l": R(18),
        },
        lunge: 0.2,
        lift: -0.08,
      },
      {
        at: 0.42,
        bones: { spine: R(-4), "upperarm.r": R(-60, 10), "lowerarm.r": R(-20), "wrist.r": R(100), "upperarm.l": R(-50, -10, 15) },
        lunge: 0.05,
      },
    ],
  },
  // Arcane Ward: the staff raised high, the free hand spread.
  ward: {
    duration: 0.8,
    impact: 0.28,
    keys: [
      {
        at: 0.16,
        bones: {
          spine: R(10),
          head: R(10),
          "upperarm.r": R(-30, 0, -10),
          "lowerarm.r": R(-80),
          "wrist.r": R(90),
          "upperarm.l": R(-30, 0, 20),
          "lowerarm.l": R(-70),
        },
        lift: -0.08,
      },
      {
        at: 0.3,
        ease: "snap",
        bones: {
          spine: R(-10),
          head: R(-18),
          "upperarm.r": R(-150, 0, -10),
          "lowerarm.r": R(-5),
          "wrist.r": R(150),
          "upperarm.l": R(-20, 0, 80),
          "lowerarm.l": R(-10),
        },
        lift: 0.06,
      },
      {
        at: 0.6,
        bones: { spine: R(-6), head: R(-10), "upperarm.r": R(-140, 0, -10), "wrist.r": R(140), "upperarm.l": R(-15, 0, 65) },
        lift: 0.03,
      },
    ],
  },
  // Spell practice (Thalorin): the staff raised, the circle formed above it.
  conjure: {
    clip: "cast",
    clipSpeed: 1,
    duration: 1.6,
    impact: 0.8,
    keys: [
      {
        at: 0.4,
        bones: {
          spine: R(-6),
          head: R(-10),
          "upperarm.r": R(-100, 10, -10),
          "lowerarm.r": R(-30),
          "wrist.r": R(125),
          "upperarm.l": R(-60, -20, 30),
        },
      },
      {
        at: 0.85,
        ease: "snap",
        bones: {
          spine: R(-10),
          head: R(-20),
          "upperarm.r": R(-150, 0, -10),
          "lowerarm.r": R(-5),
          "wrist.r": R(150),
          "upperarm.l": R(-40, 0, 60),
        },
        lift: 0.04,
      },
      {
        at: 1.3,
        bones: {
          spine: R(-4),
          head: R(-8),
          "upperarm.r": R(-90, 0, -10),
          "lowerarm.r": R(-30),
          "wrist.r": R(115),
          "upperarm.l": R(-20, 0, 30),
        },
      },
    ],
  },
  /* ---------- Merchant ---------- */

  // Crossbow: snapped up to aim, a kick at the release.
  shoot: {
    duration: 0.42,
    impact: 0.11,
    keys: [
      {
        at: 0.09,
        bones: {
          spine: R(0, -10),
          "upperarm.r": R(-85, 5, 0),
          "lowerarm.r": R(-5),
          "wrist.r": R(88),
          "upperarm.l": R(-55, -35, 20),
          "lowerarm.l": R(-50),
          head: R(5, -8),
        },
      },
      {
        at: 0.12,
        ease: "snap",
        bones: {
          spine: R(-8, -10),
          "upperarm.r": R(-105, 5, 0),
          "lowerarm.r": R(-10),
          "wrist.r": R(80),
          "upperarm.l": R(-50, -35, 20),
          "lowerarm.l": R(-50),
          head: R(0, -8),
        },
        lunge: -0.08,
      },
      {
        at: 0.24,
        bones: { spine: R(-2, -6), "upperarm.r": R(-80), "lowerarm.r": R(-10), "wrist.r": R(80), "upperarm.l": R(-40, -25, 20) },
        lunge: -0.05,
      },
    ],
  },
  // Lucky Shot: a flourish of the crossbow, a careful aim, a hard kick.
  luckyShot: {
    duration: 0.8,
    impact: 0.38,
    keys: [
      {
        at: 0.12,
        bones: {
          spine: R(-6, 20),
          "upperarm.r": R(-150, 0, -30),
          "lowerarm.r": R(-40),
          "wrist.r": R(0, 0, 90),
          "upperarm.l": R(-10, 0, 30),
        },
        lift: 0.05,
      },
      {
        at: 0.24,
        ease: "snap",
        bones: {
          spine: R(4, -14),
          "upperarm.r": R(-88, 5, 0),
          "lowerarm.r": R(-5),
          "wrist.r": R(90),
          "upperarm.l": R(-70, -50, 10),
          "lowerarm.l": R(-40),
          head: R(8, -10),
          "upperleg.l": R(-20),
          "lowerleg.l": R(15),
        },
        lift: -0.06,
      },
      {
        at: 0.37,
        bones: {
          spine: R(4, -14),
          "upperarm.r": R(-88, 5, 0),
          "wrist.r": R(90),
          "upperarm.l": R(-70, -50, 10),
          head: R(10, -10),
          "upperleg.l": R(-20),
          "lowerleg.l": R(15),
        },
        lift: -0.06,
      },
      {
        at: 0.41,
        ease: "snap",
        bones: { spine: R(-14, -10), head: R(-5), "upperarm.r": R(-125, 5, 0), "wrist.r": R(80), "upperarm.l": R(-60, -45, 10) },
        lunge: -0.22,
        lift: -0.02,
      },
      { at: 0.6, bones: { spine: R(-4), "upperarm.r": R(-60), "wrist.r": R(50) }, lunge: -0.18 },
    ],
  },
  // Snare Trap: crouch and set it down (the pack's PickUp, quicker).
  trap: {
    clip: "pickUp",
    clipSpeed: 2,
    duration: 0.65,
    impact: 0.35,
    keys: [{ at: 0.3, bones: { head: R(15) }, lift: -0.04 }],
  },

  /* ---------- Monsters ---------- */

  // A heavy overhead chop (axes and blades).
  cleave: {
    duration: 0.5,
    impact: 0.1,
    keys: [
      {
        at: 0.1,
        ease: "snap",
        bones: {
          spine: R(28, 10),
          chest: R(12),
          "upperarm.r": R(-40, 30, 10),
          "lowerarm.r": R(-10),
          "upperarm.l": R(-40, -30, -10),
          "lowerarm.l": R(-10),
          "upperleg.l": R(-30),
          "lowerleg.l": R(25),
        },
        lunge: 0.4,
        lift: -0.12,
      },
      { at: 0.3, bones: { spine: R(18, 6), "upperarm.r": R(-35, 25), "upperarm.l": R(-30, -20) }, lunge: 0.3, lift: -0.06 },
    ],
  },
  // A raking swipe with both hands (bare-handed monsters).
  claw: {
    duration: 0.45,
    impact: 0.1,
    keys: [
      {
        at: 0.1,
        ease: "snap",
        bones: { spine: R(20, 25), "upperarm.r": R(-80, 70, -10), "lowerarm.r": R(-20), "upperarm.l": R(-60, 20, 20) },
        lunge: 0.35,
      },
      {
        at: 0.22,
        ease: "snap",
        bones: { spine: R(20, -20), "upperarm.l": R(-80, -70, 10), "lowerarm.l": R(-20), "upperarm.r": R(-50, 10, -20) },
        lunge: 0.4,
      },
    ],
  },
  // A guardian's slam: both arms down into the floor.
  slam: {
    duration: 0.7,
    impact: 0.12,
    keys: [
      {
        at: 0.12,
        ease: "snap",
        bones: {
          spine: R(40),
          chest: R(15),
          head: R(-10),
          "upperarm.r": R(-40, 0, 20),
          "upperarm.l": R(-40, 0, -20),
          "upperleg.l": R(-40),
          "lowerleg.l": R(50),
          "upperleg.r": R(-40),
          "lowerleg.r": R(50),
        },
        lift: -0.3,
      },
      {
        at: 0.45,
        bones: {
          spine: R(25),
          chest: R(8),
          "upperarm.r": R(-30, 0, 15),
          "upperarm.l": R(-30, 0, -15),
          "upperleg.l": R(-20),
          "lowerleg.l": R(25),
          "upperleg.r": R(-20),
          "lowerleg.r": R(25),
        },
        lift: -0.15,
      },
    ],
  },

  /* ---------- Denizens ---------- */

  punch: {
    duration: 0.38,
    impact: 0.1,
    keys: [
      { at: 0.06, bones: { spine: R(0, -20), "upperarm.r": R(-30, 0, -20), "lowerarm.r": R(-110) } },
      {
        at: 0.11,
        ease: "snap",
        bones: { spine: R(6, 22), "upperarm.r": R(-90, 20, 0), "lowerarm.r": R(25), "upperarm.l": R(-40, -20, 15), "lowerarm.l": R(-110) },
        lunge: 0.15,
      },
    ],
  },
  punchLeft: {
    duration: 0.38,
    impact: 0.1,
    keys: [
      { at: 0.06, bones: { spine: R(0, 20), "upperarm.l": R(-30, 0, 20), "lowerarm.l": R(-110) } },
      {
        at: 0.11,
        ease: "snap",
        bones: {
          spine: R(6, -22),
          "upperarm.l": R(-90, -20, 0),
          "lowerarm.l": R(25),
          "upperarm.r": R(-40, 20, -15),
          "lowerarm.r": R(-110),
        },
        lunge: 0.15,
      },
    ],
  },
  point: {
    duration: 1.4,
    impact: 0.3,
    keys: [
      { at: 0.3, ease: "snap", bones: { spine: R(4), head: R(5), "upperarm.r": R(-95, 0, -10), "lowerarm.r": R(25) } },
      { at: 1.0, bones: { spine: R(4), "upperarm.r": R(-92, 0, -10), "lowerarm.r": R(20) } },
    ],
  },
  // Hand cupped at the mouth, calling out (the Market Trader).
  callOut: {
    duration: 1.8,
    impact: 0.4,
    keys: [
      { at: 0.35, bones: { spine: R(-8), head: R(-14), "upperarm.l": R(-40, -30, 40), "lowerarm.l": R(-140) }, lift: 0.03 },
      { at: 1.3, bones: { spine: R(-10, 10), head: R(-16, 15), "upperarm.l": R(-42, -30, 40), "lowerarm.l": R(-140) }, lift: 0.03 },
    ],
  },
  beckon: {
    stopOnMove: true,
    duration: 1.4,
    impact: 0.3,
    keys: [
      { at: 0.25, bones: { "upperarm.r": R(-80, 0, -25), "lowerarm.r": R(-40), "wrist.r": R(-30) } },
      { at: 0.5, bones: { "upperarm.r": R(-80, 0, -25), "lowerarm.r": R(-90), "wrist.r": R(-60) } },
      { at: 0.75, bones: { "upperarm.r": R(-80, 0, -25), "lowerarm.r": R(-40), "wrist.r": R(-30) } },
      { at: 1.0, bones: { "upperarm.r": R(-80, 0, -25), "lowerarm.r": R(-90), "wrist.r": R(-60) } },
    ],
  },
  nod: {
    duration: 0.7,
    impact: 0.2,
    keys: [
      { at: 0.18, bones: { head: R(18), spine: R(3) } },
      { at: 0.4, bones: { head: R(-3) } },
    ],
  },
  arrange: { clip: "pickUp", clipSpeed: 1, duration: 1.3, impact: 0.6, keys: [] },
  reach: { clip: "interact", clipSpeed: 1, duration: 1.3, impact: 0.6, keys: [] },
  // The Blacksmith at the anvil: lift high, bring it down hard.
  hammer: {
    duration: 0.75,
    impact: 0.45,
    keys: [
      { at: 0.28, bones: { spine: R(-8, 10), "upperarm.r": R(-165, 0, -8), "lowerarm.r": R(-45) } },
      { at: 0.45, ease: "snap", bones: { spine: R(16, 4), chest: R(6), "upperarm.r": R(-55, 0, -6), "lowerarm.r": R(-25) }, lift: -0.05 },
    ],
  },
  // Level up (and the Cheer emote): the pack's cheer, or arms flung up with a little hop until it has loaded.
  cheer: { clip: "cheer", clipSpeed: 1.1, duration: 1.5, impact: 0.35, keys: [], fallback: "cheerSimple", stopOnMove: true },
  cheerSimple: {
    duration: 1.1,
    impact: 0.35,
    keys: [
      { at: 0.12, bones: { spine: R(10), "upperarm.r": R(-30, 0, -10), "upperarm.l": R(-30, 0, 10) }, lift: -0.08 },
      {
        at: 0.35,
        ease: "snap",
        bones: {
          spine: R(-12),
          head: R(-15),
          "upperarm.r": R(-170, 0, -25),
          "lowerarm.r": R(-10),
          "upperarm.l": R(-170, 0, 25),
          "lowerarm.l": R(-10),
        },
        lift: 0.18,
      },
      { at: 0.8, bones: { spine: R(-6), head: R(-8), "upperarm.r": R(-160, 0, -20), "upperarm.l": R(-160, 0, 20) } },
    ],
  },
  ...EMOTE_MOVES,
};

/** The move that actually plays: its fallback if its clip hasn't loaded. */
export function playableMove(name: MoveName, hasClip: (clip: ClipName) => boolean): MoveName {
  const def = MOVES[name];
  return def.clip && def.fallback && !hasClip(def.clip) ? def.fallback : name;
}

export const STANCES: Record<StanceName, Pose> = {
  guarding: {
    bones: {
      spine: R(6),
      "upperarm.r": R(-45, 30, -10),
      "lowerarm.r": R(-70),
      "wrist.r": R(90),
      "upperarm.l": R(-50, -35, 15),
      "lowerarm.l": R(-75),
      "upperleg.l": R(-15),
      "lowerleg.l": R(18),
    },
    lift: -0.06,
  },
  // A swordsman's ready stance between forms.
  ready: {
    bones: {
      spine: R(4, -10),
      "upperarm.r": R(-35, 15, -10),
      "lowerarm.r": R(-50),
      "wrist.r": R(60),
      "upperarm.l": R(-15, 0, 20),
      "upperleg.l": R(-14),
      "lowerleg.l": R(10),
      "upperleg.r": R(8),
    },
    lift: -0.03,
  },
  fists: {
    bones: {
      spine: R(6),
      "upperarm.r": R(-55, 25, -10),
      "lowerarm.r": R(-100),
      "upperarm.l": R(-60, -25, 10),
      "lowerarm.l": R(-100),
      "upperleg.l": R(-12),
      "lowerleg.l": R(10),
    },
    lift: -0.03,
  },
  handsBehind: {
    bones: {
      spine: R(-3),
      head: R(-4),
      "upperarm.r": R(35, 0, 8),
      "lowerarm.r": R(-80, 85, 0),
      "upperarm.l": R(35, 0, -8),
      "lowerarm.l": R(-80, -85, 0),
    },
  },
  armsCrossed: {
    bones: { "upperarm.r": R(-25, 40, 5), "lowerarm.r": R(-100), "upperarm.l": R(-25, -40, -5), "lowerarm.l": R(-100) },
  },
  presentStats: {
    bones: { head: R(16, 12), spine: R(4, 8), "upperarm.l": R(-50, -10, 12), "lowerarm.l": R(-50), "wrist.l": R(0, 0, -80) },
  },
  // Monsters' wind-ups, held until the strike (the telegraph on the floor fills meanwhile).
  windHeavy: {
    bones: {
      spine: R(-18, -15),
      chest: R(-8),
      "upperarm.r": R(-170, 20, -10),
      "lowerarm.r": R(-30),
      "upperarm.l": R(-150, -20, 10),
      "lowerarm.l": R(-30),
      "upperleg.r": R(15),
    },
    lunge: -0.12,
  },
  windAim: {
    bones: {
      spine: R(2, -10),
      "upperarm.r": R(-88, 5, 0),
      "lowerarm.r": R(-5),
      "wrist.r": R(88),
      "upperarm.l": R(-60, -40, 15),
      "lowerarm.l": R(-45),
      head: R(8, -8),
    },
  },
  windCast: {
    bones: {
      spine: R(-8),
      head: R(-12),
      "upperarm.r": R(-150, 0, -10),
      "lowerarm.r": R(-10),
      "wrist.r": R(150),
      "upperarm.l": R(-70, -20, 40),
      "lowerarm.l": R(-20),
    },
    lift: 0.03,
  },
  windClaw: {
    bones: {
      spine: R(-10),
      "upperarm.r": R(-120, -30, -30),
      "lowerarm.r": R(-40),
      "upperarm.l": R(-120, 30, 30),
      "lowerarm.l": R(-40),
      "upperleg.r": R(15),
    },
    lunge: -0.08,
  },
};

/* ---------- Sampling ---------- */

export interface SampledPose {
  bones: Map<BoneName, [number, number, number]>;
  lunge: number;
  lift: number;
  turn: number;
  flip: number;
}

export function emptyPose(): SampledPose {
  return { bones: new Map(), lunge: 0, lift: 0, turn: 0, flip: 0 };
}

const smooth = (k: number) => k * k * (3 - 2 * k);
const snap = (k: number) => 1 - (1 - k) ** 3;

/** Adds `w` × pose into `out` (degrees in, radians out). */
export function addPose(out: SampledPose, pose: Pose, w: number) {
  if (w <= 0) return;
  const rad = (Math.PI / 180) * w;
  for (const [bone, r] of Object.entries(pose.bones ?? {}) as Array<[BoneName, Rot]>) {
    const cur = out.bones.get(bone) ?? [0, 0, 0];
    cur[0] += r[0] * rad;
    cur[1] += r[1] * rad;
    cur[2] += r[2] * rad;
    out.bones.set(bone, cur);
  }
  out.lunge += (pose.lunge ?? 0) * w;
  out.lift += (pose.lift ?? 0) * w;
  out.turn += (pose.turn ?? 0) * rad;
  out.flip += (pose.flip ?? 0) * rad;
}

/** The move's pose `t` seconds in, added into `out`. */
export function sampleMove(def: MoveDef, t: number, out: SampledPose, weight = 1) {
  if (t <= 0 || t >= def.duration || !def.keys.length) return;
  const keys: PoseKey[] = [{ at: 0 }, ...def.keys, { at: def.duration }];
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1]!.at) i++;
  const a = keys[i]!;
  const b = keys[i + 1]!;
  const raw = Math.min(1, Math.max(0, (t - a.at) / Math.max(1e-4, b.at - a.at)));
  const k = b.ease === "snap" ? snap(raw) : b.ease === "linear" ? raw : smooth(raw);
  addPose(out, a, (1 - k) * weight);
  addPose(out, b, k * weight);
}
