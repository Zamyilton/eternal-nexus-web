// Duels in a copy of the wilds (canon "Duels": a mutually agreed fight that
// either Legend may ask for and the other must accept; a bubble keeps
// everyone else out; no karma, no loot, nothing lost). Legends fight only in
// the wilds in this build, so that's where duels happen (decisions.md).
//
//   challenge → an offer to the other Legend (lapses after DUEL.offerMs)
//   accept    → both within DUEL.startRange; a short countdown; then blows land
//   the end   → the blow that would fell one leaves them on 1 HP: the other wins;
//               or one yields, leaves, walks too far away (no winner), or time runs out
//
// The room (WildsRoom) owns one of these and asks it, for every blow between
// two Legends, whether a duel decides it (WildsHooks.duel, CombatHooks.spare).

import {
  DUEL,
  SOCIAL_MESSAGES,
  WILDS_MESSAGES,
  type DuelOffer,
  type DuelState,
  type SocialResponse,
} from "@eternal-nexus/shared";

/** What the room lends the duels. */
export interface DuelHost {
  /** The Legend's body in this copy (by account), if they're here and standing. */
  body(uid: string): { id: string; x: number; z: number; alive: boolean } | null;
  name(uid: string): string;
  send(uid: string, type: string, message: unknown): void;
  /** A line in this copy's chat. */
  announce(text: string): void;
  now(): number;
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

  /** Challenges another Legend in this copy (already resolved from what was typed). */
  challenge(from: string, to: string): SocialResponse {
    const now = this.host.now();
    const toName = this.host.name(to);
    if (from === to) return { ok: false, error: "You can't duel yourself." };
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

  reply(uid: string, id: unknown, accept: boolean): SocialResponse {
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
    const duel: Duel = { a: offer.from, b: uid, startsAt: now + DUEL.countdown * 1000, endsAt: now + (DUEL.countdown + DUEL.maxSeconds) * 1000 };
    this.active.set(duel.a, duel);
    this.active.set(duel.b, duel);
    // Any other challenges to or from either lapse.
    for (const o of this.offers.values()) if ([o.from, o.to].some((u) => u === duel.a || u === duel.b)) this.offers.delete(o.id);
    for (const [me, other] of [
      [duel.a, duel.b],
      [duel.b, duel.a],
    ] as const)
      this.host.send(me, WILDS_MESSAGES.duelState, { kind: "started", opponent: this.host.name(other), startsAt: duel.startsAt, endsAt: duel.endsAt } satisfies DuelState);
    this.host.announce(`${this.host.name(duel.a)} and ${this.host.name(duel.b)} begin a duel.`);
    return { ok: true };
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
