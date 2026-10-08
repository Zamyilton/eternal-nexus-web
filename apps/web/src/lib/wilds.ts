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
  type DuelOffer,
  type DuelState,
  type SocialResponse,
  type FellInWilds,
  type GateResponse,
  type PvpBlockedMessage,
  type StandingMessage,
  type WildsJoinOptions,
  type WildsWelcome,
  type WildsZoneId,
  type WorldEvent,
  type WorldNow,
  wildsLayout,
} from "@eternal-nexus/shared";
import { HouseClient } from "./housing";
import { TerraConnection, type LegendState, type TerraStateView, type TerraStatus } from "./terra";
import { applyWorldEvent, applyWorldNow } from "./world";

/** A Legend in the wilds: Terra's, plus their standing and protections. */
export interface WildLegendState extends LegendState {
  bounty?: number;
  standing?: string;
  shielded?: boolean;
  newcomer?: boolean;
  defenceless?: boolean;
  /** The house they're in (plot id), or "" out in the zone. */
  inside?: string;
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
  /** A Legend challenges you to a duel; your duel began or ended. */
  onDuelOffer: ((o: DuelOffer) => void) | null = null;
  onDuelState: ((d: DuelState) => void) | null = null;
  /** Player houses on this copy's plots. */
  readonly houses: HouseClient;

  constructor(
    user: User,
    readonly zone: WildsZoneId,
    private ticket: string,
    ownName: () => string = () => "",
    /** A copy to join (housing: moving to another copy to claim a plot). */
    private copy: string | null = null,
  ) {
    super(user, 0, null, ownName);
    this.houses = new HouseClient(zone, wildsLayout(zone).plots, () => this.welcome?.playerId ?? null);
    this.houses.onMoved = (spot) => this.onTeleport?.(spot);
    // /duel in chat (and the Legend's card) challenge here.
    this.social.duel = async (name) => {
      const res = await this.duelChallenge(name);
      if (res.ok && res.note) this.social.local(res.note);
      return res;
    };
    this.houses.onProgress = (progress) => {
      if (this.welcome) this.welcome = { ...this.welcome, progress, inventory: progress.inventory };
      this.onGrowth?.({ progress });
    };
  }

  get wild(): WildsStateView | null {
    return this.state as unknown as WildsStateView | null;
  }
  get meWild(): WildLegendState | undefined {
    return this.me as WildLegendState | undefined;
  }

  protected override openRoom(client: Client): Promise<Room> {
    const options = { zone: this.zone, ticket: this.ticket } satisfies WildsJoinOptions;
    return this.copy ? client.joinById(this.copy, options) : client.joinOrCreate(WILDS_ROOM, options);
  }

  protected override attachRoom(room: Room) {
    room.onMessage(WILDS_MESSAGES.fell, (m: FellInWilds) => this.onFell?.(m));
    room.onMessage(WILDS_MESSAGES.blocked, (m: PvpBlockedMessage) => this.onBlocked?.(m));
    room.onMessage(WILDS_MESSAGES.standing, (m: StandingMessage) => this.onStanding?.(m));
    room.onMessage(WILDS_MESSAGES.duelOffer, (o: DuelOffer) => this.onDuelOffer?.(o));
    room.onMessage(WILDS_MESSAGES.duelState, (d: DuelState) => this.onDuelState?.(d));
    room.onMessage(WORLD_MESSAGES.event, (e: WorldEvent) => applyWorldEvent(e));
    room.onMessage(WORLD_MESSAGES.now, (m: WorldNow) => applyWorldNow(m));
    this.houses.attach(room);
  }

  override close() {
    this.houses.detach();
    super.close();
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

  /** Challenges a Legend in this copy (their name or its start) to a duel. */
  duelChallenge(name: string) {
    return this.ask<SocialResponse>(WILDS_MESSAGES.duelChallenge, { name });
  }
  duelReply(id: string, accept: boolean) {
    return this.ask<SocialResponse>(WILDS_MESSAGES.duelReply, { id, accept });
  }
  duelYield() {
    return this.ask<SocialResponse>(WILDS_MESSAGES.duelYield, {});
  }

  bountyBoard() {
    return this.ask<BoardResponse>(WILDS_MESSAGES.board, {});
  }
}
