"use client";

// Connection to a rank trial (apps/server TrialRoom): the ring at the
// Legend's trainer's training ground. A trial speaks Terra's combat protocol,
// so this is Terra's connection with a different door (the ticket the capital
// gave when the fee was paid) and a few messages of its own: the trial and
// its objectives, progress and the trainer's words, the result, yielding.

import type { Client, Room } from "@colyseus/sdk";
import type { User } from "firebase/auth";
import {
  TRIAL_MESSAGES,
  TRIAL_ROOM,
  type TrialJoinOptions,
  type TrialProgress,
  type TrialResult,
  type TrialWelcome,
} from "@eternal-nexus/shared";
import { TerraConnection, type TerraStatus } from "./terra";

export class TrialConnection extends TerraConnection {
  trial: TrialWelcome | null = null;
  progress: TrialProgress | null = null;
  result: TrialResult | null = null;
  /** The trainer's latest words (with a count that changes each time). */
  said: { text: string; n: number } | null = null;
  /** performance.now() when the clock runs out (from the seconds left the room last sent). */
  deadline = 0;
  onResult: ((r: TrialResult) => void) | null = null;

  constructor(
    user: User,
    private ticket: string,
    ownName: () => string = () => "",
  ) {
    super(user, 0, null, ownName);
    // A trial is fought alone: no duels in the ring.
    this.social.duel = null;
  }

  protected override openRoom(client: Client): Promise<Room> {
    return client.create(TRIAL_ROOM, { ticket: this.ticket } satisfies TrialJoinOptions);
  }

  protected override attachRoom(room: Room) {
    room.onMessage(TRIAL_MESSAGES.welcome, (m: TrialWelcome) => this.takeWelcome(m));
    room.onMessage(TRIAL_MESSAGES.progress, (m: TrialProgress) => {
      this.progress = m;
      if (m.say) this.say(m.say);
      this.emit();
    });
    room.onMessage(TRIAL_MESSAGES.result, (m: TrialResult) => {
      this.result = m;
      this.say(m.reason);
      this.onResult?.(m);
      this.emit();
    });
  }

  private takeWelcome(m: TrialWelcome) {
    this.trial = m;
    this.deadline = performance.now() + m.left * 1000;
    if (!this.said) this.say(m.trial.intro);
    this.emit();
  }

  /** The trial and its ring, asked for as soon as the room is joined (the page draws the ring before saying hello). */
  async fetchTrial(): Promise<void> {
    if (this.trial || !this.room) return;
    const m = (await this.room.request(TRIAL_MESSAGES.welcome, {}).catch(() => null)) as TrialWelcome | null;
    if (m && !this.trial) this.takeWelcome(m);
  }

  private say(text: string) {
    this.said = { text, n: (this.said?.n ?? 0) + 1 };
  }

  protected override endedStatus(reason: string | undefined): TerraStatus {
    return {
      kind: "ended",
      reason: reason?.includes("another tab")
        ? reason
        : this.result
          ? "The trial is over."
          : "The connection to the ring was lost. Your trainer counts an attempt that never finishes as a failure.",
    };
  }

  protected override friendly(message: string): string {
    if (/ticket|register|no longer under way/i.test(message)) return "That trial ticket isn't valid any more. Register again with your trainer in the capital.";
    return super.friendly(message);
  }

  /** Give up (canon: the fee isn't refunded). */
  yieldTrial() {
    if (this.online) this.room!.send(TRIAL_MESSAGES.yield);
  }
}
