// A duel bubble in the capital (shared duel/bubble.ts; pvp/bubbles.ts). The
// capital has no fighting, so when a duel there is accepted the Nexus forms a
// bubble where the two stood: this room, a ring of clear ground at that spot
// in the ring's own coordinates (its middle is 0, 0; the client draws the
// capital around it, as for a rank trial). Only the two it was opened for
// get in, each with a single-use ticket.
//
// Canon "Duels": no karma, no bounty, no loot, nothing lost. The blow that
// would fell one leaves them on 1 HP and the other wins; yielding, leaving,
// or the clock running out end it too (pvp/duels.ts). Nothing here is saved
// except the potions drunk; HP and mana in the bubble are the bubble's own.

import { Room, type AuthContext, type Client } from "@colyseus/core";
import {
  DODGE,
  mageChantMs,
  DUNGEON_MESSAGES,
  ITEMS,
  PLAYER_COMBAT,
  RECONNECT_SECONDS,
  SKY_MESSAGES,
  WILDS_MESSAGES,
  buildOf,
  floorPlan,
  gearLookOf,
  isDodgeKind,
  maxVitals,
  pathTitle,
  ringArena,
  type AttackMessage,
  type CombatEvent,
  type CooldownMessage,
  type DodgeMessage,
  type DuelJoinOptions,
  type DuelRing,
  type DuelWelcome,
  type DungeonWelcome,
  type MoveMessage,
  type PotionRequest,
  type PotionResponse,
  type ProgressDoc,
  type SkillMessage,
  type SkillResponse,
  type SnapMessage,
  type SocialResponse,
} from "@eternal-nexus/shared";
import { consumePotion } from "../economy/rules";
import { allowBurst, checkMove, newMoveTracker, resetMoveTracker, type MoveTracker } from "../movement";
import { getServices, type LegendIdentity } from "../services";
import { sky } from "../world/sky";
import { DungeonSim, legendFx, type SimHooks } from "../dungeon/sim";
import { Duels } from "../pvp/duels";
import { BUBBLE_JOIN_MS, bubbleById, closeBubble, type Bubble } from "../pvp/bubbles";
import { socialHub } from "../social/hub";
import { DungeonLegend, TerraState, sync, DungeonShot, DungeonField, DungeonWall, DungeonTurret, DungeonTrap } from "./TerraRoom";

const TICK_HZ = 30;
const SERVER_WALK_RADIUS = PLAYER_COMBAT.radius - 0.15;
/** After the duel, the room waits this long for the clients to read the result, ms. */
const LINGER_MS = 6_000;

/** The fight inside a bubble: no monsters, no floors, a round ring. */
export class DuelSim extends DungeonSim {
  constructor(
    readonly ring: DuelRing,
    hooks: SimHooks,
    seed?: number,
  ) {
    super(hooks, seed);
    this.floors = false;
    this.floor = 1;
    this.plan = floorPlan(1);
    this.arena = ringArena(ring.r);
    this.phase = "fight";
  }

  override walkable(x: number, z: number, radius = PLAYER_COMBAT.radius - 0.15) {
    return Math.hypot(x, z) <= this.ring.r - radius;
  }
}

interface AuthData {
  uid: string;
  token: string;
  legend: LegendIdentity;
  progress: ProgressDoc;
}

interface Session {
  uid: string;
  name: string;
  playerId: string;
  move: MoveTracker;
  lastSnapAt: number;
  potionReadyAt: number;
  busy: boolean;
  ready: boolean;
  welcome: DungeonWelcome;
}

export class DuelRoom extends Room<{ state: TerraState }> {
  override maxClients = 2;
  // The room closes itself (finish): a refused join on the still-empty bubble mustn't dispose it before the two arrive.
  override autoDispose = false;
  override maxMessagesPerSecond = 60;
  override state = new TerraState();
  private bubble!: Bubble;
  private sim!: DuelSim;
  private duels!: Duels;
  private sessions = new Map<string, Session>();
  private disintegrationChants = new Map<string, {
    session: string; skillId: "disintegration"; since: number; duration: number;
    x: number; z: number; aim: number; dist?: number; assist: boolean; released: boolean;
  }>();

  /** Accounts who have been in (a rejoin keeps their body). */
  private bodies = new Map<string, string>();
  private begun = false;
  private over = false;

  override onCreate(options: { bubbleId?: string }) {
    const bubble = bubbleById(options?.bubbleId);
    // Only a bubble the capital opened (clients can't make one up).
    if (!bubble) throw new Error("No such duel.");
    this.bubble = bubble;
    this.sim = new DuelSim(
      bubble.ring,
      {
        onCooldown: (playerId, id, seconds) => this.sendToBody(playerId, DUNGEON_MESSAGES.cooldown, { id, seconds } satisfies CooldownMessage),
        onMoved: (p) => {
          for (const [sid, x] of this.sessions) {
            if (x.playerId !== p.id) continue;
            resetMoveTracker(x.move);
            this.clients.getById(sid)?.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
          }
        },
        onPushed: (p, distance) => {
          for (const x of this.sessions.values()) if (x.playerId === p.id) allowBurst(x.move, distance, 900);
        },
        pvp: (a, b) => {
          const ua = this.uidOfBody(a.id);
          const ub = this.uidOfBody(b.id);
          return ua && ub ? this.duels.between(ua, ub) : null;
        },
        spare: (p, attacker) => {
          const uv = this.uidOfBody(p.id);
          const ua = this.uidOfBody(attacker.id);
          return Boolean(uv && ua && this.duels.spare(uv, ua));
        },
      },
      Math.floor(Math.random() * 2 ** 31),
    );
    this.duels = new Duels({
      body: (uid) => {
        const id = this.bodies.get(uid);
        const p = id ? this.sim.players.get(id) : undefined;
        const here = [...this.sessions.values()].some((x) => x.uid === uid);
        return p && here && p.alive ? { id: p.id, x: p.x, z: p.z, alive: p.alive } : null;
      },
      name: (uid) => (uid === this.bubble.a.uid ? this.bubble.a.name : uid === this.bubble.b.uid ? this.bubble.b.name : socialHub().displayName(uid)),
      send: (uid, type, message) => {
        for (const [sid, x] of this.sessions) if (x.uid === uid) this.clients.getById(sid)?.send(type, message);
      },
      // The capital's chat carries the result (the duellists see it there when they get back).
      announce: () => {},
      now: () => Date.now(),
      onEnd: () => this.finish(),
    });

    this.onMessage(DUNGEON_MESSAGES.hello, (client) => {
      const s = this.sessions.get(client.sessionId);
      if (!s) return null;
      s.ready = true;
      client.send(SKY_MESSAGES.state, sky().state("aetheria"));
      this.maybeBegin();
      return s.welcome;
    });
    this.onMessage(WILDS_MESSAGES.duelState, (client): DuelWelcome | null => (this.sessions.has(client.sessionId) ? this.duelWelcome(client) : null));
    this.onMessage(DUNGEON_MESSAGES.move, (client, m: MoveMessage) => this.handleMove(client, m));
    this.onMessage(DUNGEON_MESSAGES.attack, (client, m: AttackMessage) => {
      const s = this.live(client);
      if (s && typeof m?.aim === "number") this.sim.attack(s.playerId, m.aim, m.assist === true);
    });
    this.onMessage(DUNGEON_MESSAGES.skill, (client, m: SkillMessage): SkillResponse => {
      const s = this.live(client);
      if (!s || typeof m?.skillId !== "string" || !Number.isFinite(m.aim)) return { ok: false, error: "Not now." };
      const p = this.sim.players.get(s.playerId)!;
      const dist = typeof m.dist === "number" && Number.isFinite(m.dist) ? m.dist : undefined;
      const id = client.sessionId;
      if (m.phase === "begin") {
        if (m.skillId !== "disintegration" || p.classId !== "mage" || !p.skills.has(m.skillId))
          return { ok: false, error: "Only Disintegration requires a chant." };
        if (this.disintegrationChants.has(id)) return { ok: false, error: "Already chanting." };
        if ((p.readyAt.get(m.skillId) ?? -Infinity) > this.sim.time) return { ok: false, error: "Spell still cooling down." };
        const duration = mageChantMs(m.skillId, p.stats.intelligence);
        this.disintegrationChants.set(id, {
          session: s.playerId, skillId: "disintegration", since: Date.now(), duration,
          x: p.x, z: p.z, aim: m.aim, ...(dist === undefined ? {} : { dist }), assist: m.assist === true, released: false,
        });
        return { ok: true, chantMs: duration };
      }
      if (m.phase === "release") {
        const ritual = this.disintegrationChants.get(id);
        if (!ritual || ritual.skillId !== m.skillId || ritual.released)
          return { ok: false, error: "Begin the Disintegration chant first." };
        ritual.released = true;
        const remaining = Math.max(0, ritual.duration - (Date.now() - ritual.since));
        const finish = () => {
          if (this.disintegrationChants.get(id) !== ritual) return;
          this.disintegrationChants.delete(id);
          const current = this.sessions.get(id);
          const body = current && this.sim.players.get(current.playerId);
          if (!current || !this.live(client) || current.playerId !== ritual.session || !body?.alive) return;
          if (Math.hypot(body.x - ritual.x, body.z - ritual.z) > 0.85) return;
          this.sim.skill(body.id, ritual.skillId, ritual.aim, ritual.dist, ritual.assist, 1, current.welcome.progress.disintegrationTier ?? 1);
        };
        if (remaining) this.clock.setTimeout(finish, remaining);
        else finish();
        return { ok: true };
      }
      if (m.phase || this.disintegrationChants.has(id)) return { ok: false, error: "Finish the chant first." };
      if (m.skillId === "disintegration") return { ok: false, error: "Disintegration requires chanting." };
      const error = this.sim.skill(s.playerId, m.skillId, m.aim, dist, m.assist === true);
      return error ? { ok: false, error } : { ok: true };
    });
    this.onMessage(DUNGEON_MESSAGES.dodge, (client, m: DodgeMessage) => {
      const s = this.live(client);
      if (!s || !isDodgeKind(m?.kind) || !Number.isFinite(m?.dir)) return;
      if (this.sim.dodge(s.playerId, m.kind)) allowBurst(s.move, DODGE.distance, DODGE.seconds * 1000 + 600);
    });
    this.onMessage(DUNGEON_MESSAGES.potion, (client, m: PotionRequest) => this.handlePotion(client, m));
    this.onMessage(WILDS_MESSAGES.duelYield, (client): SocialResponse => {
      const s = this.sessions.get(client.sessionId);
      return s ? this.duels.yieldDuel(s.uid) : { ok: false, error: "Not here." };
    });
    // Nobody came (or only one did): the bubble lets go.
    this.clock.setTimeout(() => {
      if (!this.begun) {
        const here = [...this.sessions.values()][0];
        if (here) for (const [sid] of this.sessions) this.clients.getById(sid)?.send(WILDS_MESSAGES.duelState, { kind: "ended", opponent: this.otherName(here.uid), outcome: "draw", why: "left" });
        this.finish();
      }
    }, BUBBLE_JOIN_MS);
    this.setSimulationInterval((ms) => this.tick(Math.min(ms, 100) / 1000), 1000 / TICK_HZ);
  }

  override async onAuth(_client: Client, options: DuelJoinOptions, context: AuthContext): Promise<AuthData> {
    if (!context.token) throw new Error("Missing auth token");
    const { verifyToken, store } = getServices();
    const { uid, adult } = await verifyToken(context.token);
    if (!adult) throw new Error("Confirm your age first");
    if (uid !== this.bubble.a.uid && uid !== this.bubble.b.uid) throw new Error("This duel is between two other Legends.");
    // Back after a lost connection: their body is waiting.
    if (!this.bodies.has(uid) && this.bubble.tickets.get(options?.ticket) !== uid) throw new Error("That duel ticket isn't yours.");
    const legend = await store.loadLegend(uid);
    if (!legend) throw new Error("No Legend for this account yet");
    const read = await store.mutate(uid, null, (p) => ({ ok: true, progress: p, changed: false }));
    if (!read.ok) throw new Error("This account has been closed.");
    return { uid, token: context.token, legend, progress: read.progress };
  }

  override onJoin(client: Client, options: DuelJoinOptions, auth: AuthData) {
    if (this.over) throw new Error("This duel is over.");
    this.bubble.tickets.delete(options?.ticket);
    const progress = auth.progress;
    let playerId = this.bodies.get(auth.uid);
    if (!playerId) {
      playerId = `D-${auth.uid === this.bubble.a.uid ? "a" : "b"}-${client.sessionId}`;
      const build = buildOf(progress);
      const vitals = maxVitals(build.stats);
      const p = this.sim.addPlayer({
        id: playerId,
        name: auth.legend.name,
        classId: auth.legend.classId,
        appearance: auth.legend.appearance,
        stats: build.stats,
        power: build.power,
        level: progress.level,
        deepestFloor: progress.deepestFloor,
        skills: new Set(progress.skills),
        path: progress,
        affinities: progress.magic?.affinities ?? [],
        hp: vitals.hp,
        maxHp: vitals.hp,
        mana: vitals.mana,
        maxMana: vitals.mana,
      });
      // Face to face across the ring.
      const side = auth.uid === this.bubble.a.uid ? 1 : -1;
      p.x = 0;
      p.z = side * (this.bubble.ring.r - 1.6);
      p.rotY = side > 0 ? Math.PI : 0;
      this.bodies.set(auth.uid, playerId);
      const l = new DungeonLegend();
      l.name = auth.legend.name;
      l.classId = auth.legend.classId;
      l.appearance = JSON.stringify(auth.legend.appearance);
      l.level = progress.level;
      l.gear = JSON.stringify(gearLookOf(progress));
      l.rank = progress.martialRank;
      l.path = pathTitle(auth.legend.classId, progress);
      l.emote = "";
      this.state.legends.set(playerId, l);
    }
    const p = this.sim.players.get(playerId)!;
    const s: Session = {
      uid: auth.uid,
      name: auth.legend.name,
      playerId,
      move: newMoveTracker(),
      lastSnapAt: 0,
      potionReadyAt: 0,
      busy: false,
      ready: false,
      welcome: {
        runId: `duel-${this.roomId}`,
        playerId,
        startFloor: 0,
        portalFee: 0,
        skills: progress.skills,
        inventory: progress.inventory,
        progress,
        party: false,
        rejoined: false,
        recentChat: [],
        controls: null,
      },
    };
    s.move.speedMult = p.fx.moveSpeed;
    this.sessions.set(client.sessionId, s);
    client.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
    this.mirror();
  }

  override onDrop(client: Client) {
    this.allowReconnection(client, RECONNECT_SECONDS).then(
      () => {},
      () => {},
    );
  }

  override onLeave(client: Client) {
    this.disintegrationChants.delete(client.sessionId);
    const s = this.sessions.get(client.sessionId);
    if (!s) return;
    this.sessions.delete(client.sessionId);
    // Walking out of the bubble is giving up (the other wins).
    if (this.begun) this.duels.leave(s.uid);
    if (!this.sessions.size) this.finish();
  }

  override onDispose() {
    closeBubble(this.bubble);
  }

  /** Both are in and ready: the countdown starts. */
  private maybeBegin() {
    if (this.begun || this.over) return;
    const ready = [...this.sessions.values()].filter((x) => x.ready);
    if (!ready.some((x) => x.uid === this.bubble.a.uid) || !ready.some((x) => x.uid === this.bubble.b.uid)) return;
    this.begun = true;
    this.duels.begin(this.bubble.a.uid, this.bubble.b.uid);
  }

  private duelWelcome(client: Client): DuelWelcome {
    const s = this.sessions.get(client.sessionId)!;
    const d = this.duels.of(s.uid);
    return { ring: this.bubble.ring, opponent: this.otherName(s.uid), startsAt: d?.startsAt ?? 0, endsAt: d?.endsAt ?? 0 };
  }

  private otherName(uid: string) {
    return uid === this.bubble.a.uid ? this.bubble.b.name : this.bubble.a.name;
  }

  /** The duel is over: the dome comes down in the capital, and this room closes after a moment. */
  private finish() {
    if (this.over) return;
    this.over = true;
    closeBubble(this.bubble);
    this.clock.setTimeout(() => this.disconnect().catch(() => {}), LINGER_MS);
  }

  private uidOfBody(playerId: string): string | undefined {
    for (const [uid, id] of this.bodies) if (id === playerId) return uid;
    return undefined;
  }

  private live(client: Client): Session | null {
    const s = this.sessions.get(client.sessionId);
    return s?.ready && !this.over && this.sim.players.get(s.playerId)?.alive ? s : null;
  }

  private tick(dt: number) {
    if (this.over && !this.sessions.size) return;
    this.sim.step(dt);
    this.duels.step();
    const events = this.sim.drainEvents();
    if (events.length) this.broadcast(DUNGEON_MESSAGES.fx, events satisfies CombatEvent[]);
    this.mirror();
  }

  private mirror() {
    const sim = this.sim;
    const st = this.state;
    st.floor = 0;
    st.phase = this.over ? "cleared" : "fight";
    st.wave = 0;
    st.waves = 0;
    st.exitOpen = false;
    st.night = false;
    st.bossId = "";
    st.leaderId = "";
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
      l.guarding = sim.time < p.guardUntil;
      l.warded = sim.time < p.wardUntil && p.wardLeft > 0;
      l.damage = p.damage;
      l.level = p.level;
      l.light = p.light;
      l.cloaked = sim.time < p.cloakUntil;
      l.buff = sim.time < p.buffUntil ? p.buffLook : "";
      l.fx = legendFx(sim.time, p);
      l.away = ![...this.sessions.values()].some((x) => x.playerId === p.id);
    }
    sync(st.shots, sim.shots, DungeonShot, (o, s) => {
      o.kind = s.kind;
      o.hostile = s.from === "monster";
      o.x = s.x;
      o.z = s.z;
      o.vx = s.vx;
      o.vz = s.vz;
      o.radius = s.radius;
    });
    sync(st.traps, sim.traps, DungeonTrap, (o, tr) => {
      o.x = tr.x;
      o.z = tr.z;
      o.r = tr.r;
    });
    sync(st.fields, sim.fields, DungeonField, (o, f) => {
      o.look = f.look;
      o.x = f.x;
      o.z = f.z;
      o.r = f.r;
      o.left = f.left;
      o.seconds = f.seconds;
    });
    sync(st.walls, sim.walls, DungeonWall, (o, w) => {
      o.x = w.x;
      o.z = w.z;
      o.angle = w.angle;
      o.len = w.len;
      o.thick = w.thick;
      o.left = w.left;
      o.look = w.look;
    });
    sync(st.turrets, sim.turrets, DungeonTurret, (o, u) => {
      o.x = u.x;
      o.z = u.z;
      o.rotY = u.rotY;
      o.left = u.left;
      o.look = u.look;
    });
  }

  private handleMove(client: Client, m: MoveMessage) {
    const s = this.live(client);
    const p = s ? this.sim.players.get(s.playerId) : undefined;
    if (!s || !p) return;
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
    const s = this.live(client);
    if (!s) return { ok: false, error: "Can't drink now." };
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
      this.sendToBody(s.playerId, DUNGEON_MESSAGES.cooldown, { id: "potion", seconds: PLAYER_COMBAT.potionCooldown } satisfies CooldownMessage);
      return { ok: true, inventory: out.progress.inventory };
    } finally {
      s.busy = false;
    }
  }

  private sendToBody(playerId: string, type: string, message: unknown) {
    for (const [sid, x] of this.sessions) if (x.playerId === playerId) this.clients.getById(sid)?.send(type, message);
  }
}
