"use client";

// Connection to a duel bubble in the capital (apps/server DuelRoom). The
// capital has no fighting, so an accepted duel there forms a bubble at the
// spot: a ring of clear ground the two step into with single-use tickets. It
// speaks Terra's combat protocol, so this is Terra's connection with a
// different door (the room and ticket the capital sent) and the duel's own
// welcome: the ring, the opponent and the clock.

import type { Client, Room } from "@colyseus/sdk";
import type { User } from "firebase/auth";
import { WILDS_MESSAGES, type DuelJoinOptions, type DuelWelcome } from "@eternal-nexus/shared";
import { TerraConnection, type TerraStatus } from "./terra";

export class DuelConnection extends TerraConnection {
  duel: DuelWelcome | null = null;
  /** The duel is over (its result came): the page offers the way back. */
  over = false;

  constructor(
    user: User,
    private roomId: string,
    private ticket: string,
    ownName: () => string = () => "",
  ) {
    super(user, 0, null, ownName);
    // Inside the bubble the duel is already under way: no new challenges here.
    this.social.duel = null;
  }

  protected override openRoom(client: Client): Promise<Room> {
    return client.joinById(this.roomId, { ticket: this.ticket } satisfies DuelJoinOptions);
  }

  /**
   * The ring and the opponent, asked for as soon as the room is joined, then
   * the hello (which body is ours), so the page can draw the ring with the
   * opponent in it.
   */
  async fetchDuel(): Promise<void> {
    if (this.fetching || this.duel || !this.room) return;
    this.fetching = true;
    try {
      const m = (await this.room.request(WILDS_MESSAGES.duelState, {}).catch(() => null)) as DuelWelcome | null;
      if (!m) return;
      this.duel = m;
      for (let i = 0; i < 20 && !this.welcome && this.room && !this.closed; i++) {
        if (!(await this.ready().catch(() => null))) await new Promise((r) => setTimeout(r, 500));
      }
      this.emit();
    } finally {
      this.fetching = false;
    }
  }
  private fetching = false;

  markOver() {
    this.over = true;
    this.emit();
  }

  protected override endedStatus(reason: string | undefined): TerraStatus {
    return {
      kind: "ended",
      reason: reason?.includes("another tab") ? reason : this.over ? "The duel is over." : "The duel bubble has closed.",
    };
  }

  protected override friendly(message: string): string {
    if (/ticket|no such duel|over|two other/i.test(message)) return "That duel bubble isn't open to you any more. Challenge again in the capital.";
    return super.friendly(message);
  }
}
