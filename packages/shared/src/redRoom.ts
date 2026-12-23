// The Red Room (canon: "A secretive facility not openly advertised. Access
// requires referral or a reputation threshold. It trains Legends in
// infiltration, deception, and assassination", instructor Zodiac Paragon
// Tyrian). Only Legends with access see its door and Tyrian; the server
// checks access before he teaches anything.
//
// Canon has no reputation score yet, so the threshold reads a Legend's
// standing from their level (placeholder). A member may refer a few others
// by name (placeholder count).

import { NPCS } from "./economy";
import type { ProgressDoc } from "./legend";
import type { TownLayout } from "./town/townLayout";

export const RED_ROOM = {
  /** Reputation threshold, read from level until canon's reputation score exists (placeholder). */
  level: 15,
  /** Legends one member may refer, ever (placeholder). */
  referrals: 3,
} as const;

/** Is the Red Room open to this Legend? */
export function hasRedRoom(p: Pick<ProgressDoc, "redRoom">): boolean {
  return Boolean(p.redRoom);
}

/** Has this Legend's standing reached the threshold (the door finds them)? */
export function redRoomByReputation(p: Pick<ProgressDoc, "level" | "redRoom">): boolean {
  return !p.redRoom && p.level >= RED_ROOM.level;
}

/** Referrals this member has left. */
export function referralsLeft(p: Pick<ProgressDoc, "redRoom" | "redRoomReferrals">): number {
  return p.redRoom ? Math.max(0, RED_ROOM.referrals - (p.redRoomReferrals ?? 0)) : 0;
}

/** The note a Legend finds when the Red Room opens to them (placeholder wording). */
export function redRoomInvitation(by: "reputation" | { name: string }): string {
  return by === "reputation"
    ? `A folded note in your pack, closed with red wax: "Your name is spoken in certain rooms now. Past the stage in the south-west, the house with no sign. Knock twice."`
    : `A folded note in your pack, closed with red wax: "${by.name} vouches for you. Past the stage in the south-west, the house with no sign. Knock twice."`;
}

/** The town as this Legend sees it: without the Red Room's name and Tyrian unless they've been let in. */
export function townFor(layout: TownLayout, member: boolean): TownLayout {
  if (member) return layout;
  return {
    ...layout,
    landmarks: layout.landmarks.filter((l) => !l.secret),
    npcs: layout.npcs.filter((n) => !NPCS[n.id].secret),
  };
}

/** Denizens to list for this Legend (Places, the map). */
export function denizensFor<T extends { id: keyof typeof NPCS }>(list: readonly T[], member: boolean): T[] {
  return list.filter((n) => member || !NPCS[n.id].secret);
}
