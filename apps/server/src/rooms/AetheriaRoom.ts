// Aetheria hub room: the capital, shared by up to MAX_LEGENDS Legends.
//
// - Players join with their Firebase ID token; the server verifies it and loads
//   their Legend (name, class, look) from Firestore.
// - On first join the server pays the one-time starting Nexium (canon "Initial
//   Spawn"); existing Legends get it the same way, once.
// - Positions are shared through the room state. The server checks every move:
//   no faster than sprinting, no higher than a jump, no longer in the air than
//   a jump lasts (no flying), and never through the town's walls.
// - Chat goes through the server only: length and rate limits, links refused,
//   emails and phone numbers masked, word list filtered (chat/). Players can
//   report a line; reports are saved for moderators.
// - Learning skills, buying items and equipping gear are requests the server
//   checks (class lock, standing next to the right NPC, enough Nexium) and
//   saves in a Firestore transaction. The client never writes any of it.

import { CloseCode, Room, type AuthContext, type Client } from "@colyseus/core";
import { schema, t, type SchemaType } from "@colyseus/schema";
import {
  HUB_MESSAGES,
  INTERACT_RADIUS,
  ITEMS,
  JUMP_AIR_TIME,
  JUMP_HEIGHT,
  NPCS,
  REQUEST_ID_PATTERN,
  SKILLS,
  SPRINT_SPEED,
  aetheriaTown,
  isWalkable,
  visitSpot,
  type BuyItemRequest,
  type ChatLine,
  type ChatResponse,
  type ChatSendRequest,
  type ClassId,
  type EquipRequest,
  type HubResponse,
  type LearnSkillRequest,
  type MoveMessage,
  type NpcId,
  type ProgressDoc,
  type ReportRequest,
  type ReportResponse,
  type SnapMessage,
  type TravelRequest,
  type WelcomeMessage,
} from "@eternal-nexus/shared";
import { filterChat } from "../chat/filter";
import { CHAT_LIMITS, RateLimiter } from "../chat/limits";
import { buyItem, equip, grantStartingNexium, learnSkill } from "../economy/rules";
import { getServices, type LegendIdentity, type MutationResult } from "../services";

export const LegendPresence = schema(
  {
    name: t.string(),
    classId: t.string(),
    /** Compact appearance recipe, JSON-encoded. */
    appearance: t.string(),
    x: t.float32(),
    z: t.float32(),
    /** Height above the ground (jumps). */
    y: t.float32(),
    rotY: t.float32(),
    /** 0 standing, 1 walking, 2 sprinting. */
    gait: t.uint8(),
    /** In the air (jumping). */
    air: t.boolean(),
  },
  "LegendPresence",
);
export type LegendPresence = SchemaType<typeof LegendPresence>;

export const AetheriaState = schema(
  {
    legends: t.map(LegendPresence),
  },
  "AetheriaState",
);
export type AetheriaState = SchemaType<typeof AetheriaState>;

interface AuthData {
  uid: string;
  legend: LegendIdentity;
  progress: ProgressDoc;
}

/** Per-connection bookkeeping that other players never see. */
interface Session {
  uid: string;
  name: string;
  classId: ClassId;
  /** Metres this Legend may still move right now (refills at walking speed). */
  moveBudget: number;
  lastMoveAt: number;
  lastSnapAt: number;
  lastTravelAt: number;
  /** When the Legend left the ground (null on the ground). */
  airSince: number | null;
  chat: RateLimiter;
  reports: RateLimiter;
  lastChatText: string;
  lastChatAt: number;
  reported: Set<string>;
  /** One economy request at a time per Legend. */
  busy: boolean;
  /** Where they arrived and their progress at join, for the "hello" reply. */
  welcome: WelcomeMessage;
}

export const MAX_LEGENDS = 60;
/** Fastest allowed speed (sprinting), with headroom for timing jitter. */
const MAX_SPEED = SPRINT_SPEED * 1.25;
/** Highest a Legend can be off the ground: one jump, plus a little slack. */
const MAX_HEIGHT = JUMP_HEIGHT + 0.25;
/** Longest a Legend can stay off the ground: one jump, plus network slack. Longer is flying. */
const MAX_AIR_MS = JUMP_AIR_TIME * 1000 + 450;
/** Chat lines kept for reports, and how many a newcomer sees. */
const CHAT_KEEP = 200;
const CHAT_ON_ARRIVAL = 20;
/** Most distance that can be "saved up", so bunched-up packets still pass. */
const MOVE_BUDGET_CAP = 2.5;
/** The server's collision radius is a little smaller than the client's, so honest moves never fail. */
const SERVER_WALK_RADIUS = 0.25;
const TRAVEL_COOLDOWN_MS = 2000;

const town = aetheriaTown();
const npcStand = (id: NpcId) => town.npcs.find((n) => n.id === id);

/** A chat line plus what only the server knows about it (for reports). */
interface LoggedLine extends ChatLine {
  senderUid?: string;
  original?: string;
}

export class AetheriaRoom extends Room<{ state: AetheriaState }> {
  override maxClients = MAX_LEGENDS;
  override maxMessagesPerSecond = 40;
  override state = new AetheriaState();
  private sessions = new Map<string, Session>();
  private chatLog: LoggedLine[] = [];
  private chatSeq = 0;

  override onCreate() {
    this.onMessage(HUB_MESSAGES.hello, (client) => this.sessions.get(client.sessionId)?.welcome ?? null);
    this.onMessage(HUB_MESSAGES.move, (client, message: MoveMessage) => this.handleMove(client, message));

    this.onMessage(HUB_MESSAGES.learn, (client, message: LearnSkillRequest) =>
      this.economy(client, async (s) => {
        const skill = typeof message?.skillId === "string" ? SKILLS[message.skillId] : undefined;
        if (!skill) return { ok: false, error: "That skill isn't taught here." };
        if (!validRequestId(message.requestId)) return { ok: false, error: "Bad request." };
        if (!this.isNear(client, skill.trainer)) return { ok: false, error: `Stand next to ${NPCS[skill.trainer].name} to train.` };
        return getServices().store.mutate(s.uid, `skill-${message.requestId}`, (p) => learnSkill(p, s.classId, skill.id));
      }),
    );

    this.onMessage(HUB_MESSAGES.buy, (client, message: BuyItemRequest) =>
      this.economy(client, async (s) => {
        const item = typeof message?.itemId === "string" ? ITEMS[message.itemId] : undefined;
        if (!item) return { ok: false, error: "That item isn't sold here." };
        if (!validRequestId(message.requestId)) return { ok: false, error: "Bad request." };
        if (!this.isNear(client, item.seller)) return { ok: false, error: `Visit the ${NPCS[item.seller].name} to buy this.` };
        return getServices().store.mutate(s.uid, `item-${message.requestId}`, (p) => buyItem(p, item.id, Number(message.quantity)));
      }),
    );

    this.onMessage(HUB_MESSAGES.equip, (client, message: EquipRequest) =>
      this.economy(client, async (s) => {
        if (!message || typeof message !== "object") return { ok: false, error: "Bad request." };
        return getServices().store.mutate(s.uid, null, (p) => equip(p, message));
      }),
    );

    this.onMessage(HUB_MESSAGES.travel, (client, message: TravelRequest) => this.handleTravel(client, message));
    this.onMessage(HUB_MESSAGES.chat, (client, message: ChatSendRequest) => this.handleChat(client, message));
    this.onMessage(HUB_MESSAGES.report, (client, message: ReportRequest) => this.handleReport(client, message));
  }

  override async onAuth(_client: Client, _options: unknown, context: AuthContext): Promise<AuthData> {
    if (!context.token) throw new Error("Missing auth token");
    const { verifyToken, store } = getServices();
    const uid = await verifyToken(context.token);
    const legend = await store.loadLegend(uid);
    if (!legend) throw new Error("No Legend for this account yet");
    // Canon "Initial Spawn": paid once per Legend, new or existing, by the server.
    const granted = await store.mutate(uid, "initial-spawn", grantStartingNexium);
    return { uid, legend, progress: granted.progress };
  }

  override onJoin(client: Client, _options: unknown, auth: AuthData) {
    // One body per Legend: a second tab replaces the first.
    for (const [sessionId, other] of this.sessions) {
      if (other.uid === auth.uid) this.clients.getById(sessionId)?.leave(CloseCode.CONSENTED, "Signed in from another tab");
    }

    const spot = spawnSpot();
    const presence = new LegendPresence();
    presence.name = auth.legend.name;
    presence.classId = auth.legend.classId;
    presence.appearance = JSON.stringify(auth.legend.appearance);
    presence.x = spot.x;
    presence.z = spot.z;
    presence.rotY = spot.rotY;
    presence.y = 0;
    presence.gait = 0;
    presence.air = false;
    this.state.legends.set(client.sessionId, presence);
    this.sessions.set(client.sessionId, {
      uid: auth.uid,
      name: auth.legend.name,
      classId: auth.legend.classId,
      moveBudget: MOVE_BUDGET_CAP,
      lastMoveAt: Date.now(),
      lastSnapAt: 0,
      lastTravelAt: 0,
      airSince: null,
      chat: new RateLimiter(CHAT_LIMITS.burst, CHAT_LIMITS.windowMs),
      reports: new RateLimiter(CHAT_LIMITS.reportsPerWindow, CHAT_LIMITS.reportWindowMs),
      lastChatText: "",
      lastChatAt: 0,
      reported: new Set(),
      busy: false,
      welcome: { ...spot, progress: auth.progress, recentChat: this.publicChat(CHAT_ON_ARRIVAL) },
    });
    this.system(`${auth.legend.name} arrived in Aetheria.`);
  }

  override onLeave(client: Client) {
    const s = this.sessions.get(client.sessionId);
    this.state.legends.delete(client.sessionId);
    this.sessions.delete(client.sessionId);
    if (s) this.system(`${s.name} left Aetheria.`);
  }

  /* ---------- Movement ---------- */

  private handleMove(client: Client, m: MoveMessage) {
    const s = this.sessions.get(client.sessionId);
    const p = this.state.legends.get(client.sessionId);
    if (!s || !p || !m || ![m.x, m.z, m.y, m.rotY].every(Number.isFinite)) return;
    const now = Date.now();
    s.moveBudget = Math.min(MOVE_BUDGET_CAP, s.moveBudget + (MAX_SPEED * (now - s.lastMoveAt)) / 1000);
    s.lastMoveAt = now;

    // Off the ground: never higher than a jump, never longer than a jump lasts.
    const airborne = m.y > 0.05;
    if (airborne) s.airSince ??= now;
    const flying = m.y < -0.05 || m.y > MAX_HEIGHT || (airborne && now - (s.airSince ?? now) > MAX_AIR_MS);
    const dist = Math.hypot(m.x - p.x, m.z - p.z);
    if (flying || dist > s.moveBudget || !isWalkable(town, m.x, m.z, SERVER_WALK_RADIUS)) {
      // Too fast, flying, or through a wall: back to the last good spot, on the ground.
      p.y = 0;
      p.air = false;
      s.airSince = null;
      if (now - s.lastSnapAt > 500) {
        s.lastSnapAt = now;
        client.send(HUB_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
      }
      return;
    }
    if (!airborne) s.airSince = null;
    s.moveBudget -= dist;
    p.x = m.x;
    p.z = m.z;
    p.y = Math.max(0, m.y);
    p.rotY = m.rotY;
    p.gait = m.gait === 1 || m.gait === 2 ? m.gait : 0;
    p.air = Boolean(m.air) || airborne;
  }

  /** Walk-free trip to a Denizen (used by the 2D view and the "Places" list). */
  private handleTravel(client: Client, m: TravelRequest): HubResponse | { ok: true; x: number; z: number; rotY: number } {
    const s = this.sessions.get(client.sessionId);
    const p = this.state.legends.get(client.sessionId);
    const stand = typeof m?.npcId === "string" && m.npcId in NPCS ? npcStand(m.npcId) : undefined;
    if (!s || !p) return { ok: false, error: "Not in Aetheria." };
    if (!stand) return { ok: false, error: "Unknown place." };
    const now = Date.now();
    if (now - s.lastTravelAt < TRAVEL_COOLDOWN_MS) return { ok: false, error: "Catch your breath first." };
    s.lastTravelAt = now;
    const spot = visitSpot(town, stand.id);
    if (!spot) return { ok: false, error: "Unknown place." };
    const { x, z } = spot;
    p.x = x;
    p.z = z;
    p.rotY = spot.rotY;
    p.y = 0;
    p.gait = 0;
    p.air = false;
    s.airSince = null;
    s.moveBudget = MOVE_BUDGET_CAP;
    s.lastMoveAt = now;
    return { ok: true, x, z, rotY: p.rotY };
  }

  private isNear(client: Client, npc: NpcId): boolean {
    const p = this.state.legends.get(client.sessionId);
    const stand = npcStand(npc);
    return Boolean(p && stand && Math.hypot(p.x - stand.x, p.z - stand.z) <= INTERACT_RADIUS);
  }

  /* ---------- Chat ---------- */

  private handleChat(client: Client, m: ChatSendRequest): ChatResponse {
    const s = this.sessions.get(client.sessionId);
    if (!s) return { ok: false, error: "Not in Aetheria." };
    const now = Date.now();
    if (now - s.lastChatAt < CHAT_LIMITS.minGapMs || !s.chat.allow(now)) {
      return { ok: false, error: "You're sending messages too fast. Wait a moment." };
    }
    const result = filterChat(m?.text);
    if (!result.ok) return result;
    if (result.text === s.lastChatText && now - s.lastChatAt < CHAT_LIMITS.repeatWindowMs) {
      return { ok: false, error: "You just said that." };
    }
    s.lastChatText = result.text;
    s.lastChatAt = now;
    this.post({ kind: "say", sessionId: client.sessionId, name: s.name, text: result.text, senderUid: s.uid, original: String(m.text) });
    return { ok: true };
  }

  private async handleReport(client: Client, m: ReportRequest): Promise<ReportResponse> {
    const s = this.sessions.get(client.sessionId);
    if (!s) return { ok: false, error: "Not in Aetheria." };
    const line = typeof m?.messageId === "string" ? this.chatLog.find((l) => l.id === m.messageId) : undefined;
    if (!line || line.kind !== "say" || !line.senderUid) return { ok: false, error: "That message can't be reported any more." };
    if (line.senderUid === s.uid) return { ok: false, error: "You can't report your own message." };
    if (s.reported.has(line.id)) return { ok: true }; // already reported: nothing more to do
    if (!s.reports.allow(Date.now())) return { ok: false, error: "You've sent a lot of reports. Try again in a few minutes." };
    s.reported.add(line.id);
    const reason = typeof m.reason === "string" ? m.reason.slice(0, 200) : "";
    try {
      await getServices().store.saveReport({
        messageId: line.id,
        text: line.text,
        original: line.original ?? line.text,
        senderUid: line.senderUid,
        senderName: line.name ?? "",
        reporterUid: s.uid,
        reporterName: s.name,
        reason,
        sentAt: line.at,
        roomId: this.roomId,
      });
    } catch (e) {
      s.reported.delete(line.id);
      console.error("report failed", e);
      return { ok: false, error: "The report couldn't be saved. Try again." };
    }
    return { ok: true };
  }

  /** "X arrived in Aetheria." and the like. */
  private system(text: string) {
    this.post({ kind: "system", text });
  }

  private post(line: Omit<LoggedLine, "id" | "at">) {
    const full: LoggedLine = { ...line, id: `${this.roomId}-${++this.chatSeq}`, at: Date.now() };
    this.chatLog.push(full);
    if (this.chatLog.length > CHAT_KEEP) this.chatLog.splice(0, this.chatLog.length - CHAT_KEEP);
    this.broadcast(HUB_MESSAGES.chatLine, toPublic(full));
  }

  private publicChat(count: number): ChatLine[] {
    return this.chatLog.slice(-count).map(toPublic);
  }

  /* ---------- Economy ---------- */

  private async economy(client: Client, run: (s: Session) => Promise<MutationResult | { ok: false; error: string }>): Promise<HubResponse> {
    const s = this.sessions.get(client.sessionId);
    if (!s) return { ok: false, error: "Not in Aetheria." };
    if (s.busy) return { ok: false, error: "Still working on your last request." };
    s.busy = true;
    try {
      return await run(s);
    } catch (e) {
      console.error("economy request failed", e);
      return { ok: false, error: "The server couldn't save that. Try again." };
    } finally {
      s.busy = false;
    }
  }
}

/** What players see of a chat line: never the sender's account id or unfiltered text. */
function toPublic({ id, kind, sessionId, name, text, at }: LoggedLine): ChatLine {
  return { id, kind, ...(sessionId ? { sessionId } : {}), ...(name ? { name } : {}), text, at };
}

function validRequestId(id: unknown): id is string {
  return typeof id === "string" && REQUEST_ID_PATTERN.test(id);
}

/** A free spot near the plaza spawn, so arriving Legends don't stand inside each other. */
function spawnSpot() {
  const { spawn } = town;
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 0.6 + Math.random() * 2;
    const x = spawn.x + Math.cos(a) * r;
    const z = spawn.z + Math.sin(a) * r;
    if (isWalkable(town, x, z, 0.4)) return { x, z, rotY: spawn.rotY };
  }
  return { ...spawn };
}
