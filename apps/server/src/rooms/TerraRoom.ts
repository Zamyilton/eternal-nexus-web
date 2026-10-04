// Terra dungeon room: one floor-by-floor run of the Architect's dungeon.
//
// - Each run is its own room. Today that's one Legend (the one who opened
//   it); the room keeps an allow-list of members so Phase 4 parties can join
//   the same run, and the fight itself (dungeon/sim.ts) already handles
//   several Legends.
// - The server decides everything that matters: hits, damage, deaths, drops,
//   floor clears, banking and the checkpoint. Clients send where they are and
//   which attack, skill or potion they used.
// - Canon: dying forfeits the run's uncollected rewards. They are banked when
//   the Legend leaves through the exit (floor cleared) or arrives on a
//   checkpoint floor (every 10th), which is also saved as their checkpoint.
// - Floors 1–100: a boss guards every tenth floor up to 90; floor 100 is the
//   Architect's sealed door (canon), which never opens here.
// - Getting here costs the Portal Gate fee (waived if the Legend can't pay).

import { CloseCode, Room, type AuthContext, type Client } from "@colyseus/core";
import { schema, t, type SchemaType } from "@colyseus/schema";
import {
  BUILT_FLOORS,
  DUNGEON_MESSAGES,
  ITEMS,
  PLAYER_COMBAT,
  PORTAL_FEE_TERRA,
  RECONNECT_SECONDS,
  allowedStartFloors,
  atExit,
  effectiveStats,
  maxVitals,
  type AttackMessage,
  type CombatEvent,
  type CooldownMessage,
  type DescendResponse,
  type DungeonWelcome,
  type LeaveResponse,
  type MoveMessage,
  type PotionRequest,
  type PotionResponse,
  type ProgressDoc,
  type SkillMessage,
  type SkillResponse,
  type SnapMessage,
  type TerraJoinOptions,
} from "@eternal-nexus/shared";
import { bankRun, chargePortal, consumePotion, readOnly } from "../economy/rules";
import { checkMove, newMoveTracker, resetMoveTracker, type MoveTracker } from "../movement";
import { getServices, type LegendIdentity } from "../services";
import { DungeonSim, type SimPlayer } from "../dungeon/sim";

/* ---------- State seen by clients ---------- */

export const DungeonLegend = schema(
  {
    name: t.string(),
    classId: t.string(),
    appearance: t.string(),
    x: t.float32(),
    z: t.float32(),
    y: t.float32(),
    rotY: t.float32(),
    gait: t.uint8(),
    air: t.boolean(),
    hp: t.float32(),
    maxHp: t.float32(),
    mana: t.float32(),
    maxMana: t.float32(),
    alive: t.boolean(),
    /** Nexium earned this run, not yet banked. */
    uncollected: t.uint32(),
    guarding: t.boolean(),
    warded: t.boolean(),
  },
  "DungeonLegend",
);
export type DungeonLegend = SchemaType<typeof DungeonLegend>;

export const DungeonMonster = schema(
  {
    kind: t.string(),
    x: t.float32(),
    z: t.float32(),
    y: t.float32(),
    rotY: t.float32(),
    hp: t.float32(),
    maxHp: t.float32(),
    anim: t.string(),
    rooted: t.boolean(),
    /** Can't be hurt right now (a boss behind its phylacteries' ward). */
    shielded: t.boolean(),
  },
  "DungeonMonster",
);
export type DungeonMonster = SchemaType<typeof DungeonMonster>;

export const DungeonShot = schema(
  {
    kind: t.string(),
    hostile: t.boolean(),
    x: t.float32(),
    z: t.float32(),
    vx: t.float32(),
    vz: t.float32(),
    radius: t.float32(),
  },
  "DungeonShot",
);
export type DungeonShot = SchemaType<typeof DungeonShot>;

/** A telegraph (where an enemy attack is about to land) or a lasting hazard (sim.ts SimMark). */
export const DungeonMark = schema(
  {
    /** circle | line | cone | ring | safe | room */
    shape: t.string(),
    x: t.float32(),
    z: t.float32(),
    r: t.float32(),
    len: t.float32(),
    width: t.float32(),
    angle: t.float32(),
    duration: t.float32(),
    left: t.float32(),
    heavy: t.boolean(),
    arc: t.float32(),
    inner: t.float32(),
    hazard: t.boolean(),
  },
  "DungeonMark",
);
export type DungeonMark = SchemaType<typeof DungeonMark>;

export const DungeonTrap = schema({ x: t.float32(), z: t.float32(), r: t.float32() }, "DungeonTrap");
export type DungeonTrap = SchemaType<typeof DungeonTrap>;

export const DungeonChest = schema({ x: t.float32(), z: t.float32(), gold: t.boolean(), opened: t.boolean() }, "DungeonChest");
export type DungeonChest = SchemaType<typeof DungeonChest>;

export const TerraState = schema(
  {
    floor: t.uint8(),
    /** "intro" | "fight" | "cleared" | "sealed" (floor 100) */
    phase: t.string(),
    wave: t.uint8(),
    waves: t.uint8(),
    exitOpen: t.boolean(),
    bossId: t.string(),
    legends: t.map(DungeonLegend),
    monsters: t.map(DungeonMonster),
    shots: t.map(DungeonShot),
    marks: t.map(DungeonMark),
    traps: t.map(DungeonTrap),
    chests: t.map(DungeonChest),
  },
  "TerraState",
);
export type TerraState = SchemaType<typeof TerraState>;

/* ---------- Server-side bookkeeping ---------- */

interface AuthData {
  uid: string;
  legend: LegendIdentity;
  progress: ProgressDoc;
  start: number;
}

interface Session {
  uid: string;
  /** The Legend's id inside the fight (stable across reconnects). */
  playerId: string;
  move: MoveTracker;
  lastSnapAt: number;
  potionReadyAt: number;
  /** One database request at a time per Legend. */
  busy: boolean;
  /** Banked and on the way out: leaving now forfeits nothing. */
  done: boolean;
  /** The client has loaded the floor and said hello. */
  ready: boolean;
  welcome: DungeonWelcome;
}

const TICK_HZ = 30;
const SERVER_WALK_RADIUS = PLAYER_COMBAT.radius - 0.15;

/** Which run each Legend is in, so a second tab ends the first run. */
const activeRuns = new Map<string, TerraRoom>();

export class TerraRoom extends Room<{ state: TerraState }> {
  override maxClients = 5;
  override maxMessagesPerSecond = 60;
  override state = new TerraState();
  /** Legends allowed in this run (the opener; Phase 4 adds their party). */
  readonly members = new Set<string>();
  private sessions = new Map<string, Session>();
  private sim!: DungeonSim;
  private runId = "";

  override onCreate(options: TerraJoinOptions) {
    this.runId = `${Date.now().toString(36)}-${this.roomId}`;
    this.sim = new DungeonSim(
      {
        onCheckpoint: (floor) => void this.checkpoint(floor),
        onCooldown: (playerId, id, seconds) => this.sendTo(playerId, DUNGEON_MESSAGES.cooldown, { id, seconds } satisfies CooldownMessage),
      },
      Math.floor(Math.random() * 2 ** 31),
    );
    this.sim.startFloor(validStart(options?.start) ?? 1);
    this.mirror();

    // "hello" also says the client has loaded the floor: the fight waits for it.
    this.onMessage(DUNGEON_MESSAGES.hello, (client) => {
      const s = this.sessions.get(client.sessionId);
      if (!s) return null;
      s.ready = true;
      return s.welcome;
    });
    this.onMessage(DUNGEON_MESSAGES.move, (client, m: MoveMessage) => this.handleMove(client, m));
    this.onMessage(DUNGEON_MESSAGES.attack, (client, m: AttackMessage) => {
      const s = this.sessions.get(client.sessionId);
      if (s && typeof m?.aim === "number") this.sim.attack(s.playerId, m.aim);
    });
    this.onMessage(DUNGEON_MESSAGES.skill, (client, m: SkillMessage): SkillResponse => {
      const s = this.sessions.get(client.sessionId);
      if (!s || typeof m?.skillId !== "string" || typeof m.aim !== "number") return { ok: false, error: "Bad request." };
      const error = this.sim.skill(s.playerId, m.skillId, m.aim);
      return error ? { ok: false, error } : { ok: true };
    });
    this.onMessage(DUNGEON_MESSAGES.potion, (client, m: PotionRequest) => this.handlePotion(client, m));
    this.onMessage(DUNGEON_MESSAGES.descend, (client) => this.handleDescend(client));
    this.onMessage(DUNGEON_MESSAGES.leave, (client) => this.handleLeave(client));

    this.setSimulationInterval((ms) => this.tick(Math.min(ms, 100) / 1000), 1000 / TICK_HZ);
  }

  override async onAuth(_client: Client, options: TerraJoinOptions, context: AuthContext): Promise<AuthData> {
    if (!context.token) throw new Error("Missing auth token");
    const { verifyToken, store } = getServices();
    const { uid, adult } = await verifyToken(context.token);
    // 18+ only: accounts that haven't confirmed their age can't play.
    if (!adult) throw new Error("Confirm your age first");
    if (this.members.size > 0 && !this.members.has(uid)) throw new Error("This run belongs to another Legend.");
    const legend = await store.loadLegend(uid);
    if (!legend) throw new Error("No Legend for this account yet");
    const { progress } = await store.mutate(uid, null, readOnly);
    const start = validStart(options?.start);
    if (!start || !allowedStartFloors(progress.checkpointFloor).includes(start)) throw new Error("You can't start on that floor.");
    if (start !== this.sim.floor) throw new Error("This run started on another floor.");
    return { uid, legend, progress, start };
  }

  override async onJoin(client: Client, _options: unknown, auth: AuthData) {
    // One run per Legend: a run in another tab ends (and forfeits) the older one.
    const other = activeRuns.get(auth.uid);
    if (other && other !== this) other.endRunFor(auth.uid, "You entered Terra from another tab.");
    activeRuns.set(auth.uid, this);
    this.members.add(auth.uid);
    // Phase 3a: runs are solo. Nobody else can join this room (Phase 4 unlocks it for the party).
    await this.lock();

    // The Portal Gate fee, once per run (waived if the Legend can't pay).
    let portalFee = 0;
    let progress = auth.progress;
    const paid = await getServices().store.mutate(auth.uid, `portal-${this.runId}`, (p) => {
      const out = chargePortal(p, "aetheria-terra", PORTAL_FEE_TERRA);
      portalFee = out.charged ?? 0;
      return out;
    });
    progress = paid.progress;

    const stats = effectiveStats(progress.stats, progress.equipped);
    const vitals = maxVitals(stats);
    const playerId = `L-${client.sessionId}`;
    this.sim.addPlayer({
      id: playerId,
      name: auth.legend.name,
      classId: auth.legend.classId,
      appearance: auth.legend.appearance,
      stats,
      skills: new Set(progress.skills),
      hp: vitals.hp,
      maxHp: vitals.hp,
      mana: vitals.mana,
      maxMana: vitals.mana,
    });
    const legend = new DungeonLegend();
    legend.name = auth.legend.name;
    legend.classId = auth.legend.classId;
    legend.appearance = JSON.stringify(auth.legend.appearance);
    this.state.legends.set(playerId, legend);
    this.sessions.set(client.sessionId, {
      uid: auth.uid,
      playerId,
      move: newMoveTracker(),
      lastSnapAt: 0,
      potionReadyAt: 0,
      busy: false,
      done: false,
      ready: false,
      welcome: {
        runId: this.runId,
        startFloor: auth.start,
        portalFee,
        skills: progress.skills,
        inventory: progress.inventory,
        progress,
        playerId,
      },
    });
    this.mirror();
  }

  override onDrop(client: Client) {
    // A dropped connection gets a short grace period; the fight goes on meanwhile.
    this.allowReconnection(client, RECONNECT_SECONDS);
  }

  override onReconnect(client: Client) {
    const s = this.sessions.get(client.sessionId);
    const p = s && this.sim.players.get(s.playerId);
    if (s && p) {
      resetMoveTracker(s.move);
      client.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
    }
  }

  override onLeave(client: Client) {
    const s = this.sessions.get(client.sessionId);
    if (!s) return;
    // Leaving without banking (closing the tab, losing the connection for good) forfeits the run's rewards.
    this.sessions.delete(client.sessionId);
    this.sim.removePlayer(s.playerId);
    this.state.legends.delete(s.playerId);
    if (activeRuns.get(s.uid) === this) activeRuns.delete(s.uid);
  }

  override onDispose() {
    for (const [uid, room] of activeRuns) if (room === this) activeRuns.delete(uid);
  }

  /** Ends this Legend's part in the run (another tab took over). */
  endRunFor(uid: string, reason: string) {
    for (const [sessionId, s] of this.sessions) {
      if (s.uid === uid) this.clients.getById(sessionId)?.leave(CloseCode.CONSENTED, reason);
    }
  }

  /* ---------- Tick ---------- */

  private tick(dt: number) {
    // Nothing moves until someone has the floor loaded (phones can take a few seconds).
    if (![...this.sessions.values()].some((s) => s.ready)) return;
    this.sim.step(dt);
    const events = this.sim.drainEvents();
    if (events.length) this.broadcast(DUNGEON_MESSAGES.fx, events satisfies CombatEvent[]);
    this.mirror();
  }

  /** Copies the fight into the shared state (only what changed is sent). */
  private mirror() {
    const sim = this.sim;
    const st = this.state;
    st.floor = sim.floor;
    st.phase = sim.phase;
    st.wave = sim.wave;
    st.waves = sim.plan.waves.length;
    st.exitOpen = sim.exitOpen;
    st.bossId = sim.bossId ?? "";

    for (const p of sim.players.values()) {
      const l = st.legends.get(p.id);
      if (!l) continue;
      l.x = p.x;
      l.z = p.z;
      l.y = p.y;
      l.rotY = p.rotY;
      l.gait = p.gait;
      l.air = p.air;
      l.hp = Math.ceil(p.hp);
      l.maxHp = p.maxHp;
      l.mana = Math.floor(p.mana);
      l.maxMana = p.maxMana;
      l.alive = p.alive;
      l.uncollected = p.uncollected;
      l.guarding = sim.time < p.guardUntil;
      l.warded = sim.time < p.wardUntil && p.wardLeft > 0;
    }

    sync(st.monsters, sim.monsters, DungeonMonster, (o, m) => {
      o.kind = m.kind;
      o.x = m.x;
      o.z = m.z;
      o.y = m.y;
      o.rotY = m.rotY;
      o.hp = Math.max(0, Math.ceil(m.hp));
      o.maxHp = m.maxHp;
      o.anim = m.anim;
      o.rooted = sim.time < m.rootedUntil;
      o.shielded = m.shielded;
    });
    sync(st.shots, sim.shots, DungeonShot, (o, s) => {
      o.kind = s.kind;
      o.hostile = s.from === "monster";
      o.x = s.x;
      o.z = s.z;
      o.vx = s.vx;
      o.vz = s.vz;
      o.radius = s.radius;
    });
    sync(st.marks, sim.marks, DungeonMark, (o, k) => {
      o.shape = k.shape;
      o.x = k.x;
      o.z = k.z;
      o.r = k.r;
      o.len = k.len;
      o.width = k.width;
      o.angle = k.angle;
      o.duration = k.duration;
      o.left = Math.max(0, k.left);
      o.heavy = k.heavy;
      o.arc = k.arc;
      o.inner = k.inner;
      o.hazard = k.hazard;
    });
    sync(st.traps, sim.traps, DungeonTrap, (o, tr) => {
      o.x = tr.x;
      o.z = tr.z;
      o.r = tr.r;
    });
    sync(st.chests, sim.chests, DungeonChest, (o, c) => {
      o.x = c.x;
      o.z = c.z;
      o.gold = c.gold;
      o.opened = c.opened;
    });
  }

  /* ---------- Requests ---------- */

  private player(client: Client): { s: Session; p: SimPlayer } | null {
    const s = this.sessions.get(client.sessionId);
    const p = s && this.sim.players.get(s.playerId);
    return s && p ? { s, p } : null;
  }

  private handleMove(client: Client, m: MoveMessage) {
    const me = this.player(client);
    if (!me || !me.p.alive) return;
    const { s, p } = me;
    const now = Date.now();
    const verdict = checkMove(s.move, p, m, (x, z) => this.sim.walkable(x, z, SERVER_WALK_RADIUS), now);
    if (!verdict.ok) {
      p.y = 0;
      p.air = false;
      if (now - s.lastSnapAt > 500) {
        s.lastSnapAt = now;
        client.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
      }
      return;
    }
    p.x = m.x;
    p.z = m.z;
    p.y = verdict.y;
    p.rotY = m.rotY;
    p.gait = verdict.gait;
    p.air = verdict.air;
  }

  private async handlePotion(client: Client, m: PotionRequest): Promise<PotionResponse> {
    const me = this.player(client);
    if (!me || !me.p.alive) return { ok: false, error: "Can't drink now." };
    const { s } = me;
    const item = typeof m?.itemId === "string" ? ITEMS[m.itemId] : undefined;
    if (item?.kind !== "potion") return { ok: false, error: "That isn't a potion." };
    if (Date.now() < s.potionReadyAt) return { ok: false, error: "Wait a moment between potions." };
    if (s.busy) return { ok: false, error: "Still drinking." };
    s.busy = true;
    try {
      const out = await getServices().store.mutate(s.uid, null, (p) => consumePotion(p, item.id));
      if (!out.ok) return { ok: false, error: out.error };
      s.potionReadyAt = Date.now() + PLAYER_COMBAT.potionCooldown * 1000;
      this.sim.heal(s.playerId, item.restores.hp ?? 0, item.restores.mana ?? 0);
      this.sendTo(s.playerId, DUNGEON_MESSAGES.cooldown, { id: "potion", seconds: PLAYER_COMBAT.potionCooldown } satisfies CooldownMessage);
      return { ok: true, inventory: out.progress.inventory };
    } catch (e) {
      console.error("potion failed", e);
      return { ok: false, error: "The server couldn't save that. Try again." };
    } finally {
      s.busy = false;
    }
  }

  private handleDescend(client: Client): DescendResponse {
    const me = this.player(client);
    if (!me || !me.p.alive) return { ok: false, error: "Can't go down now." };
    if (this.sim.phase === "sealed") return { ok: false, error: "The door is sealed." };
    if (!this.sim.canDescend()) return { ok: false, error: "Clear the floor first." };
    if (this.sim.floor >= BUILT_FLOORS) return { ok: false, error: "The way down isn't open yet." };
    if (!atExit(this.sim.arena, me.p.x, me.p.z)) return { ok: false, error: "Walk to the open doorway." };
    this.sim.startFloor(this.sim.floor + 1);
    // Everyone arrives at the new floor's entrance.
    for (const [sessionId, s] of this.sessions) {
      const p = this.sim.players.get(s.playerId);
      resetMoveTracker(s.move);
      if (p) this.clients.getById(sessionId)?.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
    }
    this.mirror();
    return { ok: true };
  }

  private async handleLeave(client: Client): Promise<LeaveResponse> {
    const me = this.player(client);
    if (!me) return { ok: false, error: "Not in Terra." };
    const { s, p } = me;
    if (p.alive && !this.sim.canLeave()) return { ok: false, error: "You can't leave mid-fight. Clear the floor first." };
    if (s.busy) return { ok: false, error: "Still working on your last request." };
    s.busy = true;
    const amount = this.sim.takeUncollected(s.playerId);
    try {
      const out = await getServices().store.mutate(s.uid, `run-${this.runId}-leave-${s.playerId}`, (cur) =>
        bankRun(cur, this.runId, amount),
      );
      if (!out.ok) {
        p.uncollected += amount;
        return { ok: false, error: out.error };
      }
      s.done = true;
      return { ok: true, banked: amount, progress: out.progress };
    } catch (e) {
      p.uncollected += amount;
      console.error("bank failed", e);
      return { ok: false, error: "The server couldn't bank your Nexium. Try again." };
    } finally {
      s.busy = false;
    }
  }

  /** Arrived on a checkpoint floor: bank everyone's run and save the floor. */
  private async checkpoint(floor: number) {
    for (const s of this.sessions.values()) {
      const p = this.sim.players.get(s.playerId);
      if (!p?.alive) continue;
      const amount = this.sim.takeUncollected(s.playerId);
      try {
        const out = await getServices().store.mutate(s.uid, `run-${this.runId}-cp${floor}-${s.playerId}`, (cur) =>
          bankRun(cur, this.runId, amount, floor),
        );
        if (!out.ok) throw new Error(out.error);
        this.sim.emit({ t: "banked", id: s.playerId, amount, checkpoint: floor });
      } catch (e) {
        // Not saved: the Nexium stays with the run (still at risk) rather than vanishing.
        p.uncollected += amount;
        console.error("checkpoint bank failed", e);
      }
    }
  }

  private sendTo(playerId: string, type: string, message: unknown) {
    for (const [sessionId, s] of this.sessions) {
      if (s.playerId === playerId) this.clients.getById(sessionId)?.send(type, message);
    }
  }
}

function validStart(n: unknown): number | null {
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= BUILT_FLOORS ? n : null;
}

/** Keeps a schema map in step with a sim map: adds, updates and removes entries. */
function sync<S, O extends object>(
  target: { get(k: string): O | undefined; set(k: string, v: O): unknown; delete(k: string): unknown; keys(): IterableIterator<string> },
  source: Map<string, S>,
  Ctor: new () => O,
  copy: (o: O, s: S) => void,
) {
  for (const key of [...target.keys()]) if (!source.has(key)) target.delete(key);
  for (const [key, s] of source) {
    let o = target.get(key);
    const fresh = !o;
    o ??= new Ctor();
    copy(o, s);
    if (fresh) target.set(key, o);
  }
}
