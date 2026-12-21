"use client";

// Connection to a Terra dungeon run on the game server (apps/server TerraRoom).
// The server runs the fight; this sends where the Legend is and what they
// used, and exposes the room's live state for the scene to read every frame.
// React hears only about status, the welcome and combat events.

import type { Room } from "@colyseus/sdk";
import type { User } from "firebase/auth";
import {
  DUNGEON_MESSAGES,
  GROWTH_MESSAGES,
  MOVE_SEND_RATE,
  MOVE_SEND_RATE_AIR,
  REJOIN_SECONDS,
  TERRA_ROOM,
  type CombatEvent,
  type CooldownMessage,
  type DescendResponse,
  type DungeonWelcome,
  type LeaveResponse,
  type MoveMessage,
  type PotionResponse,
  type SentHomeMessage,
  type RevivalOffer,
  type ReviveResponse,
  type SkillResponse,
  type SnapMessage,
  type TerraJoinOptions,
  type AllocateRequest,
  type HubResponse,
  type PanelState,
  type PeekResponse,
  type ProgressMessage,
  type StatId,
  SKY_MESSAGES,
  type SkyState,
  CONTROLS_MESSAGES,
  type ControlPrefs,
  type DodgeKind,
  WILDS_MESSAGES,
  type DuelOffer,
  type DuelState,
  type SocialResponse,
  type EmoteId,
  type EmoteResponse,
  type SaveControlsResponse,
  type SkillBarRequest,
} from "@eternal-nexus/shared";
import { applySkyState } from "./sky";
import { getSettings } from "./settings";
import { CORNER_GAP_MS, cornerToSend } from "./moveSend";
import { connectControlPrefs, disconnectControlPrefs } from "./controlPrefs";
import { GAME_SERVER_URL, newRequestId } from "./hub";
import { SocialClient } from "./social";

/* What the server's TerraState looks like once decoded (apps/server/src/rooms/TerraRoom.ts). */
export interface LegendState {
  name: string;
  /** Shared floors: their party's (or their own) short label. */
  group?: string;
  /** Leads their party (or themselves) down the stairs. */
  leads?: boolean;
  classId: string;
  appearance: string;
  x: number;
  z: number;
  y: number;
  rotY: number;
  gait: number;
  air: boolean;
  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  alive: boolean;
  uncollected: number;
  guarding: boolean;
  warded: boolean;
  /** Conditions on the Legend (MONSTER_FX bits: burning, soaked, radiant, gloom). */
  fx?: number;
  /** In a duel: the other duellist's key in legends (the bubble is drawn around the two), or "". */
  duel?: string;
  /** Dropped out of a party run, keeping their place for a while. */
  away: boolean;
  /** Damage dealt to monsters this run. */
  damage: number;
  level: number;
  auraSignal: number;
  auraElement: string;
  /** Nearby idle escorts can converse without interrupting their owners. */
  socialLine?: string;
  socialUntil?: number;
  /** Server-owned drawn/holstered state. */
  weaponDrawn?: boolean;
  /** Stats panel: 0 closed, 1 open, 2 open and shared. */
  panel: number;
  /** Equipped gear's look, JSON (growth/protocol.ts GearLookRecipe). */
  gear: string;
  /** Pieces of loot found this run, not yet banked. */
  loot: number;
  /** The emote they're doing ("" none), a count that changes with each new one, and crouching. */
  emote?: string;
  emoteSeq?: number;
  crouch?: boolean;
  /** Light Orb on. */
  light?: boolean;
  /** Hidden in a smoke cloud (monsters lose them). */
  cloaked?: boolean;
  /** Martial Arts rank (1–10) and path ("Knight · Guardian", or ""). */
  rank?: number;
  path?: string;
  /** A buff on them (its look: "might", "ward", "rage" …; "" none). */
  buff?: string;
}
export interface MonsterState {
  kind: string;
  x: number;
  z: number;
  y: number;
  rotY: number;
  hp: number;
  maxHp: number;
  anim: string;
  rooted: boolean;
  /** A boss behind its anchors' ward: can't be hurt. */
  shielded: boolean;
  /** Conditions on it (dungeon/protocol.ts MONSTER_FX bits: burning, slowed, frozen, stunned, rooted, soaked, radiant, gloom, staggered). */
  fx?: number;
}
/** A lasting spell area: Inferno, Blizzard, Thunderstorm, Caltrops, Smoke Bomb (`look`). */
export interface FieldState {
  look: string;
  x: number;
  z: number;
  r: number;
  left: number;
  seconds: number;
}
/** Terraform's stone wall. */
export interface WallState {
  x: number;
  z: number;
  angle: number;
  len: number;
  thick: number;
  left: number;
  /** "" stone (Terraform), "wood" (Forged Barricade). */
  look?: string;
}
export interface TurretState {
  x: number;
  z: number;
  rotY: number;
  left: number;
  /** "" clockwork, "drone", "arc", "battery". */
  look?: string;
}
export interface ShotState {
  kind: string;
  hostile: boolean;
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
}
export interface MarkState {
  shape: string;
  x: number;
  z: number;
  r: number;
  len: number;
  width: number;
  angle: number;
  duration: number;
  left: number;
  heavy: boolean;
  /** Cone width (radians) and ring inner radius. */
  arc: number;
  inner: number;
  /** A lasting zone that hurts (pools, spinning beams) rather than a warning. */
  hazard: boolean;
}
export interface TrapState {
  x: number;
  z: number;
  r: number;
}
export interface ChestState {
  x: number;
  z: number;
  gold: boolean;
  opened: boolean;
}
interface ReadMap<T> {
  get(key: string): T | undefined;
  forEach(cb: (value: T, key: string) => void): void;
  readonly size: number;
}
export interface TerraStateView {
  floor: number;
  phase: string;
  wave: number;
  waves: number;
  exitOpen: boolean;
  /** This floor began at night: stronger monsters, richer rewards. */
  night: boolean;
  bossId: string;
  legends: ReadMap<LegendState>;
  monsters: ReadMap<MonsterState>;
  shots: ReadMap<ShotState>;
  marks: ReadMap<MarkState>;
  traps: ReadMap<TrapState>;
  chests: ReadMap<ChestState>;
  fields?: ReadMap<FieldState>;
  walls?: ReadMap<WallState>;
  turrets?: ReadMap<TurretState>;
  /** Party runs: who leads the way down (their key in `legends`). */
  leaderId: string;
  /** Party runs: members still on their way (the fight waits for them). */
  gathering: number;
  /** Several parties and lone Legends share this floor. */
  shared?: boolean;
  /** Shared floors: seconds until the way down opens for everyone (0: nobody is ready yet). */
  descendIn?: number;
}

export type TerraStatus =
  | { kind: "unconfigured" }
  | { kind: "connecting"; slow: boolean }
  | { kind: "online" }
  | { kind: "reconnecting" }
  /** `rejoin`: a party run that keeps your place for a while; reloading the page rejoins it. */
  | { kind: "ended"; reason: string; rejoin?: boolean }
  | { kind: "error"; message: string };

type Listener = () => void;

export class TerraConnection {
  status: TerraStatus = GAME_SERVER_URL ? { kind: "connecting", slow: false } : { kind: "unconfigured" };
  welcome: DungeonWelcome | null = null;
  /** When each cooldown (skill id, basic attack id, "potion") is ready again, performance.now() ms. */
  readonly readyAt = new Map<string, number>();
  /** Combat events, for the scene (hit feedback) and the HUD (banners, loot). */
  readonly fxListeners = new Set<(events: CombatEvent[]) => void>();
  /** The server put the Legend somewhere (new floor, refused step, reconnect). */
  onTeleport: ((spot: { x: number; z: number }) => void) | null = null;
  /** Fell in a party run and the floor was cleared (or everyone fell): back to Aetheria. */
  onSentHome: ((m: SentHomeMessage) => void) | null = null;
  /** Fell: a Revival Charm is on offer. */
  onRevivalOffer: ((m: RevivalOffer) => void) | null = null;
  /** A Legend challenges you to a duel; your duel began or ended (canon: duels anywhere; pvp/duels.ts). */
  onDuelOffer: ((o: DuelOffer) => void) | null = null;
  onDuelState: ((d: DuelState) => void) | null = null;
  /** Chat (room, whispers, party), party state, blocks (lib/social.ts). */
  readonly social: SocialClient;
  /** Saved progress changed: a floor's XP, a level-up, points placed, a checkpoint banked. */
  onGrowth: ((m: ProgressMessage) => void) | null = null;

  protected room: Room | null = null;
  private listeners = new Set<Listener>();
  protected closed = false;
  private lastSent: MoveMessage | null = null;
  private lastSentAt = 0;
  /** The position offered on the previous frame (sent or not): where a bend in the path was. */
  private prevMove: MoveMessage | null = null;

  constructor(
    private user: User,
    private start: number,
    /** A party run's room, from the leader's travel order (or a reload while in it). */
    private runRoomId: string | null = null,
    ownName: () => string = () => "",
  ) {
    this.social = new SocialClient(ownName, {
      sayRoom: (text) => this.ask(DUNGEON_MESSAGES.chat, { text }),
      report: (messageId, reason) => this.ask(DUNGEON_MESSAGES.report, { messageId, reason }),
    });
    // /duel in chat (and the Legend's card) challenge here (rooms without duels clear it).
    this.social.duel = async (name) => {
      const res = await this.duelChallenge(name);
      if (res.ok && res.note) this.social.local(res.note);
      return res;
    };
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  protected emit() {
    this.listeners.forEach((fn) => fn());
  }
  protected setStatus(status: TerraStatus) {
    this.status = status;
    this.emit();
  }

  /** The room's live state (null until joined). Read it every frame; don't keep references to entries. */
  get state(): TerraStateView | null {
    return (this.room?.state as unknown as TerraStateView | undefined) ?? null;
  }
  get me(): LegendState | undefined {
    return this.welcome ? this.state?.legends.get(this.welcome.playerId) : undefined;
  }
  get online() {
    return this.status.kind === "online" && this.room !== null;
  }

  /** Opens the run: pays the Portal Gate fee on the server. Call `ready()` once the floor has loaded. */
  async connect() {
    if (!GAME_SERVER_URL || this.closed) return;
    this.setStatus({ kind: "connecting", slow: false });
    const slowTimer = setTimeout(() => {
      if (this.status.kind === "connecting") this.setStatus({ kind: "connecting", slow: true });
    }, 5000);
    try {
      const { Client } = await import("@colyseus/sdk");
      const client = new Client(GAME_SERVER_URL);
      client.auth.token = await this.user.getIdToken();
      const room = await this.openRoom(client);
      if (this.closed) {
        void room.leave();
        return;
      }
      this.room = room;
      room.onMessage(DUNGEON_MESSAGES.fx, (events: CombatEvent[]) => this.fxListeners.forEach((fn) => fn(events)));
      // The sky the server owns: its clock and this zone's weather.
      room.onMessage(SKY_MESSAGES.state, (m: SkyState) => applySkyState(m));
      room.onMessage(DUNGEON_MESSAGES.cooldown, (m: CooldownMessage) => this.readyAt.set(m.id, performance.now() + m.seconds * 1000));
      room.onMessage(DUNGEON_MESSAGES.snap, (m: SnapMessage) => {
        this.lastSent = null;
        this.prevMove = null;
        this.onTeleport?.(m);
      });
      room.onMessage(DUNGEON_MESSAGES.sentHome, (m: SentHomeMessage) => this.onSentHome?.(m));
      room.onMessage(DUNGEON_MESSAGES.revivalOffer, (m: RevivalOffer) => this.onRevivalOffer?.(m));
      room.onMessage(WILDS_MESSAGES.duelOffer, (o: DuelOffer) => this.onDuelOffer?.(o));
      room.onMessage(WILDS_MESSAGES.duelState, (d: DuelState) => this.onDuelState?.(d));
      room.onMessage(GROWTH_MESSAGES.progress, (m: ProgressMessage) => {
        if (this.welcome) this.welcome = { ...this.welcome, progress: m.progress, inventory: m.progress.inventory };
        this.onGrowth?.(m);
      });
      this.attachRoom(room);
      this.social.attach(room);
      room.onDrop(() => this.setStatus({ kind: "reconnecting" }));
      room.onReconnect(() => this.setStatus({ kind: "online" }));
      room.onLeave((_code, reason) => {
        this.room = null;
        this.social.detach();
        disconnectControlPrefs(this.saveControlsFn);
        if (this.closed) return;
        this.setStatus(this.endedStatus(reason));
      });
      this.setStatus({ kind: "online" });
      this.emit();
    } catch (e) {
      if (this.closed) return;
      const message = e instanceof Error ? e.message : String(e);
      console.warn("Terra server:", message);
      this.setStatus({ kind: "error", message: this.friendly(message) });
    } finally {
      clearTimeout(slowTimer);
    }
  }

  /** Opens the room: a new solo run, or a party run's room. */
  protected openRoom(client: import("@colyseus/sdk").Client): Promise<Room> {
    return this.runRoomId
      ? client.joinById(this.runRoomId, { start: this.start } satisfies TerraJoinOptions)
      : client.create(TERRA_ROOM, { start: this.start } satisfies TerraJoinOptions);
  }

  /** More messages to listen for (the wilds add their own). */
  protected attachRoom(_room: Room) {}

  /** What the page says when the room is gone. */
  protected endedStatus(reason: string | undefined): TerraStatus {
    const party = this.welcome?.party ?? false;
    const keeps = party || this.welcome?.shared === true;
    return {
      kind: "ended",
      reason: reason?.includes("another tab")
        ? reason
        : keeps
          ? `The connection to Terra was lost. ${party ? "Your party keeps" : "The floor keeps"} your place for ${REJOIN_SECONDS} seconds: rejoin to carry on.`
          : "The connection to Terra was lost. Your run's uncollected Nexium is forfeit.",
      rejoin: keeps && !reason?.includes("another tab"),
    };
  }

  /** Says hello: the fight starts once the client has the floor on screen. */
  async ready(): Promise<DungeonWelcome | null> {
    if (!this.room) return null;
    if (this.welcome) return this.welcome;
    this.welcome = (await this.room.request(DUNGEON_MESSAGES.hello)) as DungeonWelcome | null;
    if (this.welcome) {
      this.social.seed(this.welcome.recentChat ?? []);
      // The account's controls (the newer of it and this browser's copy wins).
      connectControlPrefs(this.saveControlsFn, this.welcome.controls ?? null);
    }
    this.emit();
    return this.welcome;
  }

  protected friendly(message: string): string {
    return friendlyError(message);
  }

  close() {
    this.closed = true;
    disconnectControlPrefs(this.saveControlsFn);
    void this.room?.leave();
    this.room = null;
  }

  sendMove(m: MoveMessage) {
    if (!this.online || !this.welcome) return;
    const now = performance.now();
    const last = this.lastSent;
    const stateChanged = !last || last.gait !== m.gait || last.air !== m.air || Boolean(last.crouch) !== Boolean(m.crouch);
    const changed =
      stateChanged ||
      Math.abs(last.x - m.x) > 0.02 ||
      Math.abs(last.z - m.z) > 0.02 ||
      Math.abs(last.y - m.y) > 0.02 ||
      Math.abs(last.rotY - m.rotY) > 0.05;
    // A little faster than the hub: dodging needs the server to know where you are.
    const rate = (m.air ? MOVE_SEND_RATE_AIR : MOVE_SEND_RATE) * 1.5;
    const minGap = stateChanged ? 40 : 1000 / rate;
    if (!changed || now - this.lastSentAt < minGap) {
      // Rounding a corner between sends: send the corner now, so the server sees the path taken (moveSend.ts).
      const corner = changed && now - this.lastSentAt >= CORNER_GAP_MS ? cornerToSend(last, this.prevMove, m) : null;
      this.prevMove = { ...m };
      if (!corner) return;
      this.lastSent = { ...corner };
      this.lastSentAt = now;
      this.room!.send(DUNGEON_MESSAGES.move, corner);
      return;
    }
    this.prevMove = { ...m };
    this.lastSent = { ...m };
    this.lastSentAt = now;
    this.room!.send(DUNGEON_MESSAGES.move, m);
  }

  isReady(id: string) {
    return (this.readyAt.get(id) ?? 0) <= performance.now();
  }

  /** Basic attack (the server decides if it hits). */
  attack(aim: number) {
    if (!this.online) return;
    this.room!.send(DUNGEON_MESSAGES.attack, getSettings().autoAim ? { aim, assist: true } : { aim });
  }

  /** Begin and release a Mage chant; duration and charge are timed on the server. */
  beginChant(skillId: string, aim: number, dist?: number): Promise<SkillResponse> {
    const assist = getSettings().autoAim ? { assist: true } : {};
    return this.ask(DUNGEON_MESSAGES.skill, { skillId, aim, ...(dist === undefined ? {} : { dist }), phase: "begin", ...assist });
  }
  releaseChant(skillId: string, aim: number): Promise<SkillResponse> {
    return this.ask(DUNGEON_MESSAGES.skill, { skillId, aim, phase: "release" });
  }

  /** A skill, aimed; `dist` places area spells (Inferno, Blizzard…) that far ahead. */
  async skill(skillId: string, aim: number, dist?: number): Promise<SkillResponse> {
    const assist = getSettings().autoAim ? { assist: true } : {};
    return this.ask(DUNGEON_MESSAGES.skill, dist === undefined ? { skillId, aim, ...assist } : { skillId, aim, dist, ...assist });
  }
  /** Saves the skill bar's arrangement (mid-run too). */
  async saveSkillBar(bar: string[]): Promise<HubResponse> {
    return this.ask<HubResponse>(GROWTH_MESSAGES.skillBar, { bar, requestId: newRequestId() } satisfies SkillBarRequest);
  }
  /** Challenges a Legend here (their name or its start) to a duel. */
  duelChallenge(name: string) {
    return this.ask<SocialResponse>(WILDS_MESSAGES.duelChallenge, { name });
  }
  duelReply(id: string, accept: boolean) {
    return this.ask<SocialResponse>(WILDS_MESSAGES.duelReply, { id, accept });
  }
  duelYield() {
    return this.ask<SocialResponse>(WILDS_MESSAGES.duelYield, {});
  }
  async potion(itemId: string): Promise<PotionResponse> {
    return this.ask(DUNGEON_MESSAGES.potion, { itemId });
  }
  async descend(): Promise<DescendResponse> {
    return this.ask(DUNGEON_MESSAGES.descend, {});
  }
  async leave(): Promise<LeaveResponse> {
    return this.ask(DUNGEON_MESSAGES.leave, {});
  }
  /** Place stat points mid-run (the fight picks them up at once). */
  async allocate(points: Partial<Record<StatId, number>>): Promise<HubResponse> {
    return this.ask<HubResponse>(GROWTH_MESSAGES.allocate, { points, requestId: newRequestId() } satisfies AllocateRequest);
  }
  setPanel(state: PanelState) {
    if (this.online) this.room!.send(GROWTH_MESSAGES.panel, { state });
  }
  /** An emote (quick ones any time; sitting or lying down once the floor is clear). */
  async emote(emote: EmoteId): Promise<EmoteResponse> {
    return this.ask<EmoteResponse>(DUNGEON_MESSAGES.emote, { emote });
  }
  /** Use the Revival Charm: the server charges the bank and gets the Legend back up. */
  async revive(): Promise<ReviveResponse> {
    return this.ask<ReviveResponse>(DUNGEON_MESSAGES.revive, {});
  }
  /** No Revival Charm: go home as soon as the run allows. */
  declineRevive() {
    if (this.online) this.room!.send(DUNGEON_MESSAGES.decline);
  }
  /** A dodge roll: the server makes the Legend untouchable for a moment and starts the cooldown. */
  dodge(dir: number, kind: DodgeKind) {
    if (this.online) this.room!.send(DUNGEON_MESSAGES.dodge, { dir, kind });
  }
  private saveControlsFn = async (prefs: ControlPrefs): Promise<SaveControlsResponse> =>
    this.ask<SaveControlsResponse>(CONTROLS_MESSAGES.save, { prefs });
  async peek(id: string): Promise<PeekResponse> {
    return this.ask<PeekResponse>(GROWTH_MESSAGES.peek, { id });
  }

  protected async ask<T extends { ok: boolean }>(type: string, payload: unknown): Promise<T | { ok: false; error: string }> {
    if (!this.room || !this.online) return { ok: false, error: "Not connected to Terra." };
    try {
      return (await this.room.request(type, payload)) as T;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "The server didn't answer." };
    }
  }
}

function friendlyError(message: string): string {
  if (/another floor|start on that floor/i.test(message)) return "You can't start on that floor yet.";
  if (/No Legend/i.test(message)) return "The server couldn't find your Legend yet.";
  if (/Confirm your age/i.test(message)) return "Confirm your age to play: reload the page.";
  if (/\b50[234]\b|Bad Gateway|Service Unavailable|Gateway Timeout|timed? ?out/i.test(message)) return "The game server is waking up. Try again in a moment.";
  if (/fetch|network|ECONN|Failed/i.test(message)) return "Can't reach the game server.";
  return message;
}
