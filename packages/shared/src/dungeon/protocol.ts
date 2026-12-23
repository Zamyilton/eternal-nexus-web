// Messages between the web client and the Terra dungeon room (apps/server).
// The server runs the fight: it decides every hit, death and reward. The
// client sends where its Legend is and which attack, skill or potion it used.

import type { ChatLine, MoveMessage } from "../protocol";
import type { ProgressDoc } from "../legend";
import type { Rarity } from "../growth/gear";
import type { ControlPrefs } from "../controls";
import type { DodgeKind } from "../emotes";
import type { ElementId, ReactionKind } from "../magic";

export const TERRA_ROOM = "terra";

/** Join options. A solo run is created by its Legend; a party run is created by the server (see `ticket`). */
export interface TerraJoinOptions {
  /** Floor to start on: 1, or the Legend's checkpoint (a party: one every member has). */
  start: number;
  /**
   * Party runs and shared floors only: the one-time ticket the game server issued
   * when the gate opened. Clients never make these; a made-up ticket is ignored.
   */
  ticket?: string;
}

/** Seconds a dropped connection has to come back before the run is forfeit. */
export const RECONNECT_SECONDS = 20;

/**
 * Shared floors (CLAUDE.md, canon "any number of Legends may enter"): several
 * parties and lone Legends in one floor instance. Placeholders, need playtesting.
 */
export const SHARED_FLOOR = {
  /** Legends at most in one shared floor (two full parties), so it runs on a mid-range phone. */
  cap: 10,
  /** Once one group is ready at the open doorway, the way down opens for everyone this many seconds later. */
  descendWaitSeconds: 20,
  /** A Legend placed on a shared floor has this long to arrive before their place is given up. */
  admitSeconds: 30,
} as const;

/** Request (Aetheria, at the Portal Gate): enter Terra alone on a shared floor. Answered with {@link SharedFloorResponse}. */
export interface SharedFloorRequest {
  start: number;
}
export type SharedFloorResponse = { ok: true; roomId: string; start: number; others: number } | { ok: false; error: string };

/** This device's choice at the Portal Gate: share Terra's floors with other Legends (default) or run privately. */
export const SHARED_FLOOR_PREF_KEY = "en.sharedFloors";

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
  /** Chat said aloud in the run (room chat), and reporting it. Lines arrive as "chatLine". */
  chat: "chat",
  report: "report",
  /** Server → one client: your part in this run is over (you fell and the floor was cleared, or everyone fell). */
  sentHome: "sentHome",
  /** An emote (EmoteRequest, answered) and a dodge roll (DodgeMessage, fire-and-forget). */
  emote: "emote",
  dodge: "dodge",
  /** Server → the fallen client: a Revival Charm is on offer (RevivalOffer). */
  revivalOffer: "revivalOffer",
  /** Client → server (request): use the Revival Charm (answered with ReviveResponse). */
  revive: "revive",
  /** Client → server: no thanks, take me back to Aetheria now. */
  decline: "decline",
} as const;

/** What a Revival Charm would cost and save, sent to a Legend when they fall (once per run). */
export interface RevivalOffer {
  /** Nexium, from the bank. */
  cost: number;
  /** Uncollected Nexium and loot kept by getting up. */
  uncollected: number;
  items: number;
  /** Seconds left to decide (a solo Legend; a party member also has until the floor is cleared). */
  seconds: number;
  /** Banked Nexium right now, so the client can say if it's enough. */
  banked: number;
}
export type ReviveResponse = { ok: true; progress: ProgressDoc } | { ok: false; error: string };

/** Why a Legend was sent back to Aetheria. */
export interface SentHomeMessage {
  reason: "fell" | "party-fell";
}

export type { MoveMessage };

/** Client → server: use the basic attack, aimed at a world angle (radians, 0 = +z/south, like rotY). */
export interface AttackMessage {
  aim: number;
  /** Mages: ask the server to assist the aim (dungeon/aim.ts; Settings, on by default). */
  assist?: boolean;
}
export interface SkillMessage {
  skillId: string;
  /** Mages first begin an authoritative chant, then release it. */
  phase?: "begin" | "release";
  aim: number;
  /** How far ahead the Legend aimed, metres (area spells and walls land there, within their reach). */
  dist?: number;
  /** Mages: ask the server to assist the aim. */
  assist?: boolean;
}

/** Conditions on a monster, as bits of DungeonMonster.fx (the client tints and decorates it). */
export const MONSTER_FX = { burning: 1, slowed: 2, frozen: 4, stunned: 8, rooted: 16, soaked: 32, radiant: 64, gloom: 128, staggered: 256 } as const;
/** Request: drink a potion from the bag. Answered with {@link PotionResponse}. */
export interface PotionRequest {
  itemId: string;
}
export type PotionResponse = { ok: true; inventory: Record<string, number> } | { ok: false; error: string };

/** Answer to a skill request (attacks are fire-and-forget). */
export type SkillResponse = { ok: true; chantMs?: number } | { ok: false; error: string };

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
  /** A party run (several Legends; the leader leads the way down). */
  party: boolean;
  /** A shared floor: other parties and lone Legends may be here too (and more may arrive). */
  shared?: boolean;
  /** Came back to a run after dropping out (nothing was charged again). */
  rejoined: boolean;
  /** The last few lines said in this run. */
  recentChat: ChatLine[];
  /** Their controls saved to the account (null: never saved). */
  controls?: ControlPrefs | null;
}

/** Server → one client: a cooldown started (seconds), so the HUD can show it. */
export interface CooldownMessage {
  id: string;
  seconds: number;
}

/** Server → everyone: what happened this tick, for hit feedback. */
export type CombatEvent =
  /** Something took damage. */
  | {
      t: "dmg";
      id: string;
      amount: number;
      crit: boolean;
      x: number;
      z: number;
      player: boolean;
      /** The element of the spell that dealt it. */
      el?: ElementId;
      /** Hit-stop for the blow, ms (dungeon/hitFeel.ts), and who struck it (both freeze for that long). */
      hs?: number;
      by?: string;
      /** Took less: the target resists this element. */
      resist?: boolean;
    }
  /** A monster (or a Legend) was staggered: what it was doing is broken off. */
  | { t: "stagger"; id: string; x: number; z: number; seconds: number }
  /** Elements met (magic.ts REACTIONS): a label and a burst where it happened. */
  | { t: "react"; kind: ReactionKind; x: number; z: number; el: ElementId; /** Conduct: the leaps to other soaked foes. */ points?: Array<[number, number]> }
  /** A Legend is shoved by a blow (duels, sparring, PvP): their client slides them this far. */
  | { t: "push"; id: string; dx: number; dz: number }
  /** A Legend's shield or guard soaked a hit. */
  | { t: "block"; id: string; x: number; z: number }
  /** A Legend swung or fired (for their animation). */
  | { t: "swing"; id: string; attack: string }
  /** A monster struck or fired (for its animation). */
  | { t: "mattack"; id: string }
  | { t: "death"; id: string; x: number; z: number }
  /** Nexium for one Legend (`bonus`: the killing blow's bonus roll on a boss). */
  | { t: "loot"; amount: number; x: number; z: number; id: string; bonus?: boolean }
  | { t: "heal"; id: string; amount: number; /** Healed by another Legend (Restoring Touch, Sanctuary). */ by?: string }
  /** Chain Lightning's path, from the caster through each foe it leapt to. */
  | { t: "chain"; id: string; points: Array<[number, number]> }
  /** Stone Spikes erupting along a line. */
  | { t: "spikes"; id: string; x: number; z: number; angle: number; len: number; width: number; /** A cut of force or a beam rather than stone (rank techniques). */ look?: "spikes" | "slash" | "beam" | "thrust" }
  /** A buff settled on a Legend (Berserker Rage, Blessing of Strength…): an aura for `seconds`. */
  | { t: "buff"; id: string; look: string; seconds: number }
  /** A Legend darted from one place to another (Lunge, Shadowstep, Teleport). */
  | { t: "dash"; id: string; x0: number; z0: number; x1: number; z1: number; look: "lunge" | "shadow" | "blink" | "leap" }
  /** A Legend's parry turned a blow aside. */
  | { t: "parry"; id: string; x: number; z: number }
  /** A spell burst where it hit (Fireball). */
  | { t: "burst"; x: number; z: number; r: number; el?: ElementId }
  | { t: "banner"; title: string; sub: string; /** A third line (the night bonus). */ note?: string }
  | { t: "shake"; amount: number }
  /**
   * A Legend fell: their uncollected rewards (Nexium, `items` pieces of loot,
   * the floor's XP) are lost, unless they use a Revival Charm before they're
   * sent home (RevivalOffer).
   */
  | { t: "fell"; id: string; lost: number; by: string; items?: number }
  /** A fallen Legend got back up with a Revival Charm, rewards kept. */
  | { t: "revive"; id: string; x: number; z: number }
  /** A Legend dodged a hit (Agility). */
  | { t: "dodge"; id: string; x: number; z: number }
  /** A Legend rolled (the dodge move), untouchable for a moment. */
  | { t: "roll"; id: string; kind: DodgeKind }
  /** Loot found by one Legend (uncollected until banked). Everyone sees the sparkle; only they get it. */
  | { t: "drop"; id: string; x: number; z: number; items: DropView[] }
  /** XP awarded to a Legend for the floor just cleared. */
  | { t: "xp"; id: string; amount: number }
  /** A Legend levelled up: HP and mana refilled (everyone sees the moment). */
  | { t: "levelup"; id: string; level: number }
  /** A Legend defeated a monster type for the first time (the bestiary; a first-kill bonus). */
  | { t: "bestiary"; id: string; kind: string; name: string }
  /** Rewards were banked (checkpoint reached). */
  | { t: "banked"; id: string; amount: number; checkpoint: number }
  /** The floor was cleared: who did how much (most damage first). */
  | { t: "summary"; floor: number; rows: FloorSummaryRow[] }
  /** The wilds: an attack on another Legend was nullified (shown where it landed). */
  | { t: "nullify"; id: string; x: number; z: number }
  /** The wilds: a dragon's fire breath (a cone from (x, z) along `angle`). */
  | { t: "breath"; id: string; x: number; z: number; angle: number; len: number; arc: number }
  /** The wilds: a Legend fell to another Legend (everyone nearby sees who). */
  | { t: "slain"; id: string; by: string; bounty?: number }
  /** The wilds: a dropped pouch was picked up. */
  | { t: "pickup"; id: string; x: number; z: number; nexium: number; items: number };

/** One found item, for the pickup feed. */
export interface DropView {
  kind: "gear" | "material" | "potion" | "shard" | "book" | "fragment";
  name: string;
  count: number;
  /** Gear only. */
  rarity?: Rarity;
}

export interface FloorSummaryRow {
  /** The Legend's key in the run's state. */
  id: string;
  name: string;
  damage: number;
  kills: number;
  alive: boolean;
}
