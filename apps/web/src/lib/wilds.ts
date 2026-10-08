"use client";

// Connection to a copy of the Old Forest or the Open Plains (apps/server
// WildsRoom). The wilds speak Terra's combat protocol, so this is Terra's
// connection with a different door (a zone and a gate ticket) and a few
// messages of their own: falling, Legends' blows nullified, karma and
// bounties, the gates onward, and world events (the dragon).

import type { Client, Room } from "@colyseus/sdk";
import type { User } from "firebase/auth";
import {
  WILDS_MESSAGES,
  WILDS_ROOM,
  WORLD_MESSAGES,
  type BoardResponse,
  type FellInWilds,
  type GateResponse,
  type PvpBlockedMessage,
  type StandingMessage,
  type WildsJoinOptions,
  type WildsWelcome,
  type WildsZoneId,
  type WorldEvent,
  type WorldNow,
} from "@eternal-nexus/shared";
import { TerraConnection, type LegendState, type TerraStateView, type TerraStatus } from "./terra";
import { applyWorldEvent, applyWorldNow } from "./world";

/** A Legend in the wilds: Terra's, plus their standing and protections. */
export interface WildLegendState extends LegendState {
  bounty?: number;
  standing?: string;
  shielded?: boolean;
  newcomer?: boolean;
  defenceless?: boolean;
}
export interface PouchState {
  x: number;
  z: number;
  nexium: number;
  items: number;
  left: number;
}
export interface FireCellState {
  heat: number;
  scorch: number;
}
interface ReadMap<T> {
  get(key: string): T | undefined;
  forEach(cb: (value: T, key: string) => void): void;
  readonly size: number;
}
export interface WildsStateView extends Omit<TerraStateView, "legends"> {
  zone: string;
  legends: ReadMap<WildLegendState>;
  pouches?: ReadMap<PouchState>;
  fire?: ReadMap<FireCellState>;
}

export class WildsConnection extends TerraConnection {
  declare welcome: WildsWelcome | null;
  onFell: ((m: FellInWilds) => void) | null = null;
  onBlocked: ((m: PvpBlockedMessage) => void) | null = null;
  onStanding: ((m: StandingMessage) => void) | null = null;

  constructor(
    user: User,
    readonly zone: WildsZoneId,
    private ticket: string,
    ownName: () => string = () => "",
  ) {
    super(user, 0, null, ownName);
  }

  get wild(): WildsStateView | null {
    return this.state as unknown as WildsStateView | null;
  }
  get meWild(): WildLegendState | undefined {
    return this.me as WildLegendState | undefined;
  }

  protected override openRoom(client: Client): Promise<Room> {
    return client.joinOrCreate(WILDS_ROOM, { zone: this.zone, ticket: this.ticket } satisfies WildsJoinOptions);
  }

  protected override attachRoom(room: Room) {
    room.onMessage(WILDS_MESSAGES.fell, (m: FellInWilds) => this.onFell?.(m));
    room.onMessage(WILDS_MESSAGES.blocked, (m: PvpBlockedMessage) => this.onBlocked?.(m));
    room.onMessage(WILDS_MESSAGES.standing, (m: StandingMessage) => this.onStanding?.(m));
    room.onMessage(WORLD_MESSAGES.event, (e: WorldEvent) => applyWorldEvent(e));
    room.onMessage(WORLD_MESSAGES.now, (m: WorldNow) => applyWorldNow(m));
  }

  protected override endedStatus(reason: string | undefined): TerraStatus {
    return {
      kind: "ended",
      reason: reason?.includes("another tab")
        ? reason
        : "The connection to the wilds was lost. What you carried is banked, and you wake in the capital.",
    };
  }

  protected override friendly(message: string): string {
    if (/through a gate/i.test(message)) return "The way into the wilds is through a gate. Head back to the capital and walk out through the Forest Gate.";
    return super.friendly(message);
  }

  /** Through a gate onward (or home): the server banks what's carried and hands over the next zone's ticket. */
  useGate(gateId: string) {
    return this.ask<GateResponse>(WILDS_MESSAGES.gate, { gateId });
  }

  bountyBoard() {
    return this.ask<BoardResponse>(WILDS_MESSAGES.board, {});
  }
}
