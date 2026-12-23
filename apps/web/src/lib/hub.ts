"use client";

// Connection to the Aetheria hub room on the game server (apps/server).
// Other Legends' positions live in plain objects updated by the network, so the
// 3D scene can read them every frame without React re-renders; React only hears
// about joins, leaves, status changes and progress.

import { speak } from "./voice";
import { CORNER_GAP_MS, cornerToSend } from "./moveSend";
import type { Room } from "@colyseus/sdk";
import type { User } from "firebase/auth";
import {
  POWER_MESSAGES,
  BOOK_MESSAGES,
  FRAGMENT_MESSAGES,
  type BindFragmentsRequest,
  AETHERIA_ROOM,
  INVASION_MESSAGES,
  type InvasionStrikeResponse,
  type SharedFloorRequest,
  type SharedFloorResponse,
  type InvasionVisual,
  APPRENTICE_MESSAGES,
  CIVIC_QUEST_MESSAGES,
  type CivicQuestRequest,
  type CivilianId,
  type ApprenticeDays,
  type ApprenticeTrainer,
  type MartialRankTier,
  AURA_MESSAGES,
  type AuraMode,
  type AuraSenseResponse,
  GROWTH_MESSAGES,
  HUB_MESSAGES,
  MAGIC_MESSAGES,
  type ChooseAffinityRequest,
  type ElementId,
  type LightRequest,
  type LightResponse,
  type SkillBarRequest,
  NPC_TALK_MESSAGES,
  MOVE_SEND_RATE,
  MOVE_SEND_RATE_AIR,
  parseAppearance,
  parseGearLook,
  isClassId,
  type AllocateRequest,
  type BagRequest,
  type BuyGearRequest,
  type ClassChangedMessage,
  type GearLookRecipe,
  type PanelState,
  type PeekResponse,
  type ProgressMessage,
  type Rarity,
  type SellRequest,
  type StatId,
  type UpgradeRequest,
  type AppearanceRecipe,
  type BuyItemRequest,
  type ChatLine,
  type ChatResponse,
  type ClassId,
  type Gait,
  type EquipRequest,
  type HubJoinOptions,
  type HubResponse,
  type LearnSkillRequest,
  type RedRoomReferRequest,
  type MoveMessage,
  type NpcId,
  type NpcTalkRequest,
  type NpcTalkResponse,
  type ProgressDoc,
  type ReportResponse,
  type SnapMessage,
  type WelcomeMessage,
  type TravelPlace,
  SKY_MESSAGES,
  type SkyState,
  CONTROLS_MESSAGES,
  isDodgeKind,
  isEmoteId,
  type ControlPrefs,
  type DodgeKind,
  type EmoteId,
  type EmoteResponse,
  type SaveControlsResponse,
  type SitResponse,
  WILDS_MESSAGES,
  type DuelBubbleView,
  type DuelGo,
  type DuelOffer,
  type DuelState,
  type SocialResponse,
  WORLD_MESSAGES,
  type BoardResponse,
  type GateResponse,
  type RedeemResponse,
  type StandingMessage,
  type WorldEvent,
  type WorldNow,
  RANK_MESSAGES,
  type BeginTrialResponse,
  type CeremonyMessage,
  type ChoosePathRequest,
  type RankedUpMessage,
  aetheriaTown,
} from "@eternal-nexus/shared";
import { HouseClient } from "./housing";
import { applySkyState } from "./sky";
import { applyWorldEvent, applyWorldNow } from "./world";
import { connectControlPrefs, disconnectControlPrefs } from "./controlPrefs";
import { SocialClient } from "./social";

/** Set on Vercel to the game server's address, e.g. https://eternal-nexus-server.onrender.com */
export const GAME_SERVER_URL = process.env.NEXT_PUBLIC_GAME_SERVER_URL?.trim() || "";

export type HubStatus =
  | { kind: "unconfigured" }
  | { kind: "connecting"; slow: boolean }
  | { kind: "online" }
  | { kind: "reconnecting" }
  | { kind: "error"; message: string };

export interface RemoteLegend {
  sessionId: string;
  name: string;
  classId: ClassId;
  appearance: AppearanceRecipe;
  /** Live values, updated by the network. */
  x: number;
  z: number;
  y: number;
  rotY: number;
  gait: Gait;
  air: boolean;
  level: number;
  auraSignal: number;
  auraElement: string;
  /** Stats panel: 0 closed, 1 open, 2 open and shared (they hold out a hand with a glowing panel). */
  panel: PanelState;
  /** Equipped gear's look. */
  gear: GearLookRecipe;
  /** performance.now() when they were last seen levelling up (for the effect). */
  levelUpAt: number;
  /** The emote they're doing ("" none) and a count that changes with each new one. */
  emote: EmoteId | "";
  emoteSeq: number;
  /** The seat they're on ("" none). */
  seat: string;
  /** Server-validated house-furniture animation. */
  pose: string;
  crouch: boolean;
  /** Dodge rolls: a count that changes with each one, and which way the last one went. */
  roll: number;
  rollKind: DodgeKind;
  /** Their Light Orb is on (read every frame by the scene). */
  light: boolean;
  /** A bounty on them (Nexium; 0 none): marked above their name (canon). */
  bounty: number;
  /** How NPCs see them ("marked", "neutral", "noble"). */
  standing: string;
  /** Martial Arts rank (1–10) and path ("Knight · Guardian", or ""). */
  rank: number;
  path: string;
  /** performance.now() when their trainer presented a new rank (the light, for everyone near). */
  rankUpAt: number;
  /** The house they're in (plot id), or "" out in the capital: only Legends in the same place are drawn. */
  inside: string;
  weaponDrawn: boolean;
}

interface PresenceState {
  name: string;
  classId: string;
  appearance: string;
  x: number;
  z: number;
  y: number;
  rotY: number;
  gait: number;
  air: boolean;
  level: number;
  auraSignal?: number;
  auraElement?: string;
  panel: number;
  gear: string;
  emote?: string;
  emoteSeq?: number;
  seat?: string;
  pose?: string;
  weaponDrawn?: boolean;
  crouch?: boolean;
  roll?: number;
  rollKind?: string;
  light?: boolean;
  bounty?: number;
  standing?: string;
  rank?: number;
  path?: string;
  inside?: string;
}

/** The slice of Colyseus's state-callbacks API used here (the server owns the schema types). */
interface PresenceCallbacks {
  onAdd(property: "legends", handler: (p: PresenceState, sessionId: string) => void): () => void;
  onAdd(property: "bubbles", handler: (b: Omit<DuelBubbleView, "id">, id: string) => void): () => void;
  onAdd(property: "invaders" | "guards" | "defenders", handler: (value: unknown, id: string) => void): () => void;
  onRemove(property: "legends", handler: (p: PresenceState, sessionId: string) => void): () => void;
  onRemove(property: "bubbles", handler: (b: unknown, id: string) => void): () => void;
  onRemove(property: "invaders" | "guards" | "defenders", handler: (value: unknown, id: string) => void): () => void;
  onChange(instance: PresenceState, handler: () => void): () => void;
}

type Listener = () => void;

export function newRequestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export class HubConnection {
  status: HubStatus = GAME_SERVER_URL ? { kind: "connecting", slow: false } : { kind: "unconfigured" };
  /** Everyone else in the room, by session id. */
  readonly others = new Map<string, RemoteLegend>();
  welcome: WelcomeMessage | null = null;
  /** Called when the server places this Legend: on arrival, after a refused step, or after travel. */
  onTeleport: ((spot: { x: number; z: number; rotY?: number }, reason: "arrive" | "snap" | "travel") => void) | null = null;
  /** Called with fresh progress after every server answer. */
  onProgress: ((p: ProgressDoc) => void) | null = null;
  /** XP arrived outside a request (daily missions), maybe with level-ups. */
  onGrowth: ((m: ProgressMessage) => void) | null = null;
  /** Their bounty or standing changed, or the guards stepped in (a note for a toast). */
  onStanding: ((m: StandingMessage) => void) | null = null;
  /** The owner moved this Legend to another class. */
  onClassChanged: ((m: ClassChangedMessage) => void) | null = null;
  /** Their trainer presents a rank passed in a trial (the ceremony). */
  onCeremony: ((m: CeremonyMessage) => void) | null = null;
  /** Someone was presented a new rank (the light shows on them; for this Legend too, by their own session id). */
  onRankedUp: ((m: RankedUpMessage) => void) | null = null;
  /** Chat of every channel, whispers, party and blocks (lib/social.ts). */
  readonly social: SocialClient;
  /** Duels (canon: anywhere, Safe Zones included): an offer to answer; an accepted one's bubble is ready to walk into. */
  onDuelOffer: ((o: DuelOffer) => void) | null = null;
  onDuelState: ((d: DuelState) => void) | null = null;
  onDuelGo: ((g: DuelGo) => void) | null = null;
  /** Duel bubbles standing in this copy (onlookers see a dome and the two names). */
  readonly duelBubbles = new Map<string, DuelBubbleView>();
  /** The latest line said aloud per speaker, for speech bubbles. */
  readonly bubbles = new Map<string, ChatLine>();
  /** This player's own session (for their own speech bubble). */
  sessionId: string | null = null;
  /** Player houses on the Hearthward's plots in this copy of the capital. */
  readonly houses: HouseClient = new HouseClient("aetheria", aetheriaTown().plots, () => this.sessionId);
  /** Moving to another copy of the capital (to claim a plot there): the next join goes to it. */
  private nextJoin: { roomId: string; plot?: string } | null = null;

  /** The server's streamed capital invaders and guards. */
  /** Latest confirmed PvE swing per Denizen for remote animation (server events only). */
  readonly npcStrikeAt = new Map<string, number>();
  readonly guardStrikeAt = new Map<string, number>();
  onOwnInvasionAttack: (() => void) | null = null;
  invasionFx: ((event: InvasionVisual) => void) | null = null;
  invasionAlert: ((message: string) => void) | null = null;
  private room: Room | null = null;
  private listeners = new Set<Listener>();
  private closed = false;
  private retryMs = 2000;
  private lastSent: MoveMessage | null = null;
  private lastSentAt = 0;
  /** The position offered on the previous frame (sent or not): where a bend in the path was. */
  private prevMove: MoveMessage | null = null;

  /** Back from Terra: the first join puts the Legend at the Portal Gate. */
  constructor(
    private user: User,
    private arrive?: HubJoinOptions["arrive"],
    ownName: () => string = () => "",
  ) {
    this.social = new SocialClient(ownName, {
      sayRoom: (t) => this.say(t),
      report: (id, r) => this.report(id, r),
      onProgress: (p) => this.onProgress?.(p),
    });
    this.social.onLine = (line) => {
      if (line.kind === "say" && line.sessionId && (line.channel ?? "room") === "room") this.bubbles.set(line.sessionId, line);
    };
    this.houses.onProgress = (p) => this.onProgress?.(p);
    // /duel in chat (and the Legend's card): accepted, the two step into a bubble at the spot.
    this.social.duel = async (name) => {
      const res = await this.duelChallenge(name);
      if (res.ok && res.note) this.social.local(res.note);
      return res;
    };
    // Plots and who's inside where: React hears about it like any other change here.
    this.houses.subscribe(() => this.emit());
    // In or out of a house: there at once, and the camera swings round behind them.
    this.houses.onMoved = (spot) => {
      this.lastSent = { x: spot.x, z: spot.z, y: 0, rotY: spot.rotY, gait: 0, air: false };
      this.prevMove = null;
      this.onTeleport?.(spot, "travel");
    };
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  private setStatus(status: HubStatus) {
    this.status = status;
    this.emit();
  }

  get online() {
    return this.status.kind === "online" && this.room !== null;
  }

  async connect() {
    if (!GAME_SERVER_URL || this.closed) return;
    this.setStatus({ kind: "connecting", slow: false });
    // Free hosting tiers sleep when idle; say so if waking takes a while.
    const slowTimer = setTimeout(() => {
      if (this.status.kind === "connecting") this.setStatus({ kind: "connecting", slow: true });
    }, 5000);
    try {
      const { Client, Callbacks } = await import("@colyseus/sdk");
      const client = new Client(GAME_SERVER_URL);
      client.auth.token = await this.user.getIdToken();
      const next = this.nextJoin;
      this.nextJoin = null;
      const room = next
        ? await client.joinById(next.roomId, (next.plot ? { plot: next.plot } : {}) satisfies HubJoinOptions).catch(() =>
            // That copy closed meanwhile: any copy will do.
            client.joinOrCreate(AETHERIA_ROOM, {} satisfies HubJoinOptions),
          )
        : await client.joinOrCreate(AETHERIA_ROOM, (this.arrive ? { arrive: this.arrive } : {}) satisfies HubJoinOptions);
      this.arrive = undefined;
      if (this.closed) {
        void room.leave();
        return;
      }
      this.room = room;
      this.retryMs = 2000;

      const callbacks = Callbacks.get(room as never) as unknown as PresenceCallbacks;
      callbacks.onAdd("legends", (p, sessionId) => {
        if (sessionId === room.sessionId) return;
        const appearance = parseAppearance(safeJson(p.appearance));
        if (!appearance || !isClassId(p.classId)) return;
        const remote: RemoteLegend = {
          sessionId,
          name: p.name,
          classId: p.classId,
          appearance,
          x: p.x,
          z: p.z,
          y: p.y,
          rotY: p.rotY,
          gait: (p.gait as Gait) ?? 0,
          air: p.air,
          level: p.level ?? 1,
          auraSignal: p.auraSignal ?? 0,
          auraElement: p.auraElement ?? "",
          panel: panelState(p.panel),
          gear: parseGearLook(p.gear),
          levelUpAt: 0,
          emote: isEmoteId(p.emote) ? p.emote : "",
          emoteSeq: p.emoteSeq ?? 0,
          seat: p.seat ?? "",
          pose: p.pose ?? "",
          crouch: Boolean(p.crouch),
          roll: p.roll ?? 0,
          rollKind: isDodgeKind(p.rollKind) ? p.rollKind : "forward",
          light: Boolean(p.light),
          bounty: p.bounty ?? 0,
          standing: p.standing ?? "neutral",
          rank: p.rank || 1,
          path: p.path ?? "",
          rankUpAt: 0,
          inside: p.inside ?? "",
          weaponDrawn: Boolean(p.weaponDrawn),
        };
        this.others.set(sessionId, remote);
        let gearJson = p.gear;
        callbacks.onChange(p, () => {
          remote.x = p.x;
          remote.z = p.z;
          remote.y = p.y;
          remote.rotY = p.rotY;
          remote.gait = (p.gait as Gait) ?? 0;
          remote.air = p.air;
          // Read every frame by the scene (no re-render): emotes, seats, crouching, rolls.
          remote.emote = isEmoteId(p.emote) ? p.emote : "";
          const seq = p.emoteSeq ?? 0;
          // A Battle cry: their catchphrase, from where they stand (voice.ts).
          if (seq !== remote.emoteSeq && p.emote === "rally") speak(sessionId, remote.appearance, "catchphrase", { x: p.x, z: p.z });
          remote.emoteSeq = seq;
          remote.seat = p.seat ?? "";
          remote.pose = p.pose ?? "";
          remote.crouch = Boolean(p.crouch);
          remote.rollKind = isDodgeKind(p.rollKind) ? p.rollKind : "forward";
          remote.roll = p.roll ?? 0;
          remote.light = Boolean(p.light);
          remote.weaponDrawn = Boolean(p.weaponDrawn);
          if ((p.inside ?? "") !== remote.inside) {
            remote.inside = p.inside ?? "";
            this.emit();
          }
          // Things React shows (the gesture, a new weapon, a level-up) re-render; movement doesn't.
          let changed = false;
          if ((p.level ?? 1) > remote.level) {
            remote.levelUpAt = performance.now();
            changed = true;
          }
          if ((p.level ?? 1) !== remote.level) changed = true;
          remote.level = p.level ?? 1;
          if ((p.auraSignal ?? 0) !== remote.auraSignal || (p.auraElement ?? "") !== remote.auraElement) {
            remote.auraSignal = p.auraSignal ?? 0;
            remote.auraElement = p.auraElement ?? "";
            changed = true;
          }
          if (panelState(p.panel) !== remote.panel) {
            remote.panel = panelState(p.panel);
            changed = true;
          }
          if (p.gear !== gearJson) {
            gearJson = p.gear;
            remote.gear = parseGearLook(p.gear);
            changed = true;
          }
          if ((p.rank || 1) !== remote.rank || (p.path ?? "") !== remote.path) {
            remote.rank = p.rank || 1;
            remote.path = p.path ?? "";
            changed = true;
          }
          if ((p.bounty ?? 0) !== remote.bounty || (p.standing ?? "neutral") !== remote.standing) {
            remote.bounty = p.bounty ?? 0;
            remote.standing = p.standing ?? "neutral";
            changed = true;
          }
          if (isClassId(p.classId) && p.classId !== remote.classId) {
            remote.classId = p.classId;
            changed = true;
          }
          if (changed) this.emit();
        });
        this.emit();
      });
      callbacks.onRemove("legends", (_p, sessionId) => {
        if (this.others.delete(sessionId)) this.emit();
      });

      callbacks.onAdd("invaders", () => this.emit());
      callbacks.onRemove("invaders", () => this.emit());
      callbacks.onAdd("guards", () => this.emit());
      callbacks.onRemove("guards", () => this.emit());
      callbacks.onAdd("defenders", () => this.emit());
      callbacks.onRemove("defenders", () => this.emit());
      room.onMessage(INVASION_MESSAGES.fx, (event: InvasionVisual) => {
        if (event.kind === "strike" && event.denizen) {
          if (event.attackerId) this.guardStrikeAt.set(event.attackerId, performance.now());
          else this.npcStrikeAt.set(event.by, performance.now());
        }
        this.invasionFx?.(event);
      });
      room.onMessage(INVASION_MESSAGES.alert, (message: string) => this.invasionAlert?.(message));
      callbacks.onAdd("bubbles", (b, id) => {
        this.duelBubbles.set(id, { id, x: b.x, z: b.z, r: b.r, a: b.a, b: b.b });
        this.emit();
      });
      callbacks.onRemove("bubbles", (_b, id) => {
        if (this.duelBubbles.delete(id)) this.emit();
      });
      room.onMessage(WILDS_MESSAGES.duelOffer, (o: DuelOffer) => this.onDuelOffer?.(o));
      room.onMessage(WILDS_MESSAGES.duelState, (d: DuelState) => this.onDuelState?.(d));
      room.onMessage(WILDS_MESSAGES.duelGo, (g: DuelGo) => this.onDuelGo?.(g));
      room.onMessage(HUB_MESSAGES.snap, (m: SnapMessage) => {
        // Put back by the server: the next move is measured from there.
        this.lastSent = null;
        this.prevMove = null;
        this.onTeleport?.(m, "snap");
      });
      // The dragon and other world events, in every zone at once.
      room.onMessage(WORLD_MESSAGES.event, (e: WorldEvent) => applyWorldEvent(e));
      room.onMessage(WORLD_MESSAGES.now, (m: WorldNow) => applyWorldNow(m));
      // Bounties: the guards' warnings, a fee paid.
      room.onMessage(WILDS_MESSAGES.standing, (m: StandingMessage) => this.onStanding?.(m));
      // The sky the server owns: its clock and this zone's weather.
      room.onMessage(SKY_MESSAGES.state, (m: SkyState) => applySkyState(m));
      room.onMessage(GROWTH_MESSAGES.progress, (m: ProgressMessage) => {
        this.onProgress?.(m.progress);
        this.onGrowth?.(m);
      });
      room.onMessage(RANK_MESSAGES.ceremony, (m: CeremonyMessage) => this.onCeremony?.(m));
      room.onMessage(RANK_MESSAGES.rankedUp, (m: RankedUpMessage) => {
        const other = this.others.get(m.id);
        if (other) {
          other.rankUpAt = performance.now();
          this.emit();
        }
        this.onRankedUp?.(m);
      });
      room.onMessage(GROWTH_MESSAGES.classChanged, (m: ClassChangedMessage) => {
        this.onProgress?.(m.progress);
        this.onClassChanged?.(m);
      });
      this.social.attach(room);
      this.sessionId = room.sessionId;
      this.houses.attach(room);
      room.onDrop(() => this.setStatus({ kind: "reconnecting" }));
      room.onReconnect(() => this.setStatus({ kind: "online" }));
      room.onLeave((code, reason) => {
        this.room = null;
        disconnectControlPrefs(this.saveControlsFn);
        this.social.detach();
        this.houses.detach();
        this.others.clear();
        this.duelBubbles.clear();
        if (this.closed) return;
        if (this.nextJoin) {
          // On to another copy (housing): straight there.
          void this.connect();
          return;
        }
        if (reason?.includes("another tab")) {
          this.closed = true;
          this.setStatus({ kind: "error", message: "You opened Aetheria in another tab." });
          return;
        }
        this.setStatus({ kind: "reconnecting" });
        this.retryLater();
        void code;
      });

      this.welcome = (await room.request(HUB_MESSAGES.hello)) as WelcomeMessage | null;
      if (this.welcome) {
        // The account's controls (the newer of it and this browser's copy wins); changes save to the account from now on.
        connectControlPrefs(this.saveControlsFn, this.welcome.controls ?? null);
        this.social.seed(this.welcome.recentChat ?? []);
        this.onTeleport?.(this.welcome, "arrive");
        this.onProgress?.(this.welcome.progress);
      }
      this.setStatus({ kind: "online" });
    } catch (e) {
      if (this.closed) return;
      const message = e instanceof Error ? e.message : String(e);
      console.warn("Aetheria server:", message);
      this.setStatus({ kind: "error", message: friendlyError(message) });
      this.retryLater();
    } finally {
      clearTimeout(slowTimer);
    }
  }

  private retryLater() {
    if (this.closed) return;
    setTimeout(() => void this.connect(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, 30000);
  }

  /** Moves to another copy of the capital (housing: every plot here is taken), arriving at a free plot's sign. */
  switchCopy(roomId: string, plot?: string) {
    if (!this.room) return;
    this.nextJoin = { roomId, ...(plot ? { plot } : {}) };
    this.setStatus({ kind: "connecting", slow: false });
    void this.room.leave();
  }

  close() {
    this.closed = true;
    disconnectControlPrefs(this.saveControlsFn);
    void this.room?.leave();
    this.room = null;
  }

  /**
   * Called every frame by the walking Legend. Sends only when something
   * changed, at most MOVE_SEND_RATE times a second (faster mid-jump), and at
   * once when the Legend takes off, lands, or starts/stops walking or sprinting.
   */
  sendMove(m: MoveMessage) {
    if (!this.online) return;
    const now = performance.now();
    const last = this.lastSent;
    const stateChanged = !last || last.gait !== m.gait || last.air !== m.air || Boolean(last.crouch) !== Boolean(m.crouch);
    const changed =
      stateChanged ||
      Math.abs(last.x - m.x) > 0.02 ||
      Math.abs(last.z - m.z) > 0.02 ||
      Math.abs(last.y - m.y) > 0.02 ||
      Math.abs(last.rotY - m.rotY) > 0.05;
    const rate = m.air ? MOVE_SEND_RATE_AIR : MOVE_SEND_RATE;
    const minGap = stateChanged ? 40 : 1000 / rate;
    if (!changed || now - this.lastSentAt < minGap) {
      // Rounding a corner between sends: send the corner now, so the server sees the path taken (moveSend.ts).
      const corner = changed && now - this.lastSentAt >= CORNER_GAP_MS ? cornerToSend(last, this.prevMove, m) : null;
      this.prevMove = { ...m };
      if (!corner) return;
      this.lastSent = { ...corner };
      this.lastSentAt = now;
      this.room!.send(HUB_MESSAGES.move, corner);
      return;
    }
    this.prevMove = { ...m };
    this.lastSent = { ...m };
    this.lastSentAt = now;
    this.room!.send(HUB_MESSAGES.move, m);
  }

  /** Saves the player's controls to their account (lib/controlPrefs.ts calls this). */
  private saveControlsFn = async (prefs: ControlPrefs): Promise<SaveControlsResponse> => {
    if (!this.room || !this.online) return { ok: false, error: "Not connected." };
    return (await this.room.request(CONTROLS_MESSAGES.save, { prefs })) as SaveControlsResponse;
  };

  /** Starts an emote; the server checks it and shows it to everyone. */
  async emote(emote: EmoteId): Promise<EmoteResponse> {
    if (!this.room || !this.online) return { ok: false, error: "Not connected to the Aetheria server." };
    try {
      return (await this.room.request(HUB_MESSAGES.emote, { emote })) as EmoteResponse;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "The server didn't answer." };
    }
  }

  /** Sits on a bench seat (the server checks it's free and near). */
  async sit(seatId: string): Promise<SitResponse> {
    if (!this.room || !this.online) return { ok: false, error: "Not connected to the Aetheria server." };
    try {
      return (await this.room.request(HUB_MESSAGES.sit, { seatId })) as SitResponse;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "The server didn't answer." };
    }
  }

  /** Up from a seat (or out of an emote). */
  stand() {
    if (this.room && this.online) this.room.send(HUB_MESSAGES.stand, {});
  }

  /** A dodge roll in world direction `dir`. */
  dodge(dir: number, kind: DodgeKind) {
    if (this.room && this.online) this.room.send(HUB_MESSAGES.dodge, { dir, kind });
  }

  /** Sends a chat message; the server filters it and sends it to everyone (including us). */
  async say(text: string): Promise<ChatResponse> {
    if (!this.room || !this.online) return { ok: false, error: "Not connected to the Aetheria server." };
    try {
      return (await this.room.request(HUB_MESSAGES.chat, { text })) as ChatResponse;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "The server didn't answer." };
    }
  }

  async report(messageId: string, reason?: string): Promise<ReportResponse> {
    if (!this.room || !this.online) return { ok: false, error: "Not connected to the Aetheria server." };
    try {
      return (await this.room.request(HUB_MESSAGES.report, { messageId, reason })) as ReportResponse;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "The server didn't answer." };
    }
  }

  private async ask(type: string, payload: unknown): Promise<HubResponse> {
    if (!this.room || !this.online) return { ok: false, error: "Not connected to the Aetheria server." };
    try {
      const res = (await this.room.request(type, payload)) as HubResponse;
      if (res.progress) this.onProgress?.(res.progress);
      return res;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "The server didn't answer." };
    }
  }

  private async request<T extends { ok: boolean }>(type: string, payload: unknown): Promise<T | { ok: false; error: string }> {
    if (!this.room || !this.online) return { ok: false, error: "Not connected to the Aetheria server." };
    try {
      return (await this.room.request(type, payload)) as T;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "The server didn't answer." };
    }
  }

  /** Challenges a Legend in this copy (their name or its start) to a duel. */
  duelChallenge(name: string) {
    return this.request<SocialResponse>(WILDS_MESSAGES.duelChallenge, { name });
  }
  duelReply(id: string, accept: boolean) {
    return this.request<SocialResponse>(WILDS_MESSAGES.duelReply, { id, accept });
  }

  /** Out through the Forest Gate: a single-use ticket for the Old Forest. */
  forestGate() {
    return this.request<GateResponse>(WILDS_MESSAGES.gate, { gateId: "forest" });
  }

  /** Through the Portal Gate to another planet (canon "Galactic Map"): pays the fee, returns a single-use ticket. */
  async portalTo(planet: "arcadia") {
    const res = await this.request<GateResponse>(WILDS_MESSAGES.gate, { gateId: planet });
    return res;
  }

  /** The Enforcers' Bureau: the bounty board, and this Legend's own bounty. */
  bountyBoard() {
    return this.request<BoardResponse>(WILDS_MESSAGES.board, {});
  }

  /** The Redemption Fee (canon): clears this Legend's bounty. */
  async redeem() {
    const res = await this.request<RedeemResponse>(WILDS_MESSAGES.redeem, {});
    if (res.ok) this.onProgress?.(res.progress);
    return res;
  }

  setFocusForm(mode: "staff" | "wand") {
    return this.ask(GROWTH_MESSAGES.focusForm, { mode, requestId: newRequestId() });
  }

  upgradeDisintegration() {
    return this.ask(GROWTH_MESSAGES.disintegrationUpgrade, { requestId: newRequestId() });
  }

  /** Canon's Special Powers: attune Power Shards into the next ability. */
  attunePower(power: string) {
    return this.ask(POWER_MESSAGES.attune, { power, requestId: newRequestId() });
  }

  /** Read a Skill Book or Scroll, or absorb a skill core (skillBooks.ts). */
  readBook(skill: string) {
    return this.ask(BOOK_MESSAGES.read, { skill, requestId: newRequestId() }) as Promise<HubResponse & { note?: string }>;
  }

  /** Sell a book to the Grand Library. */
  sellBook(skill: string) {
    return this.ask(BOOK_MESSAGES.sell, { skill, requestId: newRequestId() }) as Promise<HubResponse & { note?: string }>;
  }

  /** Bind a full set of skill fragments into their core (skillFragments.ts). */
  bindFragments(skill: string) {
    return this.ask(FRAGMENT_MESSAGES.bind, { skill, requestId: newRequestId() } satisfies BindFragmentsRequest) as Promise<HubResponse & { note?: string }>;
  }

  /** At Tyrian's side: vouch for a Legend (redRoom.ts). */
  referToRedRoom(name: string) {
    return this.ask(HUB_MESSAGES.redRoomRefer, { name, requestId: newRequestId() } satisfies RedRoomReferRequest);
  }

  learn(skillId: string) {
    return this.ask(HUB_MESSAGES.learn, { skillId, requestId: newRequestId() } satisfies LearnSkillRequest);
  }

  buy(itemId: string, quantity: number) {
    return this.ask(HUB_MESSAGES.buy, { itemId, quantity, requestId: newRequestId() } satisfies BuyItemRequest);
  }

  equip(request: EquipRequest) {
    return this.ask(HUB_MESSAGES.equip, request);
  }

  buyGear(baseId: string, rarity: Rarity) {
    return this.ask(GROWTH_MESSAGES.buyGear, { baseId, rarity, requestId: newRequestId() } satisfies BuyGearRequest);
  }

  sell(gear: string[], items: Record<string, number> = {}) {
    return this.ask(GROWTH_MESSAGES.sell, { gear, items, requestId: newRequestId() } satisfies SellRequest);
  }

  /** More gear bag space (economy.ts BAG_UPGRADE), paid in Nexium. */
  growBag() {
    return this.ask(GROWTH_MESSAGES.bag, { requestId: newRequestId() } satisfies BagRequest);
  }

  upgrade(gearId: string) {
    return this.ask(GROWTH_MESSAGES.upgrade, { gearId, requestId: newRequestId() } satisfies UpgradeRequest);
  }

  allocate(points: Partial<Record<StatId, number>>) {
    return this.ask(GROWTH_MESSAGES.allocate, { points, requestId: newRequestId() } satisfies AllocateRequest);
  }

  /** The first-visit controls card was closed: the server remembers, so it never shows again. */
  controlsSeen() {
    return this.ask(HUB_MESSAGES.controlsSeen, {});
  }

  guideDone() {
    return this.ask(HUB_MESSAGES.guideDone, {});
  }

  /** Through the Portal Gate alone onto a shared floor of Terra: the room to join. */
  terraShared(start: number) {
    return this.request<SharedFloorResponse>(HUB_MESSAGES.terraShared, { start } satisfies SharedFloorRequest);
  }

  reallocate() {
    return this.ask(GROWTH_MESSAGES.reallocate, { requestId: newRequestId() });
  }

  /** Recruit a Denizen for real-time days. The server verifies trainer proximity, rank, Charisma and currency. */
  hireApprentice(trainer: ApprenticeTrainer, rank: MartialRankTier, days: ApprenticeDays, name?: string) {
    return this.ask(APPRENTICE_MESSAGES.hire, { trainer, rank, days, name, requestId: newRequestId() });
  }

  civicQuest(id: CivilianId, op: CivicQuestRequest["op"]) {
    return this.ask(CIVIC_QUEST_MESSAGES.act, { id, op, requestId: newRequestId() } satisfies CivicQuestRequest);
  }

  renameApprentice(name: string) {
    return this.ask(APPRENTICE_MESSAGES.rename, { name, requestId: newRequestId() });
  }

  /** Registers for the next rank's trial with the class's trainer (pays the fee): a ticket into the ring. */
  async beginTrial() {
    const res = await this.request<BeginTrialResponse>(RANK_MESSAGES.begin, { requestId: newRequestId() });
    return res;
  }

  /** Chooses a subclass, or a branch of it (permanent). */
  choosePath(choice: { subclass: string } | { branch: string }) {
    return this.ask(RANK_MESSAGES.choose, { requestId: newRequestId(), ...choice } satisfies ChoosePathRequest);
  }

  /** Read-only capital raid snapshot, observed by 3D and 2D clients. */
  invasionView(): {
    endsAt: number;
    invaders: Array<{ id: string; x: number; z: number; hp: number; maxHp: number; rank: number; anim: string }>;
    guards: Array<{ id: string; x: number; z: number; hp: number; maxHp: number; rank: number; trainer: "kaelan" | "thalorin" | "rorik"; owner: string; name: string; gait: number; rotY: number; socialLine: string }>;
    defenders: Array<{ id: string; x: number; z: number; rotY: number; gait: number }>;
  } {
    type Row<T> = { forEach(cb: (value: T, key: string) => void): void };
    type Invader = { x: number; z: number; hp: number; maxHp: number; rank: number; anim: string };
    type Guard = { x: number; z: number; hp: number; maxHp: number; rank: number; trainer: "kaelan" | "thalorin" | "rorik"; owner: string; name: string; gait: number; rotY: number; socialLine: string };
    type Defender = { x: number; z: number; rotY: number; gait: number };
    const st = this.room?.state as unknown as {
      invasionEndsAt?: number; invaders?: Row<Invader>; guards?: Row<Guard>; defenders?: Row<Defender>;
    } | undefined;
    const invaders: Array<{ id: string } & Invader> = [];
    const guards: Array<{ id: string } & Guard> = [];
    const defenders: Array<{ id: string } & Defender> = [];
    st?.invaders?.forEach((m, id) => invaders.push({ id, x: m.x, z: m.z, hp: m.hp, maxHp: m.maxHp, rank: m.rank, anim: m.anim }));
    st?.guards?.forEach((g, id) => guards.push({ id, x: g.x, z: g.z, hp: g.hp, maxHp: g.maxHp, rank: g.rank, trainer: g.trainer, owner: g.owner, name: g.name, gait: g.gait, rotY: g.rotY, socialLine: g.socialLine ?? "" }));
    st?.defenders?.forEach((d, id) => defenders.push({ id, x: d.x, z: d.z, rotY: d.rotY, gait: d.gait }));
    return { endsAt: st?.invasionEndsAt ?? 0, invaders, guards, defenders };
  }

  invasionHealth(): number {
    const st = this.room?.state as unknown as { legends?: { get(id: string): { raidHp?: number } | undefined } } | undefined;
    return Math.max(0, Math.min(100, Number((this.sessionId && st?.legends?.get(this.sessionId)?.raidHp) ?? 100)));
  }

  isWeaponDrawn(): boolean {
    const st = this.room?.state as unknown as { legends?: { get(id: string): { weaponDrawn?: boolean } | undefined } } | undefined;
    return Boolean(this.sessionId && st?.legends?.get(this.sessionId)?.weaponDrawn);
  }

  /** Only a nearby real invader can be hit. */
  supportCapital(): Promise<InvasionStrikeResponse> {
    return this.request<InvasionStrikeResponse>(INVASION_MESSAGES.support, {});
  }

  async strikeInvader(id = ""): Promise<InvasionStrikeResponse> {
    const result = await this.request<InvasionStrikeResponse>(INVASION_MESSAGES.strike, { id });
    if (result.ok) this.onOwnInvasionAttack?.();
    return result;
  }

  /** The rank ceremony was seen. */
  ceremonySeen() {
    return this.ask(RANK_MESSAGES.ceremonySeen, {});
  }

  /** A Mage's elemental affinity (the first is free; more open with mastery). */
  chooseAffinity(element: ElementId) {
    return this.ask(MAGIC_MESSAGES.choose, { element, requestId: newRequestId() } satisfies ChooseAffinityRequest);
  }

  /** Saves the skill bar's arrangement. */
  saveSkillBar(bar: string[]) {
    return this.ask(GROWTH_MESSAGES.skillBar, { bar, requestId: newRequestId() } satisfies SkillBarRequest);
  }

  /** Server-authoritative aura veiling, paid in Nexium. */
  changeAura(mode: AuraMode) {
    return this.ask(AURA_MESSAGES.change, { mode, requestId: newRequestId() });
  }

  /** Nearby sensed pressure without revealing exact stats or coordinates. */
  senseAura() {
    return this.request<AuraSenseResponse>(AURA_MESSAGES.sense, {});
  }

  /** Light Orb on or off (everyone sees it). */
  async light(on: boolean): Promise<LightResponse> {
    if (!this.room || !this.online) return { ok: false, error: "Not connected to the Aetheria server." };
    try {
      return (await this.room.request(HUB_MESSAGES.light, { on } satisfies LightRequest)) as LightResponse;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "The server didn't answer." };
    }
  }

  /** The stats panel opened, closed or changed sharing (others see the gesture). */
  setPanel(state: PanelState) {
    if (this.room && this.online) this.room.send(GROWTH_MESSAGES.panel, { state });
  }

  /** Another Legend's stats, if they're sharing them. */
  async peek(sessionId: string): Promise<PeekResponse> {
    if (!this.room || !this.online) return { ok: false, error: "Not connected to the Aetheria server." };
    try {
      return (await this.room.request(GROWTH_MESSAGES.peek, { id: sessionId })) as PeekResponse;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "The server didn't answer." };
    }
  }

  /** A step of a conversation with a Denizen (open, a menu choice, or a typed question). */
  async talk(request: NpcTalkRequest): Promise<NpcTalkResponse> {
    if (!this.room || !this.online) return { ok: false, error: "Not connected to the Aetheria server." };
    try {
      return (await this.room.request(NPC_TALK_MESSAGES.talk, request)) as NpcTalkResponse;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "The server didn't answer." };
    }
  }

  async travel(to: NpcId | { place: TravelPlace } | { plot: string }): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!this.room || !this.online) return { ok: false, error: "Not connected to the Aetheria server." };
    try {
      const res = (await this.room.request(HUB_MESSAGES.travel, typeof to === "string" ? { npcId: to } : to)) as
        | { ok: true; x: number; z: number; rotY: number }
        | { ok: false; error: string };
      if (res.ok) {
        this.lastSent = { x: res.x, z: res.z, y: 0, rotY: res.rotY, gait: 0, air: false };
        this.prevMove = null;
        this.onTeleport?.(res, "travel");
      }
      return res.ok ? { ok: true } : res;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "The server didn't answer." };
    }
  }
}

function panelState(n: unknown): PanelState {
  return n === 1 || n === 2 ? n : 0;
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

function friendlyError(message: string): string {
  if (/No Legend/i.test(message)) return "The server couldn't find your Legend yet.";
  if (/Confirm your age/i.test(message)) return "Confirm your age to play: reload the page.";
  if (/\b50[234]\b|Bad Gateway|Service Unavailable|Gateway Timeout|timed? ?out/i.test(message)) return "The game server is waking up. Retrying…";
  if (/fetch|network|ECONN|Failed/i.test(message)) return "Can't reach the Aetheria server. Retrying…";
  return message;
}
