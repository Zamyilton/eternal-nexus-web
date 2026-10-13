// Interior decorating, the messages: what a Legend inside a house asks the
// room (decorate, use an item, open a door), and what everyone inside is
// told (the house's decor as it is now, damage numbers on a dummy, a toast).
// The server checks everything (housing/decor.ts); the client only asks.

import type { HouseTypeId } from "./catalogue";
import type { RoomPurpose } from "./decorCatalogue";
import type { HomePerks, PlacedDecor, PoseKind, RoomStatus, StoredDecor, Turn } from "./decor";
import type { GearInstance } from "../growth/gear";
import type { ProgressDoc } from "../legend";

export const DECOR_MESSAGES = {
  /** Client → room: one decorating or interaction request (DecorRequest). Answer: DecorResponse. */
  op: "decor:op",
  /** Room → client: the house's decor as this Legend sees it (DecorView), on entering and after every change. */
  view: "decor:view",
  /** Room → everyone inside: a blow landed on a training dummy (DecorFloat). */
  float: "decor:float",
  /** Room → everyone inside: a Legend did something worth showing (DecorAct). */
  act: "decor:act",
} as const;

/** One request. Positions are in the house's local frame (housing/interiors.ts). */
export type DecorRequest =
  /** The house's decor as it is now. */
  | { op: "view" }
  /** Navigate to the nearest reachable spot around an item (accessible 2D house view). */
  | { op: "approach"; id: string }
  /** Owner: buy from the catalogue into storage (and, with a position, put it there). */
  | { op: "buy"; kind: string; requestId: string; x?: number; z?: number; r?: Turn }
  /** Owner or decorator: put a stored item in the house. */
  | { op: "place"; id: string; x: number; z: number; r: Turn }
  /** Owner or decorator: move or turn a placed item (small things on it come along). */
  | { op: "move"; id: string; x: number; z: number; r: Turn }
  /** Owner or decorator: back into storage. */
  | { op: "store"; id: string }
  /** Owner: sell a stored or placed item back (DECOR_RULES.sellBack of its price). */
  | { op: "sell"; id: string; requestId: string }
  /** Owner: throw an item away (furniture that came with the house, gifts). */
  | { op: "discard"; id: string }
  /** Owner or decorator: what a room is for. */
  | { op: "purpose"; room: number; purpose: RoomPurpose | "" }
  /** Owner: let a Legend decorate (by name), or stop them. */
  | { op: "permit"; name: string }
  | { op: "unpermit"; name: string }
  /** Owner: give a stored item to another Legend (it waits in their house storage). */
  | { op: "gift"; id: string; name: string; requestId: string }
  /** Owner, at a chest: what the house chest holds. */
  | { op: "chest"; id: string }
  /** Owner, at a chest: put bag items or gear in, or take them out. */
  | { op: "chestPut"; id: string; item?: string; gearId?: string; count?: number }
  | { op: "chestTake"; id: string; item?: string; gearId?: string; count?: number }
  /** Anyone inside: open or shut an interior door. */
  | { op: "door"; door: number }
  /**
   * Anyone inside (near the item): use it. `action` picks between an
   * item's uses (a bed: "sit", "lie" or "sleep"); `spot` which seat.
   */
  | { op: "use"; id: string; action?: DecorAction; spot?: number; skill?: string }
  /** Get up from a seat, a bed or the floor. */
  | { op: "stand" }
  /** The Legend changed their look at a mirror or wardrobe (the client saved it): the room shows the new look. */
  | { op: "lookSaved" };

export type DecorAction = "sit" | "lie" | "sleep" | "toggle" | "read" | "look" | "wardrobe" | "train" | "trophy" | "meal" | "drink" | "water" | "admire" | "floor" | "chest";

export interface ChestView {
  items: Record<string, number>;
  gear: GearInstance[];
  slots: number;
  used: number;
}

export interface TrophyView {
  title: string;
  lines: string[];
}

export type DecorResponse =
  | {
      ok: true;
      note?: string;
      /** Saved progress changed (Nexium, the bag, the house). */
      progress?: ProgressDoc;
      view?: DecorView;
      /** Server-selected safe standing position beside an item for accessible floor-plan travel. */
      approach?: { x: number; z: number; rotY: number };
      /** A bookcase entry (placeholder text). */
      read?: { title: string; text: string };
      trophy?: TrophyView;
      chest?: ChestView;
      /** Open the look panel (mirror) or the wardrobe. */
      look?: "mirror" | "wardrobe";
      /** Sitting, lying or sleeping: where. */
      pose?: { kind: PoseKind; x: number; z: number; y: number; rotY: number };
      /** A blow on a dummy. */
      practice?: { damage: number; crit: boolean; name: string; cooldown: number };
    }
  | { ok: false; error: string };

/** The house's decor as one Legend inside sees it. */
export interface DecorView {
  plotId: string;
  type: HouseTypeId;
  owner: string;
  /** Goes up with every change (older views are dropped). */
  rev: number;
  items: PlacedDecor[];
  /** Interior doors that are shut (doorway indices). */
  doors: number[];
  purposes: Array<RoomPurpose | "">;
  rooms: RoomStatus[];
  comfort: number;
  /** The well-rested bonus a night here gives (XP share). */
  rested: number;
  perks: HomePerks;
  /** Seats, beds and rugs in use: seat key ("d12:0") → the Legend's name. */
  taken: Record<string, string>;
  /** Legends allowed to decorate. */
  editors: string[];
  you: { owner: boolean; editor: boolean };
  /** House storage (owner and decorators). */
  stored?: StoredDecor[];
  /** The owner: chest space, and decor gifts they can still send today. */
  chest?: { slots: number; used: number };
  giftsLeft?: number;
}

/** A blow on a training dummy, for everyone inside to see. */
export interface DecorFloat {
  itemId: string;
  amount: number;
  crit: boolean;
  /** Who struck it (their key in the room state's legends). */
  by: string;
  skill: string;
}

/** Something a Legend did with an item that others see (a toast, a meal, watering a plant). */
export interface DecorAct {
  by: string;
  itemId: string;
  what: "drink" | "meal" | "water" | "read" | "train";
}
