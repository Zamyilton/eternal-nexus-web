"use client";

// The social side of a game connection (Aetheria or a Terra run): chat lines
// of every channel, whispers, party state and invites, blocks. Both
// HubConnection and TerraConnection own one and attach it to their room, so
// the chat panel, party panel and player cards work the same everywhere.
// The server decides everything; this only sends requests and keeps what the
// server sent back.

import type { Room } from "@colyseus/sdk";
import {
  GUILD_MESSAGES,
  type GuildResponse,
  type GuildState,
  LOGIN_MESSAGES,
  type LoginClaimRequest,
  type LoginClaimResponse,
  type LoginStatus,
  type LoginStatusResponse,
  MISSION_MESSAGES,
  type RerollRequest,
  type RerollResponse,
  NEXIUM_MESSAGES,
  SOCIAL_MESSAGES,
  type ChatLine,
  type ChatResponse,
  type MissionsState,
  type NexiumHistory,
  type NexiumStatus,
  type SendNexiumResponse,
  type MissionView,
  type PartyTravelMessage,
  type ProgressDoc,
  type ReportResponse,
  type SocialNotice,
  type SocialResponse,
  type SocialState,
  type NamePurpose,
  type NameSearchResponse,
} from "@eternal-nexus/shared";

/** A one-off id for a request the server must only act on once (hub.ts has the same; imported from here would be circular). */
function requestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

/** Most chat lines kept on screen. */
const CHAT_KEEP = 120;

export type ChatTab = "all" | "party" | "guild" | "whispers";

type Listener = () => void;

export interface SocialHooks {
  /** Say something aloud in the current room. */
  sayRoom: (text: string) => Promise<ChatResponse>;
  /** Report a line (room, whisper or party). */
  report: (messageId: string, reason?: string) => Promise<ReportResponse>;
  /** Fresh progress from a server answer (owner grants in Aetheria). */
  onProgress?: (progress: ProgressDoc) => void;
}

export class SocialClient {
  lines: ChatLine[] = [];
  /** Bumped on every change, for React. */
  version = 0;
  state: SocialState = { party: null, invites: [], blocked: [], friends: [], friendRequests: { incoming: [], outgoing: [] } };
  /** The latest notice from the server ("X declined your invite"). */
  notice: { text: string; at: number } | null = null;
  /** Who last whispered (for /r). */
  replyTo: string | null = null;
  /** The party's run is starting: go there. */
  onTravel: ((t: PartyTravelMessage) => void) | null = null;
  /** Each new line as it arrives (speech bubbles). */
  onLine: ((line: ChatLine) => void) | null = null;
  /** Today's daily missions, as the server last sent them. */
  missions: MissionsState | null = null;
  /** Missions just finished, for the "mission complete" note (newest last). */
  missionsDone: Array<MissionView & { at: number }> = [];
  /** Challenges a Legend to a duel (set by each place's connection: duels happen anywhere, the capital included). */
  duel: ((name: string) => Promise<SocialResponse>) | null = null;

  private room: Room | null = null;
  private listeners = new Set<Listener>();

  constructor(
    private ownName: () => string,
    private hooks: SocialHooks,
  ) {}

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.version++;
    this.listeners.forEach((fn) => fn());
  }

  /** Starts listening on a newly joined room (chat lines arrive as "chatLine" in both rooms). */
  attach(room: Room, recent: ChatLine[] = []) {
    this.room = room;
    // Keep whispers and party lines across rooms; the room's own history comes from the welcome.
    this.lines = this.lines.filter((l) => l.channel === "whisper" || l.channel === "party" || l.channel === "guild");
    for (const l of recent) this.addLine(l, false);
    room.onMessage("chatLine", (line: ChatLine) => this.addLine(line));
    room.onMessage(GUILD_MESSAGES.state, (g: GuildState) => {
      this.guild = g;
      this.emit();
    });
    // Coming online also counts as being seen by the guild (canon: inactive Recruits are removed).
    void this.refreshGuild();
    room.onMessage(SOCIAL_MESSAGES.state, (s: SocialState) => {
      this.state = s;
      this.emit();
    });
    room.onMessage(SOCIAL_MESSAGES.notice, (n: SocialNotice) => {
      this.notice = { text: n.text, at: Date.now() };
      this.emit();
    });
    room.onMessage(SOCIAL_MESSAGES.travel, (t: PartyTravelMessage) => this.onTravel?.(t));
    room.onMessage(MISSION_MESSAGES.state, (m: MissionsState) => this.setMissions(m));
    // A transfer arrived, a purchase was credited, or the owner reversed a transfer.
    room.onMessage(NEXIUM_MESSAGES.progress, (m: { progress: ProgressDoc }) => this.hooks.onProgress?.(m.progress));
    this.emit();
  }

  private setMissions(m: MissionsState) {
    this.missions = m;
    const now = Date.now();
    for (const c of m.completed ?? []) this.missionsDone.push({ ...c, at: now });
    this.missionsDone = this.missionsDone.filter((c) => now - c.at < 8000);
    this.emit();
  }

  /** Asks the server for today's missions (the panel opening, or after midnight WAT). */
  async refreshMissions() {
    const res = await this.request<MissionsState>(MISSION_MESSAGES.get);
    if ("missions" in res) this.setMissions({ ...res, completed: [] });
  }

  /** Swaps one of today's missions for another, for Nexium (once per mission per day). */
  async rerollMission(missionId: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const res = await this.request<RerollResponse>(MISSION_MESSAGES.reroll, { missionId, requestId: requestId() } satisfies RerollRequest);
    if (!res.ok) return res;
    this.setMissions({ ...res.state, completed: [] });
    return { ok: true };
  }

  /** The Legend's guild, charter and guild invitations (guilds.ts). */
  guild: GuildState | null = null;

  async refreshGuild() {
    const res = await this.request<GuildResponse>(GUILD_MESSAGES.get);
    if (res.ok) {
      this.guild = res.state;
      this.emit();
    }
  }

  /** Any guild request; keeps the state it answers with. */
  async guildAct(type: string, body: Record<string, unknown> = {}): Promise<GuildResponse> {
    const res = await this.request<GuildResponse>(type, body);
    if (res.ok) {
      this.guild = res.state;
      this.emit();
    }
    return res;
  }

  guildChat(text: string): Promise<ChatResponse> {
    return this.request<ChatResponse>(GUILD_MESSAGES.chat, { text });
  }

  /** Today's sign-in reward (dailyLogin.ts), once asked for. */
  login: LoginStatus | null = null;

  /** Asks the server where today's sign-in reward stands. */
  async refreshLogin(): Promise<LoginStatus | null> {
    const res = await this.request<LoginStatusResponse>(LOGIN_MESSAGES.get);
    if (!res.ok) return null;
    this.login = res.status;
    this.emit();
    return res.status;
  }

  /** Claims today's sign-in reward. */
  async claimLogin(): Promise<LoginClaimResponse> {
    const res = await this.request<LoginClaimResponse>(LOGIN_MESSAGES.claim, { requestId: requestId() } satisfies LoginClaimRequest);
    if (res.ok) {
      this.login = res.status;
      this.emit();
    }
    return res;
  }

  /** Adds this room's recent lines (from the welcome message) in order. */
  seed(recent: ChatLine[]) {
    const seen = new Set(this.lines.map((l) => l.id));
    for (const l of recent) if (!seen.has(l.id)) this.addLine(l, false);
    this.lines.sort((a, b) => a.at - b.at);
    this.emit();
  }

  detach() {
    this.room = null;
  }

  get online() {
    return this.room !== null;
  }

  private addLine(line: ChatLine, notify = true) {
    if (this.lines.some((l) => l.id === line.id)) return;
    this.lines.push(line);
    if (this.lines.length > CHAT_KEEP) this.lines.splice(0, this.lines.length - CHAT_KEEP);
    if (line.channel === "whisper" && line.name && line.name !== this.ownName()) this.replyTo = line.name;
    if (notify) this.onLine?.(line);
    this.emit();
  }

  /** A system line that only this player sees (command help, errors). */
  local(text: string) {
    this.addLine(
      { id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, kind: "system", channel: "room", text, at: Date.now() },
      false,
    );
  }

  private async ask(type: string, body: unknown = {}): Promise<SocialResponse> {
    if (!this.room) return { ok: false, error: "Not connected to the game server." };
    try {
      const res = (await this.room.request(type, body)) as SocialResponse;
      if (res.ok && res.note) this.local(res.note);
      return res;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "The server didn't answer." };
    }
  }

  /** Any request to the current room, answered as-is (owner tools, missions). */
  async request<T>(type: string, body: unknown = {}): Promise<T | { ok: false; error: string }> {
    if (!this.room) return { ok: false, error: "Not connected to the game server." };
    try {
      const res = (await this.room.request(type, body)) as T & { progress?: ProgressDoc };
      if (res && typeof res === "object" && res.progress) this.hooks.onProgress?.(res.progress);
      return res;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "The server didn't answer." };
    }
  }

  /* ---------- Nexium transfers ---------- */

  async nexiumStatus(): Promise<NexiumStatus | null> {
    const res = await this.request<{ ok: true; status: NexiumStatus }>(NEXIUM_MESSAGES.status);
    return res.ok ? res.status : null;
  }
  sendNexium(to: string, amount: number, requestId: string) {
    return this.request<SendNexiumResponse>(NEXIUM_MESSAGES.send, { to, amount, requestId });
  }
  /** Gives a tradable material (the Eternium Ingot) to a friend or party member; the fee is burned. */
  giftItem(to: string, item: string, count: number, requestId: string) {
    return this.request<SendNexiumResponse>(NEXIUM_MESSAGES.gift, { to, item, count, requestId });
  }
  async nexiumHistory(): Promise<NexiumHistory | null> {
    const res = await this.request<{ ok: true } & NexiumHistory>(NEXIUM_MESSAGES.history);
    return res.ok ? { transfers: res.transfers, purchases: res.purchases } : null;
  }

  get isAdmin() {
    return this.state.admin === true;
  }

  whisper(to: string, text: string) {
    return this.ask(SOCIAL_MESSAGES.whisper, { to, text });
  }
  partyChat(text: string) {
    return this.ask(SOCIAL_MESSAGES.partyChat, { text });
  }
  invite(name: string) {
    return this.ask(SOCIAL_MESSAGES.invite, { name });
  }
  reply(id: string, accept: boolean) {
    return this.ask(SOCIAL_MESSAGES.inviteReply, { id, accept });
  }
  /** Agree (or stop agreeing) to friendly sparring: on once every member has agreed. */
  setSpar(on: boolean) {
    return this.ask(SOCIAL_MESSAGES.spar, { on });
  }
  leaveParty() {
    return this.ask(SOCIAL_MESSAGES.leave);
  }
  kick(name: string) {
    return this.ask(SOCIAL_MESSAGES.kick, { name });
  }
  promote(name: string) {
    return this.ask(SOCIAL_MESSAGES.promote, { name });
  }
  block(name: string) {
    return this.ask(SOCIAL_MESSAGES.block, { name });
  }
  unblock(name: string) {
    return this.ask(SOCIAL_MESSAGES.unblock, { name });
  }
  friendRequest(name: string) {
    return this.ask(SOCIAL_MESSAGES.friendRequest, { name });
  }
  friendReply(name: string, accept: boolean) {
    return this.ask(SOCIAL_MESSAGES.friendReply, { name, accept });
  }
  /** Removes a friend, or withdraws / turns down a request. */
  friendRemove(name: string) {
    return this.ask(SOCIAL_MESSAGES.friendRemove, { name });
  }
  isFriend(name: string) {
    return this.state.friends.some((f) => f.name.toLowerCase() === name.toLowerCase());
  }
  /** "incoming": they asked you; "outgoing": you asked them. */
  friendRequestWith(name: string): "incoming" | "outgoing" | null {
    const n = name.toLowerCase();
    if (this.state.friendRequests.incoming.some((r) => r.name.toLowerCase() === n)) return "incoming";
    if (this.state.friendRequests.outgoing.some((r) => r.name.toLowerCase() === n)) return "outgoing";
    return null;
  }
  /** Aetheria only: the leader takes the party through the Portal Gate. */
  partyRun(start: number, shared = false) {
    return this.ask(SOCIAL_MESSAGES.partyRun, { start, shared });
  }
  report(messageId: string, reason?: string) {
    return this.hooks.report(messageId, reason);
  }

  /** Legends whose name starts with what's typed, for a picker (names.ts). */
  search(query: string, purpose: NamePurpose) {
    return this.request<NameSearchResponse>(SOCIAL_MESSAGES.search, { query, purpose });
  }

  isBlocked(name: string) {
    return this.state.blocked.some((n) => n.toLowerCase() === name.toLowerCase());
  }

  /**
   * Sends what was typed in the chat box. Commands work in any tab:
   *  /w Name message (or /whisper, /tell)   whisper
   *  /r message                             reply to the last whisper
   *  /p message (or /party)                 party chat
   *  /g message (or /guild)                 guild chat
   *  /invite Name, /duel Name, /leave, /block Name, /unblock Name, /friend Name, /unfriend Name, /help
   * A name can be just its start ("/w deb hi"): the server finds who it means,
   * or answers with `choices` to pick from (the chat box shows them).
   * Without a command: the Party tab talks to the party, the Whispers tab
   * replies to the last whisper, the All tab speaks aloud in the room.
   */
  async send(raw: string, tab: ChatTab): Promise<ChatResponse> {
    const text = raw.trim();
    const cmd = /^\/(\w+)\s*(.*)$/s.exec(text);
    if (cmd) {
      const word = cmd[1]!.toLowerCase();
      const rest = cmd[2]!.trim();
      const [first = "", ...more] = rest.split(/\s+/);
      switch (word) {
        case "w":
        case "whisper":
        case "tell":
        case "msg":
          if (!first || !more.length) return { ok: false, error: "Whisper with /w Name message." };
          return this.whisper(first, more.join(" "));
        case "r":
        case "reply":
          if (!this.replyTo) return { ok: false, error: "Nobody has whispered to you yet." };
          if (!rest) return { ok: false, error: "Reply with /r message." };
          return this.whisper(this.replyTo, rest);
        case "p":
        case "party":
          if (!rest) return { ok: false, error: "Talk to your party with /p message." };
          return this.partyChat(rest);
        case "g":
        case "guild":
          if (!rest) return { ok: false, error: "Talk to your guild with /g message." };
          return this.guildChat(rest);
        case "invite":
          if (!first) return { ok: false, error: "Invite with /invite Name." };
          return this.invite(first);
        case "duel":
        case "challenge":
          if (!first) return { ok: false, error: "Challenge someone to a duel with /duel Name." };
          if (!this.duel) return { ok: false, error: "No new duels here (you're already in a ring). Challenge from the capital, Terra or the wilds." };
          return this.duel(first);
        case "leave":
          return this.leaveParty();
        case "block":
          if (!first) return { ok: false, error: "Block with /block Name." };
          return this.block(first);
        case "unblock":
          if (!first) return { ok: false, error: "Unblock with /unblock Name." };
          return this.unblock(first);
        case "friend":
          if (!first) return { ok: false, error: "Send a friend request with /friend Name." };
          return this.friendRequest(first);
        case "unfriend":
          if (!first) return { ok: false, error: "Remove a friend with /unfriend Name." };
          return this.friendRemove(first);
        case "help":
          this.local(
            "Chat commands: /w Name message · /r message · /p message · /g message · /invite Name · /duel Name · /leave · /friend Name · /unfriend Name · /block Name · /unblock Name. The start of a name is enough: /w deb hi",
          );
          return { ok: true };
        default:
          return { ok: false, error: `Unknown command /${word}. Type /help for the list.` };
      }
    }
    if (tab === "party") return this.partyChat(text);
    if (tab === "guild") return this.guildChat(text);
    if (tab === "whispers") {
      if (!this.replyTo) return { ok: false, error: "Start a whisper with /w Name message." };
      return this.whisper(this.replyTo, text);
    }
    return this.hooks.sayRoom(text);
  }
}
