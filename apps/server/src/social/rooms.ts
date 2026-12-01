// Chat and social plumbing shared by the game rooms (Aetheria and Terra runs):
//  - RoomChat: lines said aloud in one room, filtered and rate-limited, never
//    shown between Legends who blocked each other, and reportable;
//  - registerSocialHandlers: whispers, party chat, invites, party changes and
//    blocks, forwarded to the social hub whichever room the player is in.

import { claimDailyLogin, dailyLoginStatus } from "../dailyLogin";
import { guilds } from "./guilds";
import type { Client, Room } from "@colyseus/core";
import {
  MISSION_MESSAGES,
  LOGIN_MESSAGES,
  GUILD_MESSAGES,
  REQUEST_ID_PATTERN,
  type GuildResponse,
  type LoginClaimRequest,
  type LoginClaimResponse,
  type LoginStatusResponse,
  type RerollRequest,
  type RerollResponse,
  NEXIUM_MESSAGES,
  SOCIAL_MESSAGES,
  type ChatLine,
  type ChatResponse,
  type FriendReplyRequest,
  type InviteReplyRequest,
  type NameRequest,
  type PartyChatRequest,
  type ReportResponse,
  type SendNexiumRequest,
  type GiftItemRequest,
  type SparRequest,
  type SocialResponse,
  type WhisperRequest,
  type NameSearchRequest,
  type NameSearchResponse,
} from "@eternal-nexus/shared";
import { filterChat } from "../chat/filter";
import { CHAT_LIMITS, RateLimiter } from "../chat/limits";
import { giftItem, nexiumHistory, nexiumStatus, sendNexium } from "../economy/transfers";
import { rerollDailyMission, trackMissions } from "../missions";
import { getServices } from "../services";
import { socialHub } from "./hub";
import { registerLeaderboardHandlers } from "../leaderboards";
import { ABUSE_ERROR, allowEconomy, allowRead, allowSocial, publicChat } from "../security/limits";

/** A chat line plus what only the server knows about it (for reports). */
interface LoggedLine extends ChatLine {
  senderUid?: string;
  original?: string;
}

interface Speaker {
  uid: string;
  name: string;
  chat: RateLimiter;
  reports: RateLimiter;
  lastText: string;
  lastAt: number;
  reported: Set<string>;
}

const KEEP = 200;

export class RoomChat {
  private log: LoggedLine[] = [];
  private seq = 0;
  private speakers = new Map<string, Speaker>();

  constructor(
    private room: Room,
    /** The chat line type clients listen for. */
    private lineType = "chatLine",
  ) {}

  join(sessionId: string, uid: string, name: string) {
    this.speakers.set(sessionId, {
      uid,
      name,
      chat: new RateLimiter(CHAT_LIMITS.burst, CHAT_LIMITS.windowMs),
      reports: new RateLimiter(CHAT_LIMITS.reportsPerWindow, CHAT_LIMITS.reportWindowMs),
      lastText: "",
      lastAt: 0,
      reported: new Set(),
    });
  }

  leave(sessionId: string) {
    this.speakers.delete(sessionId);
  }

  say(client: Client, raw: unknown): ChatResponse {
    const s = this.speakers.get(client.sessionId);
    if (!s) return { ok: false, error: "Not connected." };
    const now = Date.now();
    if (now - s.lastAt < CHAT_LIMITS.minGapMs || !s.chat.allow(now) || !publicChat.allow(s.uid, now))
      return { ok: false, error: "You're sending messages too fast. Wait a moment." };
    const result = filterChat(raw);
    if (!result.ok) return result;
    if (result.text === s.lastText && now - s.lastAt < CHAT_LIMITS.repeatWindowMs) return { ok: false, error: "You just said that." };
    s.lastText = result.text;
    s.lastAt = now;
    this.post({
      kind: "say",
      channel: "room",
      sessionId: client.sessionId,
      name: s.name,
      text: result.text,
      senderUid: s.uid,
      original: String(raw),
    });
    return { ok: true };
  }

  system(text: string) {
    this.post({ kind: "system", channel: "room", text });
  }

  /** The last few lines, as this player may see them (for the welcome message). */
  recent(uid: string, count: number): ChatLine[] {
    const hub = socialHub();
    return this.log
      .filter((l) => !l.senderUid || !hub.blockedEither(l.senderUid, uid))
      .slice(-count)
      .map(toPublic);
  }

  private post(line: Omit<LoggedLine, "id" | "at">) {
    const full: LoggedLine = { ...line, id: `${this.room.roomId}-${++this.seq}`, at: Date.now() };
    this.log.push(full);
    if (this.log.length > KEEP) this.log.splice(0, this.log.length - KEEP);
    const pub = toPublic(full);
    const hub = socialHub();
    // Never between Legends who blocked each other (either way).
    for (const c of this.room.clients) {
      const viewer = this.speakers.get(c.sessionId);
      if (full.senderUid && viewer && viewer.uid !== full.senderUid && hub.blockedEither(full.senderUid, viewer.uid)) continue;
      c.send(this.lineType, pub);
    }
  }

  /** Reports a line said in this room, or a whisper/party line this player received. */
  async report(client: Client, messageId: unknown, reason: unknown): Promise<ReportResponse> {
    const s = this.speakers.get(client.sessionId);
    if (!s) return { ok: false, error: "Not connected." };
    const roomLine = typeof messageId === "string" ? this.log.find((l) => l.id === messageId) : undefined;
    const privateLine = roomLine ? undefined : socialHub().privateLineFor(s.uid, messageId);
    const line = roomLine ?? privateLine;
    if (!line || line.kind !== "say" || !line.senderUid) return { ok: false, error: "That message can't be reported any more." };
    if (line.senderUid === s.uid) return { ok: false, error: "You can't report your own message." };
    if (s.reported.has(line.id)) return { ok: true };
    if (!s.reports.allow(Date.now())) return { ok: false, error: "You've sent a lot of reports. Try again in a few minutes." };
    s.reported.add(line.id);
    try {
      await getServices().store.saveReport({
        messageId: line.id,
        text: line.text,
        original: line.original ?? line.text,
        senderUid: line.senderUid,
        senderName: line.name ?? "",
        reporterUid: s.uid,
        reporterName: s.name,
        reason: typeof reason === "string" ? reason.slice(0, 200) : "",
        sentAt: line.at,
        roomId: privateLine ? `private:${privateLine.channel}` : this.room.roomId,
        channel: line.channel ?? "room",
      });
    } catch (e) {
      s.reported.delete(line.id);
      console.error("report failed", e);
      return { ok: false, error: "The report couldn't be saved. Try again." };
    }
    return { ok: true };
  }
}

/** What players see of a chat line: never the sender's account id or unfiltered text. */
export function toPublic({ id, kind, channel, sessionId, name, to, text, at }: LoggedLine): ChatLine {
  return {
    id,
    kind,
    ...(channel ? { channel } : {}),
    ...(sessionId ? { sessionId } : {}),
    ...(name ? { name } : {}),
    ...(to ? { to } : {}),
    text,
    at,
  };
}

/** Whispers, party chat, invites, party changes and blocks, for any game room. */
export function registerSocialHandlers(
  room: Room,
  uidOf: (client: Client) => string | undefined,
  /** Standing at the capital's Guild Hall (Aetheria only): charters are opened and registered there. */
  atGuildHall: (client: Client) => boolean = () => false,
) {
  const hub = socialHub();
  const guard =
    <T>(run: (uid: string, m: T) => SocialResponse | Promise<SocialResponse>) =>
    async (client: Client, m: T): Promise<SocialResponse> => {
      const uid = uidOf(client);
      if (!uid) return { ok: false, error: "Not connected." };
      if (!allowSocial(uid)) return { ok: false, error: ABUSE_ERROR };
      try {
        return await run(uid, (m ?? {}) as T);
      } catch (e) {
        console.error("social request failed", e);
        return { ok: false, error: "The server couldn't do that. Try again." };
      }
    };
  room.onMessage(
    SOCIAL_MESSAGES.whisper,
    guard<WhisperRequest>((uid, m) => hub.whisper(uid, m.to, m.text)),
  );
  room.onMessage(
    SOCIAL_MESSAGES.partyChat,
    guard<PartyChatRequest>((uid, m) => hub.partyChat(uid, m.text)),
  );
  room.onMessage(
    SOCIAL_MESSAGES.invite,
    guard<NameRequest>((uid, m) => hub.invite(uid, m.name)),
  );
  room.onMessage(
    SOCIAL_MESSAGES.inviteReply,
    guard<InviteReplyRequest>((uid, m) => hub.reply(uid, m.id, m.accept === true)),
  );
  room.onMessage(
    SOCIAL_MESSAGES.leave,
    guard<object>((uid) => hub.leave(uid)),
  );
  room.onMessage(
    SOCIAL_MESSAGES.kick,
    guard<NameRequest>((uid, m) => hub.kick(uid, m.name)),
  );
  room.onMessage(
    SOCIAL_MESSAGES.promote,
    guard<NameRequest>((uid, m) => hub.promote(uid, m.name)),
  );
  room.onMessage(
    SOCIAL_MESSAGES.spar,
    guard<SparRequest>((uid, m) => hub.setSpar(uid, m.on === true)),
  );
  room.onMessage(
    SOCIAL_MESSAGES.block,
    guard<NameRequest>((uid, m) => hub.block(uid, m.name)),
  );
  room.onMessage(
    SOCIAL_MESSAGES.unblock,
    guard<NameRequest>((uid, m) => hub.unblock(uid, m.name)),
  );
  room.onMessage(
    SOCIAL_MESSAGES.friendRequest,
    guard<NameRequest>((uid, m) => hub.friendRequest(uid, m.name)),
  );
  room.onMessage(
    SOCIAL_MESSAGES.friendReply,
    guard<FriendReplyRequest>((uid, m) => hub.friendReply(uid, m.name, m.accept === true)),
  );
  room.onMessage(
    SOCIAL_MESSAGES.friendRemove,
    guard<NameRequest>((uid, m) => hub.friendRemove(uid, m.name)),
  );
  // The leaderboards (any room: the boards in the world, the Main Menu's dashboard).
  registerLeaderboardHandlers(room, uidOf);
  // Names starting with what's typed, for the pickers (rate-limited in the hub).
  room.onMessage(SOCIAL_MESSAGES.search, async (client, m: NameSearchRequest): Promise<NameSearchResponse> => {
    const uid = uidOf(client);
    if (!uid) return { ok: false, error: "Not connected." };
    const purpose = m?.purpose === "friend" || m?.purpose === "whisper" || m?.purpose === "duel" ? m.purpose : "invite";
    try {
      return await hub.searchNames(uid, m?.query, purpose);
    } catch (e) {
      console.error("name search failed", e);
      return { ok: false, error: "Couldn't search right now. Try again." };
    }
  });
  // Nexium transfers to friends and party members, and the Bag's history.
  const sending = new Set<string>();
  room.onMessage(NEXIUM_MESSAGES.status, async (client) => {
    const uid = uidOf(client);
    if (!uid) return { ok: false, error: "Not connected." };
    if (!allowRead(uid)) return { ok: false, error: ABUSE_ERROR };
    return { ok: true, status: await nexiumStatus(uid) };
  });
  room.onMessage(NEXIUM_MESSAGES.send, async (client, m: SendNexiumRequest) => {
    const uid = uidOf(client);
    if (!uid) return { ok: false, error: "Not connected." };
    // One transfer at a time per Legend.
    if (sending.has(uid)) return { ok: false, error: "Still sending your last transfer." };
    if (!allowEconomy(uid)) return { ok: false, error: ABUSE_ERROR };
    sending.add(uid);
    try {
      return await sendNexium(uid, m);
    } catch (e) {
      console.error("transfer failed", e);
      return { ok: false, error: "The server couldn't send that. Try again." };
    } finally {
      sending.delete(uid);
    }
  });
  // Giving a tradable material (the Eternium Ingot) to a friend or party member.
  room.onMessage(NEXIUM_MESSAGES.gift, async (client, m: GiftItemRequest) => {
    const uid = uidOf(client);
    if (!uid) return { ok: false, error: "Not connected." };
    if (sending.has(uid)) return { ok: false, error: "Still sending your last transfer." };
    if (!allowEconomy(uid)) return { ok: false, error: ABUSE_ERROR };
    sending.add(uid);
    try {
      return await giftItem(uid, m);
    } catch (e) {
      console.error("gift failed", e);
      return { ok: false, error: "The server couldn't give that. Try again." };
    } finally {
      sending.delete(uid);
    }
  });
  room.onMessage(NEXIUM_MESSAGES.history, async (client) => {
    const uid = uidOf(client);
    if (!uid) return { ok: false, error: "Not connected." };
    if (!allowRead(uid)) return { ok: false, error: ABUSE_ERROR };
    try {
      return { ok: true, ...(await nexiumHistory(uid)) };
    } catch (e) {
      console.error("history failed", e);
      return { ok: false, error: "Couldn't load your history. Try again." };
    }
  });
  // Guilds (guilds.ts): every request answers with the Legend's guild state.
  const guild = (type: string, budget: "read" | "economy", run: (uid: string, m: Record<string, unknown>, client: Client) => Promise<GuildResponse>) =>
    room.onMessage(type, async (client, m: Record<string, unknown> | undefined): Promise<GuildResponse> => {
      const uid = uidOf(client);
      if (!uid) return { ok: false, error: "Not connected." };
      if (!(budget === "read" ? allowRead(uid) : allowEconomy(uid))) return { ok: false, error: ABUSE_ERROR };
      try {
        return await run(uid, m ?? {}, client);
      } catch (e) {
        console.error(`${type} failed`, e);
        return { ok: false, error: "The guild hall didn't answer. Try again." };
      }
    });
  guild(GUILD_MESSAGES.get, "read", async (uid) => ({ ok: true, state: await guilds().seen(uid) }));
  guild(GUILD_MESSAGES.charter, "economy", (uid, m, c) => guilds().startCharter(uid, m.name, m.tag, atGuildHall(c)));
  guild(GUILD_MESSAGES.cancelCharter, "economy", (uid) => guilds().cancelCharter(uid));
  guild(GUILD_MESSAGES.invite, "economy", (uid, m) => guilds().invite(uid, m.name));
  guild(GUILD_MESSAGES.reply, "economy", (uid, m) => guilds().reply(uid, m.id, m.accept));
  guild(GUILD_MESSAGES.found, "economy", (uid, m, c) =>
    typeof m.requestId === "string" && REQUEST_ID_PATTERN.test(m.requestId)
      ? guilds().found(uid, m.requestId, atGuildHall(c))
      : Promise.resolve({ ok: false as const, error: "Bad request." }),
  );
  guild(GUILD_MESSAGES.promote, "economy", (uid, m) => guilds().promote(uid, m.name, m.officer));
  guild(GUILD_MESSAGES.demote, "economy", (uid, m) => guilds().demote(uid, m.name));
  guild(GUILD_MESSAGES.kick, "economy", (uid, m) => guilds().kick(uid, m.name));
  guild(GUILD_MESSAGES.transfer, "economy", (uid, m) => guilds().transfer(uid, m.name));
  guild(GUILD_MESSAGES.leave, "economy", (uid) => guilds().leave(uid));
  room.onMessage(GUILD_MESSAGES.chat, async (client, m: { text?: unknown } | undefined) => {
    const uid = uidOf(client);
    if (!uid) return { ok: false, error: "Not connected." };
    if (!allowSocial(uid)) return { ok: false, error: ABUSE_ERROR };
    return guilds().chat(uid, m?.text);
  });

  // Daily sign-in rewards (dailyLogin.ts).
  room.onMessage(LOGIN_MESSAGES.get, async (client): Promise<LoginStatusResponse> => {
    const uid = uidOf(client);
    if (!uid) return { ok: false, error: "Not connected." };
    if (!allowRead(uid)) return { ok: false, error: ABUSE_ERROR };
    try {
      return await dailyLoginStatus(uid);
    } catch (e) {
      console.error("login status failed", e);
      return { ok: false, error: "Couldn't load today's reward. Try again." };
    }
  });
  room.onMessage(LOGIN_MESSAGES.claim, async (client, m: LoginClaimRequest): Promise<LoginClaimResponse> => {
    const uid = uidOf(client);
    if (!uid) return { ok: false, error: "Not connected." };
    if (!allowEconomy(uid)) return { ok: false, error: ABUSE_ERROR };
    try {
      return await claimDailyLogin(uid, m);
    } catch (e) {
      console.error("login claim failed", e);
      return { ok: false, error: "Couldn't claim today's reward. Try again." };
    }
  });
  // Today's missions (drawn after midnight WAT on first ask).
  room.onMessage(MISSION_MESSAGES.get, async (client) => {
    const uid = uidOf(client);
    if (!uid) return { ok: false, error: "Not connected." };
    if (!allowRead(uid)) return { ok: false, error: ABUSE_ERROR };
    return (await trackMissions(uid, [])) ?? { ok: false, error: "Couldn't load your missions. Try again." };
  });
  // Swap one of today's missions for Nexium.
  room.onMessage(MISSION_MESSAGES.reroll, async (client, m: RerollRequest): Promise<RerollResponse> => {
    const uid = uidOf(client);
    if (!uid) return { ok: false, error: "Not connected." };
    if (!allowEconomy(uid)) return { ok: false, error: ABUSE_ERROR };
    try {
      return await rerollDailyMission(uid, m);
    } catch (e) {
      console.error("mission reroll failed", e);
      return { ok: false, error: "The server couldn't swap that mission. Try again." };
    }
  });
}
