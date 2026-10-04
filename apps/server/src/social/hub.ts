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
  INVITE_TTL_MS,
  OFFLINE_GRACE_MS,
  PARTY_MAX,
  SOCIAL_MESSAGES,
  type ChatLine,
  type ClassId,
  type MemberLocation,
  type PartyInviteView,
  type PartyView,
  type SocialNotice,
  type SocialResponse,
  type SocialState,
} from "@eternal-nexus/shared";
import { filterChat } from "../chat/filter";
import { CHAT_LIMITS, RateLimiter } from "../chat/limits";
import { getServices } from "../services";

export type RoomKind = "aetheria" | "terra";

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
}

export interface RunTicket {
  partyId: string;
  members: string[];
  start: number;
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

  /* ---------- Presence ---------- */

  /** Loads the player's block list (before they join a room). */
  async prepare(uid: string): Promise<void> {
    if (this.blocks.has(uid)) return;
    const list = await getServices().store.loadBlocks(uid);
    this.blocks.set(uid, new Map(list.map((b) => [b.uid, b.name])));
  }

  attach(a: Attachment) {
    this.online.set(a.uid, a);
    this.remember(a);
    const t = this.offlineTimers.get(a.uid);
    if (t) clearTimeout(t);
    this.offlineTimers.delete(a.uid);
    this.pushState(a.uid);
    this.pushPartyOf(a.uid);
  }

  /** The player's connection closed. Party members keep their place for a while. */
  detach(uid: string, client: Client) {
    const a = this.online.get(uid);
    if (!a || a.client !== client) return;
    this.online.delete(uid);
    this.pushPartyOf(uid);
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
    Object.assign(a, status);
    this.remember(a);
    const pid = this.partyOf.get(uid);
    if (pid) this.schedulePartyPush(pid);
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
    list.delete(other);
    await this.saveBlocks(uid);
    this.pushState(uid);
    return { ok: true, note: `${this.nameOf(other)} is unblocked.` };
  }

  private async saveBlocks(uid: string) {
    const list = [...(this.blocks.get(uid)?.entries() ?? [])].map(([u, name]) => ({ uid: u, name }));
    await getServices().store.saveBlocks(uid, list);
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
    const to = this.uidOf(toName);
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
    const to = this.uidOf(name);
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
      party = { id: `party-${Date.now().toString(36)}-${++this.seq}`, leader: inv.from, members: [inv.from], run: null };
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
    return { party: party ? this.view(party) : null, invites, blocked: [...(this.blocks.get(uid)?.values() ?? [])] };
  }

  private view(party: Party): PartyView {
    return {
      id: party.id,
      leader: this.nameOf(party.leader),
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
