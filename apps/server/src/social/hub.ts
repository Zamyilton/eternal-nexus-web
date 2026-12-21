// The social hub: who is online anywhere on this game server (Aetheria or a
// Terra run), and everything that crosses rooms: whispers, party chat, party
// invites and membership, party status for the HUD, and block lists.
//
// Every game room registers its players here (attach/detach) and forwards
// their social requests. Messages are delivered straight to each player's
// connection, whichever room it belongs to.
//
// One process holds the whole hub, which matches today's single game server.
// If the server is ever split across processes, this moves to a shared store
// (e.g. Redis presence and pub/sub), behind the same methods.

import type { Client } from "@colyseus/core";
import {
  FRIEND_REQUESTS_MAX,
  FRIENDS_MAX,
  INVITE_TTL_MS,
  OFFLINE_GRACE_MS,
  PARTY_MAX,
  SOCIAL_MESSAGES,
  type ChatLine,
  type ClassId,
  type FriendView,
  type MemberLocation,
  type PartyInviteView,
  type PartyView,
  type SocialNotice,
  type SocialResponse,
  type SocialState,
  ZONE_NAME,
  bountyNow,
  type BountyNotice,
  type BountyState,
  NAME_CHOICES_MAX,
  NAME_SEARCH_WIDE_MIN,
  cleanNameQuery,
  nameMatches,
  sortChoices,
  type NameChoice,
  type NamePurpose,
  type NameSearchResponse,
  type NameWhere,
} from "@eternal-nexus/shared";
import { filterChat } from "../chat/filter";
import { CHAT_LIMITS, RateLimiter } from "../chat/limits";
import { getServices, type FriendEntry, type FriendsDoc } from "../services";

export type RoomKind = "aetheria" | "terra" | "forest" | "plains" | "arcadia";

/** A player's connection and live status, as the room they're in reports it. */
export interface Attachment {
  uid: string;
  name: string;
  classId: ClassId;
  level: number;
  client: Client;
  room: RoomKind;
  roomId: string;
  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  alive: boolean;
  floor: number;
  checkpoint: number;
}

type Known = Omit<Attachment, "client" | "room" | "roomId">;

interface Party {
  id: string;
  leader: string;
  members: string[];
  run: { roomId: string; members: string[]; start: number } | null;
  /** Members who agreed to friendly sparring (on only while every member has). */
  spar: Set<string>;
}

export interface RunTicket {
  /** The party travelling ("" for a lone Legend on a shared floor). */
  partyId: string;
  members: string[];
  start: number;
  /** A shared floor (several parties and lone Legends; TerraRoom placeOnSharedFloor). */
  shared?: boolean;
  expiresAt: number;
}

interface Invite {
  id: string;
  from: string;
  to: string;
  expiresAt: number;
}

/** A private line plus what only the server knows, for reports. */
export interface PrivateLine extends ChatLine {
  senderUid: string;
  original: string;
  /** Everyone who received it (only they may report it). */
  recipients: string[];
}

interface Talker {
  chat: RateLimiter;
  lastText: string;
  lastAt: number;
}

const LOG_KEEP = 1000;
const ERR_OFFLINE = (name: string) => `${name} isn't online right now.`;

/** Name searches as a player types (a picker): this many in this window, ms. */
const SEARCH_LIMIT = { burst: 15, windowMs: 10_000 };
/** Searches that read the store (offline Legends, friend requests): this many in this window, ms. */
const WIDE_SEARCH_LIMIT = { burst: 20, windowMs: 60_000 };

/** Whom a typed name means (names.ts). */
export type Resolved = { kind: "one"; uid: string } | { kind: "many"; query: string; choices: NameChoice[] } | { kind: "none"; query: string };

/** The answer when a typed name fits several Legends: the player picks one. */
export function pickOne(r: Extract<Resolved, { kind: "many" }>): { ok: false; error: string; choices: NameChoice[] } {
  return { ok: false, error: `Several Legends start with “${r.query}”. Pick one.`, choices: r.choices };
}

export class SocialHub {
  private online = new Map<string, Attachment>();
  /** Last known details of everyone seen (party members who are offline still show). */
  private known = new Map<string, Known>();
  private uidByName = new Map<string, string>();
  private blocks = new Map<string, Map<string, string>>();
  private parties = new Map<string, Party>();
  private partyOf = new Map<string, string>();
  private invites = new Map<string, Invite>();
  private talkers = new Map<string, Talker>();
  private log = new Map<string, PrivateLine>();
  private offlineTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private pushTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private seq = 0;
  private tickets = new Map<string, RunTicket>();
  /** friends/{uid} of everyone seen since the server started (kept in step with every change made here). */
  private friendDocs = new Map<string, FriendsDoc>();
  /** Accounts with the `admin` claim (from their latest sign-in token). */
  private admins = new Set<string>();

  /* ---------- Presence ---------- */

  /** Loads the player's block list and friends (before they join a room) and notes whether they're an owner account. */
  async prepare(uid: string, admin = false): Promise<void> {
    if (admin) this.admins.add(uid);
    else this.admins.delete(uid);
    await this.loadSocial(uid);
  }

  private async loadSocial(uid: string) {
    const store = getServices().store;
    if (!this.blocks.has(uid)) {
      const list = await store.loadBlocks(uid);
      this.blocks.set(uid, new Map(list.map((b) => [b.uid, b.name])));
    }
    if (!this.friendDocs.has(uid)) this.friendDocs.set(uid, await store.loadFriends(uid));
  }

  /** Checked by the rooms before any owner tool runs. */
  isAdmin(uid: string) {
    return this.admins.has(uid);
  }

  attach(a: Attachment) {
    this.online.set(a.uid, a);
    this.remember(a);
    const t = this.offlineTimers.get(a.uid);
    if (t) clearTimeout(t);
    this.offlineTimers.delete(a.uid);
    this.pushState(a.uid);
    this.pushPartyOf(a.uid);
    this.pushFriendsOf(a.uid);
  }

  /** The player's connection closed. Party members keep their place for a while. */
  detach(uid: string, client: Client) {
    const a = this.online.get(uid);
    if (!a || a.client !== client) return;
    this.online.delete(uid);
    this.pushPartyOf(uid);
    this.pushFriendsOf(uid);
    if (!this.partyOf.has(uid)) return;
    this.offlineTimers.set(
      uid,
      setTimeout(() => {
        this.offlineTimers.delete(uid);
        if (!this.online.has(uid)) this.removeFromParty(uid, "offline");
      }, OFFLINE_GRACE_MS),
    );
  }

  /** Live status from the room (HP in a fight, the floor reached…). Party HUDs refresh a few times a second at most. */
  update(uid: string, status: Partial<Omit<Attachment, "uid" | "client">>) {
    const a = this.online.get(uid);
    if (!a) return;
    const moved = (status.floor !== undefined && status.floor !== a.floor) || (status.room !== undefined && status.room !== a.room);
    Object.assign(a, status);
    this.remember(a);
    const pid = this.partyOf.get(uid);
    if (pid) this.schedulePartyPush(pid);
    if (moved) this.pushFriendsOf(uid);
  }

  isOnline(uid: string) {
    return this.online.has(uid);
  }

  where(uid: string): Attachment | undefined {
    return this.online.get(uid);
  }

  private remember(a: Attachment | Known) {
    const { uid, name, classId, level, hp, maxHp, mana, maxMana, alive, floor, checkpoint } = a;
    this.known.set(uid, { uid, name, classId, level, hp, maxHp, mana, maxMana, alive, floor, checkpoint });
    this.uidByName.set(name.toLowerCase(), uid);
  }

  private uidOf(name: unknown): string | undefined {
    return typeof name === "string" ? this.uidByName.get(name.trim().toLowerCase()) : undefined;
  }

  private nameOf(uid: string) {
    return this.known.get(uid)?.name ?? "A Legend";
  }

  private send(uid: string, type: string, payload: unknown) {
    const a = this.online.get(uid);
    if (!a) return;
    try {
      a.client.send(type, payload);
    } catch {
      // The connection is closing; the room will detach it.
    }
  }

  notice(uid: string, text: string) {
    this.send(uid, SOCIAL_MESSAGES.notice, { text } satisfies SocialNotice);
  }

  /* ---------- Name shortcuts (names.ts) ---------- */

  private searchLimits = new Map<string, RateLimiter>();
  private wideLimits = new Map<string, RateLimiter>();

  private limited(map: Map<string, RateLimiter>, uid: string, limit: { burst: number; windowMs: number }): boolean {
    let r = map.get(uid);
    if (!r) map.set(uid, (r = new RateLimiter(limit.burst, limit.windowMs)));
    return !r.allow(Date.now());
  }

  private choiceOf(uid: string, where: NameWhere): NameChoice {
    const k = this.known.get(uid);
    return { name: k?.name ?? "A Legend", classId: k?.classId ?? "swordsman", level: k?.level ?? 1, where };
  }

  /**
   * Online Legends whose name starts with `q`: in the asker's copy of the zone
   * (the same room) or elsewhere. Never the asker, never anyone blocked either way.
   */
  private onlineMatches(uid: string, q: string, where: "here" | "elsewhere"): string[] {
    const room = this.online.get(uid)?.roomId;
    const out: string[] = [];
    for (const a of this.online.values()) {
      if (a.uid === uid || !nameMatches(a.name, q) || this.blockedEither(uid, a.uid)) continue;
      if ((a.roomId === room) === (where === "here")) out.push(a.uid);
    }
    return out;
  }

  /**
   * Whom a typed name means for an invite, a whisper or a duel: the Legend with
   * exactly that name if they're online (anywhere, or in this room with
   * `sameRoom`), else whoever is online in the asker's copy of the zone with a
   * name starting with it.
   */
  resolveOnline(uid: string, typed: unknown, sameRoom = false): Resolved {
    const exact = this.uidOf(typed);
    const room = this.online.get(uid)?.roomId;
    if (exact && this.online.has(exact) && (!sameRoom || this.online.get(exact)!.roomId === room)) return { kind: "one", uid: exact };
    const q = cleanNameQuery(typed);
    const found = q ? this.onlineMatches(uid, q, "here") : [];
    if (found.length === 1) return { kind: "one", uid: found[0]! };
    if (!found.length) return { kind: "none", query: q || String(typed ?? "").trim() };
    return { kind: "many", query: q, choices: sortChoices(found.map((u) => this.choiceOf(u, "here")), q).slice(0, NAME_CHOICES_MAX) };
  }

  /**
   * Candidates for a friend request: online in the asker's copy first, then
   * online elsewhere, then offline (those two need NAME_SEARCH_WIDE_MIN
   * letters; offline reads the store, so it's rate-limited). Not the asker,
   * not their friends already, never anyone blocked either way.
   */
  private async friendCandidates(uid: string, q: string): Promise<{ choices: Array<NameChoice & { uid: string }>; hint?: string }> {
    const mine = this.friendsOf(uid).friends;
    const notFriend = (u: string) => !mine.some((f) => f.uid === u);
    const here = this.onlineMatches(uid, q, "here").filter(notFriend);
    const list: Array<NameChoice & { uid: string }> = here.map((u) => ({ uid: u, ...this.choiceOf(u, "here") }));
    if (q.length < NAME_SEARCH_WIDE_MIN) {
      return { choices: sortChoices(list, q).slice(0, NAME_CHOICES_MAX), hint: `Type ${NAME_SEARCH_WIDE_MIN} letters to look beyond this place.` };
    }
    for (const u of this.onlineMatches(uid, q, "elsewhere").filter(notFriend)) list.push({ uid: u, ...this.choiceOf(u, "online") });
    let hint: string | undefined;
    if (this.limited(this.wideLimits, uid, WIDE_SEARCH_LIMIT)) {
      hint = "Searching a lot: offline Legends will show again in a moment.";
    } else {
      const found = await getServices().store.searchLegends(q, NAME_CHOICES_MAX * 2);
      for (const l of found) {
        if (l.uid === uid || this.online.has(l.uid) || !notFriend(l.uid)) continue;
        // Their own block list too: someone who blocked the asker never shows.
        await this.loadSocial(l.uid);
        if (this.blockedEither(uid, l.uid)) continue;
        list.push({ uid: l.uid, name: l.name, classId: l.classId, level: l.level, where: "offline" });
      }
    }
    return { choices: sortChoices(list, q).slice(0, NAME_CHOICES_MAX), ...(hint ? { hint } : {}) };
  }

  /** Names starting with what the player typed, for a picker (rate-limited). */
  async searchNames(uid: string, typed: unknown, purpose: NamePurpose): Promise<NameSearchResponse> {
    const q = cleanNameQuery(typed);
    if (!q) return { ok: true, choices: [] };
    if (this.limited(this.searchLimits, uid, SEARCH_LIMIT)) return { ok: false, error: "Searching too fast. Wait a moment." };
    if (purpose === "friend") {
      const { choices, hint } = await this.friendCandidates(uid, q);
      return { ok: true, choices: choices.map(({ uid: _u, ...c }) => c), ...(hint ? { hint } : {}) };
    }
    const here = this.onlineMatches(uid, q, "here").map((u) => this.choiceOf(u, "here"));
    return { ok: true, choices: sortChoices(here, q).slice(0, NAME_CHOICES_MAX) };
  }

  /* ---------- Blocking ---------- */

  /** True if either player blocked the other. */
  blockedEither(a: string, b: string): boolean {
    return Boolean(this.blocks.get(a)?.has(b) || this.blocks.get(b)?.has(a));
  }

  async block(uid: string, name: unknown): Promise<SocialResponse> {
    const other = this.uidOf(name);
    if (!other) return { ok: false, error: "There's no Legend by that name online." };
    if (other === uid) return { ok: false, error: "You can't block yourself." };
    const list = this.blocks.get(uid) ?? new Map<string, string>();
    if (list.has(other)) return { ok: true };
    list.set(other, this.nameOf(other));
    this.blocks.set(uid, list);
    // Pending invites between the two lapse.
    for (const inv of this.invites.values())
      if ((inv.from === uid && inv.to === other) || (inv.from === other && inv.to === uid)) this.invites.delete(inv.id);
    // No longer friends, and any friend request between them is gone.
    await this.changeFriends(uid, other, (a, b) => {
      const drop = (list: FriendEntry[], who: string) => list.filter((f) => f.uid !== who);
      return {
        ok: true,
        a: { friends: drop(a.friends, other), incoming: drop(a.incoming, other), outgoing: drop(a.outgoing, other) },
        b: { friends: drop(b.friends, uid), incoming: drop(b.incoming, uid), outgoing: drop(b.outgoing, uid) },
      };
    });
    await this.saveBlocks(uid);
    this.pushState(uid);
    this.pushState(other);
    return { ok: true, note: `${this.nameOf(other)} is blocked: they can't whisper to you or invite you, and you won't see their chat.` };
  }

  async unblock(uid: string, name: unknown): Promise<SocialResponse> {
    const list = this.blocks.get(uid);
    const other = [...(list?.entries() ?? [])].find(
      ([, n]) => typeof name === "string" && n.toLowerCase() === name.trim().toLowerCase(),
    )?.[0];
    if (!list || !other) return { ok: false, error: "You haven't blocked anyone by that name." };
    // (Unblocking doesn't make them friends again; either can send a new request.)
    list.delete(other);
    await this.saveBlocks(uid);
    this.pushState(uid);
    return { ok: true, note: `${this.nameOf(other)} is unblocked.` };
  }

  private async saveBlocks(uid: string) {
    const list = [...(this.blocks.get(uid)?.entries() ?? [])].map(([u, name]) => ({ uid: u, name }));
    await getServices().store.saveBlocks(uid, list);
  }

  /* ---------- Friends ---------- */

  private friendsOf(uid: string): FriendsDoc {
    return this.friendDocs.get(uid) ?? { friends: [], incoming: [], outgoing: [] };
  }

  /** Friends (as either side's list says; both are always changed together). */
  areFriends(a: string, b: string): boolean {
    return this.friendsOf(a).friends.some((f) => f.uid === b) || this.friendsOf(b).friends.some((f) => f.uid === a);
  }

  /* ---------- The bounty board (canon: bounties are posted galaxy-wide) ---------- */

  /** Legends with a bounty the server has seen since it started: name, bounty and when it was last set. */
  readonly bounties = new Map<string, { name: string; bounty: BountyState }>();

  setBounty(uid: string, name: string, bounty: BountyState | undefined) {
    if (bounty && bounty.amount > 0) this.bounties.set(uid, { name, bounty });
    else this.bounties.delete(uid);
  }

  board(now: number): BountyNotice[] {
    const out: BountyNotice[] = [];
    for (const [uid, b] of this.bounties) {
      const amount = bountyNow(b.bounty, now);
      if (amount <= 0) {
        this.bounties.delete(uid);
        continue;
      }
      const a = this.online.get(uid);
      out.push({ name: b.name, amount, kills: b.bounty.kills, seen: a ? ZONE_NAME[a.room === "terra" ? "aetheria" : a.room] : null });
    }
    return out.sort((x, y) => y.amount - x.amount);
  }

  /** Online friends see this player's status change (throttled like the party HUD). */
  private pushFriendsOf(uid: string) {
    for (const f of this.friendsOf(uid).friends) if (this.online.has(f.uid)) this.schedulePush(f.uid);
  }

  /** Both players' friend documents, changed together in the store, then here. */
  private async changeFriends(
    a: string,
    b: string,
    change: (fa: FriendsDoc, fb: FriendsDoc) => { ok: true; a: FriendsDoc; b: FriendsDoc } | { ok: false; error: string },
  ): Promise<SocialResponse> {
    const out = await getServices().store.updateFriends(a, b, change);
    if (!out.ok) return out;
    this.friendDocs.set(a, out.a);
    this.friendDocs.set(b, out.b);
    this.pushState(a);
    this.pushState(b);
    return { ok: true };
  }

  /** Someone by name, online or not: their account and exact name. */
  private async findByName(name: unknown): Promise<{ uid: string; name: string } | null> {
    if (typeof name !== "string" || !name.trim()) return null;
    const online = this.uidOf(name);
    if (online) return { uid: online, name: this.nameOf(online) };
    return getServices().store.findLegend(name.trim().slice(0, 32));
  }

  /** A Legend by name, online or not (owner tools). */
  lookup(name: string) {
    return this.findByName(name);
  }

  /** Sends a friend request (or, if they already asked, accepts theirs). */
  async friendRequest(uid: string, name: unknown): Promise<SocialResponse> {
    let other = await this.findByName(name);
    if (!other) {
      // The start of a name: one match goes ahead, several are offered to pick from.
      const q = cleanNameQuery(name);
      const { choices, hint } = q ? await this.friendCandidates(uid, q) : { choices: [] };
      if (choices.length > 1)
        return pickOne({ kind: "many", query: q, choices: choices.map(({ uid: _u, ...c }) => c) });
      if (!choices.length) return { ok: false, error: hint && q ? `No Legend here starts with “${q}”. ${hint}` : "There's no Legend by that name." };
      other = { uid: choices[0]!.uid, name: choices[0]!.name };
    }
    if (other.uid === uid) return { ok: false, error: "You can't befriend yourself." };
    await this.loadSocial(other.uid);
    // Blocked either way: no request (and no hint which way).
    if (this.blockedEither(uid, other.uid)) return { ok: false, error: `You can't send ${other.name} a friend request.` };
    const mine = this.friendsOf(uid);
    if (mine.friends.some((f) => f.uid === other.uid)) return { ok: true, note: `${other.name} is already your friend.` };
    if (mine.incoming.some((f) => f.uid === other.uid)) return this.friendReply(uid, other.name, true);
    if (mine.outgoing.some((f) => f.uid === other.uid)) return { ok: true, note: `You already asked ${other.name}.` };
    const me = this.nameOf(uid);
    const res = await this.changeFriends(uid, other.uid, (a, b) => {
      if (a.outgoing.length >= FRIEND_REQUESTS_MAX)
        return { ok: false, error: `You have ${FRIEND_REQUESTS_MAX} friend requests waiting. Wait for answers or take some back.` };
      if (a.friends.length >= FRIENDS_MAX) return { ok: false, error: `You have the most friends allowed (${FRIENDS_MAX}).` };
      if (b.friends.length >= FRIENDS_MAX || b.incoming.length >= FRIENDS_MAX)
        return { ok: false, error: `${other.name} can't take more friend requests.` };
      const at = Date.now();
      return {
        ok: true,
        a: { ...a, outgoing: [...a.outgoing.filter((f) => f.uid !== other.uid), { uid: other.uid, name: other.name, at }] },
        b: { ...b, incoming: [...b.incoming.filter((f) => f.uid !== uid), { uid, name: me, at }] },
      };
    });
    if (!res.ok) return res;
    this.notice(other.uid, `${me} sent you a friend request.`);
    return { ok: true, note: `Friend request sent to ${other.name}.` };
  }

  async friendReply(uid: string, name: unknown, accept: boolean): Promise<SocialResponse> {
    const req = this.friendsOf(uid).incoming.find((f) => typeof name === "string" && f.name.toLowerCase() === name.trim().toLowerCase());
    if (!req) return { ok: false, error: "That friend request isn't there any more." };
    await this.loadSocial(req.uid);
    const me = this.nameOf(uid);
    const res = await this.changeFriends(uid, req.uid, (a, b) => {
      const at = Date.now();
      const a2: FriendsDoc = {
        ...a,
        incoming: a.incoming.filter((f) => f.uid !== req.uid),
        outgoing: a.outgoing.filter((f) => f.uid !== req.uid),
      };
      const b2: FriendsDoc = { ...b, outgoing: b.outgoing.filter((f) => f.uid !== uid), incoming: b.incoming.filter((f) => f.uid !== uid) };
      if (accept && !this.blockedEither(uid, req.uid)) {
        if (a.friends.length >= FRIENDS_MAX) return { ok: false, error: `You have the most friends allowed (${FRIENDS_MAX}).` };
        if (!a2.friends.some((f) => f.uid === req.uid)) a2.friends = [...a2.friends, { uid: req.uid, name: req.name, at }];
        if (!b2.friends.some((f) => f.uid === uid)) b2.friends = [...b2.friends, { uid, name: me, at }];
      }
      return { ok: true, a: a2, b: b2 };
    });
    if (!res.ok) return res;
    if (accept) {
      this.notice(req.uid, `${me} accepted your friend request.`);
      return { ok: true, note: `You and ${req.name} are now friends.` };
    }
    return { ok: true };
  }

  /** Removes a friend, takes back a request you sent, or turns down one you got. */
  async friendRemove(uid: string, name: unknown): Promise<SocialResponse> {
    const doc = this.friendsOf(uid);
    const match = (f: FriendEntry) => typeof name === "string" && f.name.toLowerCase() === name.trim().toLowerCase();
    const entry = doc.friends.find(match) ?? doc.outgoing.find(match) ?? doc.incoming.find(match);
    if (!entry) return { ok: false, error: "They're not on your friends list." };
    const wasFriend = doc.friends.some(match);
    await this.loadSocial(entry.uid);
    const res = await this.changeFriends(uid, entry.uid, (a, b) => {
      const drop = (list: FriendEntry[], who: string) => list.filter((f) => f.uid !== who);
      return {
        ok: true,
        a: { friends: drop(a.friends, entry.uid), incoming: drop(a.incoming, entry.uid), outgoing: drop(a.outgoing, entry.uid) },
        b: { friends: drop(b.friends, uid), incoming: drop(b.incoming, uid), outgoing: drop(b.outgoing, uid) },
      };
    });
    if (!res.ok) return res;
    return { ok: true, note: wasFriend ? `${entry.name} is no longer your friend.` : `Friend request to ${entry.name} withdrawn.` };
  }

  /** Whom this Legend may send Nexium to: friends and party members (not anyone blocked either way). */
  transferTargets(uid: string): Array<{ uid: string; name: string }> {
    const out = new Map<string, string>();
    for (const f of this.friendsOf(uid).friends) out.set(f.uid, this.known.get(f.uid)?.name ?? f.name);
    for (const m of this.partyFor(uid)?.members ?? []) if (m !== uid) out.set(m, this.nameOf(m));
    return [...out]
      .filter(([other]) => !this.blockedEither(uid, other))
      .map(([u, name]) => ({ uid: u, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  private friendViews(uid: string): FriendView[] {
    return this.friendsOf(uid)
      .friends.map((f): FriendView => {
        const a = this.online.get(f.uid);
        const location: MemberLocation = a ? a.room : "offline";
        return { name: this.known.get(f.uid)?.name ?? f.name, online: Boolean(a), location, floor: a?.room === "terra" ? a.floor : 0 };
      })
      .sort((x, y) => Number(y.online) - Number(x.online) || x.name.localeCompare(y.name));
  }

  /* ---------- Whispers and party chat ---------- */

  private talker(uid: string): Talker {
    let t = this.talkers.get(uid);
    if (!t) this.talkers.set(uid, (t = { chat: new RateLimiter(CHAT_LIMITS.burst, CHAT_LIMITS.windowMs), lastText: "", lastAt: 0 }));
    return t;
  }

  /** The same checks as public chat: rate limits, no repeats, links refused, contact details masked, word list. */
  private check(uid: string, raw: unknown, key: string): { ok: true; text: string } | { ok: false; error: string } {
    const t = this.talker(uid);
    const now = Date.now();
    if (now - t.lastAt < CHAT_LIMITS.minGapMs || !t.chat.allow(now))
      return { ok: false, error: "You're sending messages too fast. Wait a moment." };
    const result = filterChat(raw);
    if (!result.ok) return result;
    if (`${key}|${result.text}` === t.lastText && now - t.lastAt < CHAT_LIMITS.repeatWindowMs)
      return { ok: false, error: "You just said that." };
    t.lastText = `${key}|${result.text}`;
    t.lastAt = now;
    return result;
  }

  whisper(uid: string, toName: unknown, raw: unknown): SocialResponse {
    const r = this.resolveOnline(uid, toName);
    if (r.kind === "many") return pickOne(r);
    const to = r.kind === "one" ? r.uid : undefined;
    if (!to || !this.online.has(to))
      return { ok: false, error: ERR_OFFLINE(typeof toName === "string" ? toName.trim() || "That Legend" : "That Legend") };
    if (to === uid) return { ok: false, error: "You can't whisper to yourself." };
    if (this.blocks.get(uid)?.has(to)) return { ok: false, error: `You blocked ${this.nameOf(to)}. Unblock them to whisper.` };
    if (this.blocks.get(to)?.has(uid)) return { ok: false, error: `${this.nameOf(to)} isn't taking whispers from you.` };
    const checked = this.check(uid, raw, `w:${to}`);
    if (!checked.ok) return checked;
    const line = this.record(
      { kind: "say", channel: "whisper", name: this.nameOf(uid), to: this.nameOf(to), text: checked.text },
      uid,
      String(raw),
      [to],
    );
    this.send(uid, "chatLine", line);
    this.send(to, "chatLine", line);
    return { ok: true };
  }

  partyChat(uid: string, raw: unknown): SocialResponse {
    const party = this.partyFor(uid);
    if (!party) return { ok: false, error: "You're not in a party. Invite someone with /invite Name." };
    const checked = this.check(uid, raw, "p");
    if (!checked.ok) return checked;
    // Members who blocked each other don't see each other's lines.
    const to = party.members.filter((m) => m !== uid && !this.blockedEither(uid, m));
    const line = this.record({ kind: "say", channel: "party", name: this.nameOf(uid), text: checked.text }, uid, String(raw), to);
    this.send(uid, "chatLine", line);
    for (const m of to) this.send(m, "chatLine", line);
    return { ok: true };
  }

  private record(line: Omit<ChatLine, "id" | "at">, senderUid: string, original: string, recipients: string[]): ChatLine {
    const full: PrivateLine = {
      ...line,
      id: `p-${Date.now().toString(36)}-${++this.seq}`,
      at: Date.now(),
      senderUid,
      original,
      recipients,
    };
    this.log.set(full.id, full);
    if (this.log.size > LOG_KEEP) this.log.delete(this.log.keys().next().value!);
    const { senderUid: _s, original: _o, recipients: _r, ...pub } = full;
    return pub;
  }

  /** A whisper or party line this player received (for reports), or undefined. */
  privateLineFor(uid: string, messageId: unknown): PrivateLine | undefined {
    const line = typeof messageId === "string" ? this.log.get(messageId) : undefined;
    return line && line.recipients.includes(uid) ? line : undefined;
  }

  /* ---------- Parties ---------- */

  partyFor(uid: string): Party | undefined {
    const id = this.partyOf.get(uid);
    return id ? this.parties.get(id) : undefined;
  }

  invite(uid: string, name: unknown): SocialResponse {
    const r = this.resolveOnline(uid, name);
    if (r.kind === "many") return pickOne(r);
    const to = r.kind === "one" ? r.uid : undefined;
    if (!to || !this.online.has(to))
      return { ok: false, error: ERR_OFFLINE(typeof name === "string" ? name.trim() || "That Legend" : "That Legend") };
    if (to === uid) return { ok: false, error: "You can't invite yourself." };
    const toName = this.nameOf(to);
    // Blocked either way: no invite (and no hint which way).
    if (this.blockedEither(uid, to)) return { ok: false, error: `You can't invite ${toName}.` };
    const party = this.partyFor(uid);
    if (party && party.leader !== uid) return { ok: false, error: "Only your party leader can invite." };
    if (party && party.members.length >= PARTY_MAX) return { ok: false, error: `Your party is full (${PARTY_MAX}).` };
    if (this.partyOf.has(to)) return { ok: false, error: `${toName} is already in a party.` };
    for (const inv of this.invites.values()) {
      if (inv.from === uid && inv.to === to && inv.expiresAt > Date.now()) return { ok: true, note: `You already invited ${toName}.` };
    }
    const inv: Invite = { id: `i-${Date.now().toString(36)}-${++this.seq}`, from: uid, to, expiresAt: Date.now() + INVITE_TTL_MS };
    this.invites.set(inv.id, inv);
    setTimeout(() => {
      if (this.invites.delete(inv.id)) this.pushState(to);
    }, INVITE_TTL_MS + 50);
    this.pushState(to);
    return { ok: true, note: `Invited ${toName} to your party.` };
  }

  reply(uid: string, inviteId: unknown, accept: boolean): SocialResponse {
    const inv = typeof inviteId === "string" ? this.invites.get(inviteId) : undefined;
    if (!inv || inv.to !== uid || inv.expiresAt < Date.now()) {
      if (inv) this.invites.delete(inv.id);
      this.pushState(uid);
      return { ok: false, error: "That invite has lapsed." };
    }
    this.invites.delete(inv.id);
    const fromName = this.nameOf(inv.from);
    if (!accept) {
      this.pushState(uid);
      this.notice(inv.from, `${this.nameOf(uid)} declined your party invite.`);
      return { ok: true };
    }
    if (this.partyOf.has(uid)) return { ok: false, error: "Leave your party first." };
    if (this.blockedEither(uid, inv.from)) return { ok: false, error: `You can't join ${fromName}'s party.` };
    let party = this.partyFor(inv.from);
    if (party && party.leader !== inv.from) return { ok: false, error: `${fromName} isn't leading a party any more.` };
    if (!party) {
      party = { id: `party-${Date.now().toString(36)}-${++this.seq}`, leader: inv.from, members: [inv.from], run: null, spar: new Set() };
      this.parties.set(party.id, party);
      this.partyOf.set(inv.from, party.id);
    }
    if (party.members.length >= PARTY_MAX) return { ok: false, error: `${fromName}'s party is full.` };
    party.members.push(uid);
    this.partyOf.set(uid, party.id);
    // Any other invites to this player lapse.
    for (const other of this.invites.values()) if (other.to === uid) this.invites.delete(other.id);
    this.pushParty(party.id);
    this.partySystem(party, `${this.nameOf(uid)} joined the party.`);
    return { ok: true };
  }

  leave(uid: string): SocialResponse {
    if (!this.partyOf.has(uid)) return { ok: false, error: "You're not in a party." };
    this.removeFromParty(uid, "left");
    return { ok: true };
  }

  kick(uid: string, name: unknown): SocialResponse {
    const party = this.partyFor(uid);
    const other = this.uidOf(name);
    if (!party || party.leader !== uid) return { ok: false, error: "Only the party leader can remove members." };
    if (!other || !party.members.includes(other) || other === uid) return { ok: false, error: "They're not in your party." };
    this.removeFromParty(other, "kicked");
    return { ok: true };
  }

  /**
   * Agree (or stop agreeing) to friendly sparring (decisions.md "Party
   * sparring"): on while every member has agreed. A new member hasn't, so it
   * pauses until they do.
   */
  setSpar(uid: string, on: unknown): SocialResponse {
    const party = this.partyFor(uid);
    if (!party) return { ok: false, error: "You're not in a party." };
    const was = this.sparOn(party);
    if (on === true) party.spar.add(uid);
    else party.spar.delete(uid);
    const now = this.sparOn(party);
    this.pushParty(party.id);
    if (now !== was) this.partySystem(party, now ? "Everyone agreed: friendly sparring is on. Blows between you land, with nothing at stake." : "Friendly sparring is off.");
    else if (on === true) this.partySystem(party, `${this.nameOf(uid)} is ready to spar (${party.spar.size} of ${party.members.length}).`);
    return { ok: true };
  }

  private sparOn(party: Party): boolean {
    return party.members.length >= 2 && party.members.every((m) => party.spar.has(m));
  }

  /** Are these two in the same party, sparring? */
  sparring(a: string, b: string): boolean {
    const party = this.partyFor(a);
    return !!party && a !== b && party.members.includes(b) && this.sparOn(party);
  }

  promote(uid: string, name: unknown): SocialResponse {
    const party = this.partyFor(uid);
    const other = this.uidOf(name);
    if (!party || party.leader !== uid) return { ok: false, error: "Only the party leader can pass leadership." };
    if (!other || !party.members.includes(other) || other === uid) return { ok: false, error: "They're not in your party." };
    party.leader = other;
    this.pushParty(party.id);
    this.partySystem(party, `${this.nameOf(other)} now leads the party.`);
    return { ok: true };
  }

  private removeFromParty(uid: string, why: "left" | "kicked" | "offline") {
    const party = this.partyFor(uid);
    if (!party) return;
    party.members = party.members.filter((m) => m !== uid);
    party.spar.delete(uid);
    this.partyOf.delete(uid);
    this.pushState(uid);
    if (why === "kicked") this.notice(uid, "You were removed from the party.");
    const name = this.nameOf(uid);
    if (party.members.length <= 1) {
      // A party of one is no party.
      for (const m of party.members) {
        this.partyOf.delete(m);
        this.pushState(m);
        this.notice(
          m,
          why === "kicked" ? "Your party has ended." : `${name} ${why === "offline" ? "went offline" : "left"}. Your party has ended.`,
        );
      }
      this.parties.delete(party.id);
      return;
    }
    if (party.leader === uid) {
      party.leader = party.members.find((m) => this.online.has(m)) ?? party.members[0]!;
      this.partySystem(
        party,
        `${name} ${why === "left" ? "left" : why === "kicked" ? "was removed" : "went offline"}. ${this.nameOf(party.leader)} now leads the party.`,
      );
    } else {
      this.partySystem(
        party,
        `${name} ${why === "left" ? "left the party" : why === "kicked" ? "was removed from the party" : "went offline and left the party"}.`,
      );
    }
    this.pushParty(party.id);
  }

  /** A Legend's line in a group channel (guild chat), filtered like all chat, sent to `to` and back to the speaker. */
  channelLine(uid: string, raw: unknown, channel: "guild", to: string[], prefix?: string): SocialResponse {
    const checked = this.check(uid, raw, channel[0]!);
    if (!checked.ok) return checked;
    const name = prefix ? `${prefix} ${this.nameOf(uid)}` : this.nameOf(uid);
    const line = this.record({ kind: "say", channel, name, text: checked.text }, uid, String(raw), to);
    this.send(uid, "chatLine", line);
    for (const m of to) this.send(m, "chatLine", line);
    return { ok: true };
  }

  /** A system line in a group channel, to these Legends. */
  systemTo(uids: string[], channel: "guild", text: string) {
    const line: ChatLine = { id: `p-${Date.now().toString(36)}-${++this.seq}`, kind: "system", channel, text, at: Date.now() };
    for (const m of uids) this.send(m, "chatLine", line);
  }

  /** A system line in the party tab. */
  partySystem(party: Party, text: string) {
    const line: ChatLine = { id: `p-${Date.now().toString(36)}-${++this.seq}`, kind: "system", channel: "party", text, at: Date.now() };
    for (const m of party.members) this.send(m, "chatLine", line);
  }

  /** A one-time ticket for creating a party's dungeon room (only the server makes them). */
  issueRunTicket(t: Omit<RunTicket, "expiresAt">): string {
    const id = `t-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    this.tickets.set(id, { ...t, expiresAt: Date.now() + 30_000 });
    return id;
  }

  /** Redeems a ticket (once); undefined if it was made up, used or stale. */
  takeRunTicket(id: unknown): RunTicket | undefined {
    const t = typeof id === "string" ? this.tickets.get(id) : undefined;
    if (!t) return undefined;
    this.tickets.delete(id as string);
    return t.expiresAt > Date.now() ? t : undefined;
  }

  /** The party's dungeon run started or ended. */
  setRun(partyId: string, run: Party["run"]) {
    const party = this.parties.get(partyId);
    if (!party) return;
    party.run = run;
    this.pushParty(partyId);
  }

  /** Ends the party's run record if it points at this room. */
  endRun(roomId: string) {
    for (const p of this.parties.values()) {
      if (p.run?.roomId === roomId) {
        p.run = null;
        this.pushParty(p.id);
      }
    }
  }

  /* ---------- State pushed to clients ---------- */

  stateFor(uid: string): SocialState {
    const party = this.partyFor(uid);
    const invites: PartyInviteView[] = [...this.invites.values()]
      .filter((i) => i.to === uid && i.expiresAt > Date.now())
      .map((i) => ({ id: i.id, from: this.nameOf(i.from), partySize: this.partyFor(i.from)?.members.length ?? 1, expiresAt: i.expiresAt }));
    const f = this.friendsOf(uid);
    return {
      party: party ? this.view(party) : null,
      invites,
      blocked: [...(this.blocks.get(uid)?.values() ?? [])],
      friends: this.friendViews(uid),
      friendRequests: {
        incoming: f.incoming.map((r) => ({ name: r.name, at: r.at })),
        outgoing: f.outgoing.map((r) => ({ name: r.name, at: r.at })),
      },
      ...(this.admins.has(uid) ? { admin: true as const } : {}),
    };
  }

  private view(party: Party): PartyView {
    return {
      id: party.id,
      leader: this.nameOf(party.leader),
      spar: { agreed: party.members.filter((m) => party.spar.has(m)).map((m) => this.nameOf(m)), on: this.sparOn(party) },
      members: party.members.map((m) => {
        const k = this.known.get(m);
        const a = this.online.get(m);
        const location: MemberLocation = a ? a.room : "offline";
        return {
          name: k?.name ?? "A Legend",
          classId: k?.classId ?? "swordsman",
          level: k?.level ?? 1,
          hp: Math.round(k?.hp ?? 0),
          maxHp: k?.maxHp ?? 0,
          mana: Math.round(k?.mana ?? 0),
          maxMana: k?.maxMana ?? 0,
          alive: k?.alive ?? true,
          location,
          floor: a?.room === "terra" ? (k?.floor ?? 0) : 0,
          checkpoint: k?.checkpoint ?? 0,
          leader: m === party.leader,
        };
      }),
      run: party.run ? { roomId: party.run.roomId, members: party.run.members.map((m) => this.nameOf(m)), start: party.run.start } : null,
    };
  }

  pushState(uid: string) {
    if (this.online.has(uid)) this.send(uid, SOCIAL_MESSAGES.state, this.stateFor(uid));
  }

  private pushParty(partyId: string) {
    const party = this.parties.get(partyId);
    if (!party) return;
    for (const m of party.members) this.pushState(m);
  }

  private pushPartyOf(uid: string) {
    const pid = this.partyOf.get(uid);
    if (pid) this.pushParty(pid);
  }

  /** One player's state, a few times a second at most. */
  private schedulePush(uid: string) {
    const key = `u:${uid}`;
    if (this.pushTimers.has(key)) return;
    this.pushTimers.set(
      key,
      setTimeout(() => {
        this.pushTimers.delete(key);
        this.pushState(uid);
      }, 300),
    );
  }

  private schedulePartyPush(partyId: string) {
    if (this.pushTimers.has(partyId)) return;
    this.pushTimers.set(
      partyId,
      setTimeout(() => {
        this.pushTimers.delete(partyId);
        this.pushParty(partyId);
      }, 300),
    );
  }

  /** Online party members currently in Aetheria (who can travel with the leader). */
  membersIn(party: Party, room: RoomKind): string[] {
    return party.members.filter((m) => this.online.get(m)?.room === room);
  }

  sendTo(uid: string, type: string, payload: unknown) {
    this.send(uid, type, payload);
  }

  displayName(uid: string) {
    return this.nameOf(uid);
  }
}

let hub: SocialHub | null = null;

export function socialHub(): SocialHub {
  return (hub ??= new SocialHub());
}
