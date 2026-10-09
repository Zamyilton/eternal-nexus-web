// Duels (canon "Duels": a mutually agreed fight that either Legend may ask
// for anywhere, Safe Zones included, and the other must accept; a bubble
// keeps everyone else out; no karma, no bounty, no loot, nothing lost).
//
//   challenge → an offer to the other Legend (lapses after DUEL.offerMs);
//               never between Legends who blocked each other
//   accept    → both within DUEL.startRange; a short countdown; then blows land
//   the end   → the blow that would fell one leaves them on 1 HP: the other wins;
//               or one yields, leaves, walks too far away (no winner), or time runs out
//
// Rooms where Legends fight (the wilds, Terra, the capital's duel bubbles)
// own one of these and ask it, for every blow between two Legends, whether a
// duel decides it (SimHooks.pvp, SimHooks.spare). The capital has no fighting
// of its own: there, accepting forms a bubble (host.bubble: a DuelRoom at
// the spot) and the fight happens in it (decisions.md "Duels anywhere").

import type { Client, Room } from "@colyseus/core";
import {
  DUEL,
  SOCIAL_MESSAGES,
  WILDS_MESSAGES,
  type DuelChallengeRequest,
  type DuelOffer,
  type DuelReplyRequest,
  type DuelState,
  type SocialResponse,
} from "@eternal-nexus/shared";
import { ABUSE_ERROR, allowSocial } from "../security/limits";
import { pickOne, socialHub } from "../social/hub";

/** What the room lends the duels. */
export interface DuelHost {
  /** The Legend's body in this copy (by account), if they're here and standing. */
  body(uid: string): { id: string; x: number; z: number; alive: boolean } | null;
  name(uid: string): string;
  send(uid: string, type: string, message: unknown): void;
  /** A line in this copy's chat. */
  announce(text: string): void;
  now(): number;
  /**
   * The capital: no fighting here, so an accepted duel forms a bubble
   * elsewhere (a DuelRoom); resolves to an error, or null once both are sent.
   */
  bubble?(a: string, b: string): Promise<string | null>;
  /** A duel ended (the capital's bubble closes after it). */
  onEnd?(a: string, b: string): void;
}

interface Offer {
  id: string;
  from: string;
  to: string;
  expiresAt: number;
}

interface Duel {
  a: string;
  b: string;
  startsAt: number;
  endsAt: number;
}

export class Duels {
  private offers = new Map<string, Offer>();
  /** Each duellist (account) → their duel. */
  private active = new Map<string, Duel>();
  private seq = 0;

  constructor(private host: DuelHost) {}

  /** The duel this Legend is in, if any. */
  of(uid: string): Duel | undefined {
    return this.active.get(uid);
  }

  /** The other duellist's body in this copy, while this Legend is in a duel ("" if none): the bubble is drawn around the two. */
  foeBody(uid: string): string {
    const d = this.active.get(uid);
    if (!d) return "";
    return this.host.body(d.a === uid ? d.b : d.a)?.id ?? "";
  }

  /** Challenges another Legend in this copy (already resolved from what was typed). */
  challenge(from: string, to: string): SocialResponse {
    const now = this.host.now();
    const toName = this.host.name(to);
    if (from === to) return { ok: false, error: "You can't duel yourself." };
    // Blocked either way: no challenge (and no hint which way).
    if (socialHub().blockedEither(from, to)) return { ok: false, error: `You can't challenge ${toName}.` };
    if (this.active.has(from)) return { ok: false, error: "Finish your duel first." };
    if (this.active.has(to)) return { ok: false, error: `${toName} is already in a duel.` };
    const me = this.host.body(from);
    const them = this.host.body(to);
    if (!me) return { ok: false, error: "Stand up first." };
    if (!them) return { ok: false, error: `${toName} isn't standing here.` };
    for (const o of this.offers.values()) {
      if (o.expiresAt < now) this.offers.delete(o.id);
      else if (o.from === from && o.to === to) return { ok: true, note: `You already challenged ${toName}.` };
    }
    const offer: Offer = { id: `duel-${now.toString(36)}-${++this.seq}`, from, to, expiresAt: now + DUEL.offerMs };
    this.offers.set(offer.id, offer);
    this.host.send(to, WILDS_MESSAGES.duelOffer, { id: offer.id, from: this.host.name(from), expiresAt: offer.expiresAt } satisfies DuelOffer);
    return { ok: true, note: `You challenged ${toName} to a duel.` };
  }

  async reply(uid: string, id: unknown, accept: boolean): Promise<SocialResponse> {
    const now = this.host.now();
    const offer = typeof id === "string" ? this.offers.get(id) : undefined;
    if (!offer || offer.to !== uid || offer.expiresAt < now) {
      if (offer) this.offers.delete(offer.id);
      return { ok: false, error: "That challenge has lapsed." };
    }
    this.offers.delete(offer.id);
    const fromName = this.host.name(offer.from);
    if (!accept) {
      this.host.send(offer.from, SOCIAL_MESSAGES.notice, { text: `${this.host.name(uid)} declined your duel.` });
      return { ok: true };
    }
    if (this.active.has(uid)) return { ok: false, error: "Finish your duel first." };
    if (this.active.has(offer.from)) return { ok: false, error: `${fromName} is already in a duel.` };
    const a = this.host.body(offer.from);
    const b = this.host.body(uid);
    if (!a || !b) return { ok: false, error: `${fromName} isn't standing here any more.` };
    if (Math.hypot(a.x - b.x, a.z - b.z) > DUEL.startRange) return { ok: false, error: `Walk closer to ${fromName} first (within ${DUEL.startRange} m).` };
    if (socialHub().blockedEither(uid, offer.from)) return { ok: false, error: "That challenge has lapsed." };
    if (this.host.bubble) {
      // The capital: the fight happens in a bubble of its own.
      for (const o of this.offers.values()) if ([o.from, o.to].some((u) => u === offer.from || u === uid)) this.offers.delete(o.id);
      const error = await this.host.bubble(offer.from, uid);
      return error ? { ok: false, error } : { ok: true };
    }
    this.begin(offer.from, uid);
    return { ok: true };
  }

  /** Starts a duel between two Legends here (after an accepted challenge, or as a bubble opens). */
  begin(aUid: string, bUid: string) {
    const now = this.host.now();
    const a = this.host.body(aUid);
    const b = this.host.body(bUid);
    const duel: Duel = { a: aUid, b: bUid, startsAt: now + DUEL.countdown * 1000, endsAt: now + (DUEL.countdown + DUEL.maxSeconds) * 1000 };
    this.active.set(duel.a, duel);
    this.active.set(duel.b, duel);
    // Any other challenges to or from either lapse.
    for (const o of this.offers.values()) if ([o.from, o.to].some((u) => u === duel.a || u === duel.b)) this.offers.delete(o.id);
    for (const [me, other] of [
      [duel.a, duel.b],
      [duel.b, duel.a],
    ] as const)
      this.host.send(me, WILDS_MESSAGES.duelState, {
        kind: "started",
        opponent: this.host.name(other),
        startsAt: duel.startsAt,
        endsAt: duel.endsAt,
        ...(a && b ? { ids: [a.id, b.id] as [string, string] } : {}),
      } satisfies DuelState);
    this.host.announce(`${this.host.name(duel.a)} and ${this.host.name(duel.b)} begin a duel.`);
  }

  /** Gives up (the other wins). */
  yieldDuel(uid: string): SocialResponse {
    const d = this.active.get(uid);
    if (!d) return { ok: false, error: "You're not in a duel." };
    this.end(d, d.a === uid ? d.b : d.a, "yielded");
    return { ok: true };
  }

  /** Between two bodies (accounts): "fight" once their duel has begun, "bubble" if either is duelling otherwise. */
  between(a: string, b: string): "fight" | "bubble" | null {
    const da = this.active.get(a);
    const db = this.active.get(b);
    if (!da && !db) return null;
    if (da && da === db) return this.host.now() >= da.startsAt ? "fight" : "bubble";
    return "bubble";
  }

  /** The blow that would fell `victim` came from their opponent: spared on 1 HP, and the duel is won. */
  spare(victim: string, attacker: string): boolean {
    const d = this.active.get(victim);
    if (!d || this.active.get(attacker) !== d) return false;
    this.end(d, attacker, "defeated");
    return true;
  }

  /** Each tick: offers lapse; duels end on time or when the two are too far apart (or one is gone). */
  step() {
    const now = this.host.now();
    for (const o of this.offers.values()) if (o.expiresAt < now) this.offers.delete(o.id);
    for (const d of new Set(this.active.values())) {
      const a = this.host.body(d.a);
      const b = this.host.body(d.b);
      if (!a || !b) this.end(d, a ? d.a : b ? d.b : null, "left");
      else if (now >= d.endsAt) this.end(d, null, "time");
      else if (Math.hypot(a.x - b.x, a.z - b.z) > DUEL.leaveRange) this.end(d, null, "apart");
    }
  }

  /** The Legend left this copy: their duel ends (the other wins) and their offers go. */
  leave(uid: string) {
    for (const o of this.offers.values()) if (o.from === uid || o.to === uid) this.offers.delete(o.id);
    const d = this.active.get(uid);
    if (d) this.end(d, d.a === uid ? d.b : d.a, "left");
  }

  private end(d: Duel, winner: string | null, why: Extract<DuelState, { kind: "ended" }>["why"]) {
    if (this.active.get(d.a) !== d) return;
    this.active.delete(d.a);
    this.active.delete(d.b);
    this.host.onEnd?.(d.a, d.b);
    for (const [me, other] of [
      [d.a, d.b],
      [d.b, d.a],
    ] as const) {
      const outcome = winner === null ? "draw" : winner === me ? "won" : "lost";
      this.host.send(me, WILDS_MESSAGES.duelState, { kind: "ended", opponent: this.host.name(other), outcome, why } satisfies DuelState);
    }
    const [an, bn] = [this.host.name(d.a), this.host.name(d.b)];
    if (winner) {
      const loser = winner === d.a ? bn : an;
      this.host.announce(`${this.host.name(winner)} won the duel against ${loser}${why === "yielded" ? ` (${loser} yielded)` : why === "left" ? ` (${loser} left)` : ""}.`);
    } else this.host.announce(`The duel between ${an} and ${bn} ended without a winner.`);
  }
}

/**
 * The duel messages for a room where Legends fight (the wilds, Terra) or
 * meet (the capital): challenge by name or its start (Legends in this room
 * only), answer, yield.
 */
export function registerDuelHandlers(room: Room, duels: Duels, uidOf: (client: Client) => string | null, here: (uid: string) => boolean) {
  room.onMessage(WILDS_MESSAGES.duelChallenge, (client, m: DuelChallengeRequest): SocialResponse => {
    const uid = uidOf(client);
    if (!uid) return { ok: false, error: "Not here." };
    if (!allowSocial(uid)) return { ok: false, error: ABUSE_ERROR };
    const r = socialHub().resolveOnline(uid, m?.name, true);
    if (r.kind === "many") return pickOne(r);
    const other = r.kind === "one" ? r.uid : undefined;
    if (!other || !here(other))
      return { ok: false, error: r.kind === "none" && r.query ? `No Legend here has a name starting with “${r.query}”.` : "Challenge someone with /duel Name." };
    return duels.challenge(uid, other);
  });
  room.onMessage(WILDS_MESSAGES.duelReply, async (client, m: DuelReplyRequest): Promise<SocialResponse> => {
    const uid = uidOf(client);
    return uid ? duels.reply(uid, m?.id, m?.accept === true) : { ok: false, error: "Not here." };
  });
  room.onMessage(WILDS_MESSAGES.duelYield, (client): SocialResponse => {
    const uid = uidOf(client);
    return uid ? duels.yieldDuel(uid) : { ok: false, error: "Not here." };
  });
}
