// A rank trial (shared trials.ts): one Legend, in the sparring ring at their
// class trainer's training ground, against the trainer's constructs and echo.
//
// - Entry only with a ticket from the capital, issued once the fee was paid
//   and the attempt began (canon: the fee is paid to register and isn't
//   refunded). The attempt in the Legend's saved progress must match.
// - The server runs the fight (trials/sim.ts) and decides the result. Passing
//   raises the rank (the trainer presents it back in the capital); failing,
//   falling, running out of time, yielding or leaving counts as a failed
//   attempt with a longer wait before the next (canon).
// - The state is the Terra dungeon's (TerraRoom), so the game's dungeon
//   client draws the fight; the trial's own messages carry its objectives.

import { Room, type AuthContext, type Client } from "@colyseus/core";
import {
  ADMIN_MESSAGES,
  DODGE,
  DUNGEON_MESSAGES,
  ITEMS,
  MONSTER_FX,
  PLAYER_COMBAT,
  RECONNECT_SECONDS,
  SKY_MESSAGES,
  TRIAL_MESSAGES,
  TRIAL_RINGS,
  buildOf,
  gearLookOf,
  isDodgeKind,
  maxVitals,
  pathTitle,
  trialFor,
  type AdminResponse,
  type AttackMessage,
  type ClassId,
  type CombatEvent,
  type CooldownMessage,
  type DodgeMessage,
  type DungeonWelcome,
  type MoveMessage,
  type PotionRequest,
  type PotionResponse,
  type ProgressDoc,
  type ProgressMessage,
  type SkillMessage,
  type SkillResponse,
  type SnapMessage,
  type TrialDefinition,
  type TrialJoinOptions,
  type TrialProgress,
  type TrialResult,
  type TrialWelcome,
  GROWTH_MESSAGES,
} from "@eternal-nexus/shared";
import { runAdmin } from "../admin/tools";
import { consumePotion } from "../economy/rules";
import { finishTrialRule } from "../economy/ranks";
import { allowBurst, checkMove, newMoveTracker, resetMoveTracker, type MoveTracker } from "../movement";
import { getServices, type LegendIdentity } from "../services";
import { sky } from "../world/sky";
import { DungeonChest, DungeonField, DungeonLegend, DungeonMark, DungeonMonster, DungeonShot, DungeonTrap, DungeonTurret, DungeonWall, TerraState, sync } from "./TerraRoom";
import { TrialSim, type TrialEnd } from "../trials/sim";
import { takeTrialTicket, peekTrialTicket, type TrialTicket } from "../trials/tickets";
import { progressListeners } from "./live";

const TICK_HZ = 30;
const SERVER_WALK_RADIUS = PLAYER_COMBAT.radius - 0.15;
/** After the result, the room waits this long for the client to read it, then closes, ms. */
const LINGER_MS = 20_000;

interface AuthData {
  uid: string;
  token: string;
  legend: LegendIdentity;
  progress: ProgressDoc;
  ticket: TrialTicket;
  admin: boolean;
}

interface Session {
  uid: string;
  token: string;
  name: string;
  classId: ClassId;
  move: MoveTracker;
  lastSnapAt: number;
  potionReadyAt: number;
  busy: boolean;
  ready: boolean;
}

export class TrialRoom extends Room<{ state: TerraState }> {
  override maxClients = 1;
  override maxMessagesPerSecond = 60;
  override state = new TerraState();
  private sim: TrialSim | null = null;
  private session: { id: string; s: Session } | null = null;
  private trial: TrialDefinition | null = null;
  private attemptId = "";
  private uid = "";
  private welcome: DungeonWelcome | null = null;
  private trialWelcome: TrialWelcome | null = null;
  private result: TrialResult | null = null;
  private finishing: Promise<void> | null = null;
  private startedAt = 0;

  override onCreate() {
    this.onMessage(DUNGEON_MESSAGES.hello, (client) => {
      const s = this.sessionOf(client);
      if (!s || !this.welcome) return null;
      s.ready = true;
      this.startedAt ||= Date.now();
      client.send(SKY_MESSAGES.state, sky().state("aetheria"));
      if (this.trialWelcome)
        client.send(TRIAL_MESSAGES.welcome, { ...this.trialWelcome, left: Math.max(0, this.trialWelcome.trial.timeLimit - (this.sim?.time ?? 0)) } satisfies TrialWelcome);
      if (this.result) client.send(TRIAL_MESSAGES.result, this.result);
      return this.welcome;
    });
    // The trial and its ring, before the hello (the page draws the ring first; the clock starts at hello).
    this.onMessage(TRIAL_MESSAGES.welcome, (client): TrialWelcome | null =>
      this.sessionOf(client) && this.trialWelcome
        ? { ...this.trialWelcome, left: Math.max(0, this.trialWelcome.trial.timeLimit - (this.sim?.time ?? 0)) }
        : null,
    );
    this.onMessage(DUNGEON_MESSAGES.move, (client, m: MoveMessage) => this.handleMove(client, m));
    this.onMessage(DUNGEON_MESSAGES.attack, (client, m: AttackMessage) => {
      if (this.live(client) && typeof m?.aim === "number") this.sim!.attack(this.sim!.playerId, m.aim);
    });
    this.onMessage(DUNGEON_MESSAGES.skill, (client, m: SkillMessage): SkillResponse => {
      if (!this.live(client) || typeof m?.skillId !== "string" || typeof m.aim !== "number") return { ok: false, error: "Not now." };
      const error = this.sim!.skill(this.sim!.playerId, m.skillId, m.aim, typeof m.dist === "number" && Number.isFinite(m.dist) ? m.dist : undefined);
      return error ? { ok: false, error } : { ok: true };
    });
    this.onMessage(DUNGEON_MESSAGES.dodge, (client, m: DodgeMessage) => {
      const s = this.live(client);
      if (!s || !isDodgeKind(m?.kind) || !Number.isFinite(m?.dir)) return;
      if (this.sim!.dodge(this.sim!.playerId, m.kind)) allowBurst(s.move, DODGE.distance, DODGE.seconds * 1000 + 600);
    });
    this.onMessage(DUNGEON_MESSAGES.potion, (client, m: PotionRequest) => this.handlePotion(client, m));
    this.onMessage(TRIAL_MESSAGES.yield, (client) => {
      if (this.live(client)) this.sim!.yield();
    });
    // Owner tool (testing): refill HP and mana.
    this.onMessage(ADMIN_MESSAGES.refill, (client) =>
      runAdmin(this.actor(client), "refill", { trial: this.trial?.tier ?? 0 }, `trial:${this.roomId}`, (): AdminResponse => {
        const me = this.sim?.me();
        if (!me?.alive || this.sim?.ended) return { ok: false, error: "Not now." };
        this.sim!.heal(me.id, me.maxHp, me.maxMana);
        return { ok: true, note: "HP and mana refilled." };
      }),
    );
    this.setSimulationInterval((ms) => this.tick(Math.min(ms, 100) / 1000), 1000 / TICK_HZ);
  }

  override async onAuth(_client: Client, options: TrialJoinOptions, context: AuthContext): Promise<AuthData> {
    if (!context.token) throw new Error("Missing auth token");
    const { verifyToken, store } = getServices();
    const { uid, adult, admin } = await verifyToken(context.token);
    if (!adult) throw new Error("Confirm your age first");
    if (this.uid && this.uid !== uid) throw new Error("This trial belongs to another Legend.");
    const legend = await store.loadLegend(uid);
    if (!legend) throw new Error("No Legend for this account yet");
    // Back after a lost connection: the same trial, no ticket needed.
    if (this.uid === uid && this.sim) {
      const progress = await store.mutate(uid, null, (p) => ({ ok: true, progress: p, changed: false }));
      if (!progress.ok) throw new Error("This account has been closed.");
      return { uid, token: context.token, legend, progress: progress.progress, ticket: { uid, attemptId: this.attemptId, classId: legend.classId, tier: this.trial!.tier, expires: 0 }, admin };
    }
    const ticket = peekTrialTicket(options?.ticket, uid);
    if (!ticket) throw new Error("Register for your trial with your trainer first.");
    if (ticket.classId !== legend.classId) throw new Error("Your class has changed since you registered.");
    const read = await store.mutate(uid, null, (p) => ({ ok: true, progress: p, changed: false }));
    if (!read.ok) throw new Error("This account has been closed.");
    if (read.progress.rankTrial?.active?.id !== ticket.attemptId) throw new Error("That trial is no longer under way.");
    return { uid, token: context.token, legend, progress: read.progress, ticket, admin };
  }

  override onJoin(client: Client, options: TrialJoinOptions, auth: AuthData) {
    const s: Session = {
      uid: auth.uid,
      token: auth.token,
      name: auth.legend.name,
      classId: auth.legend.classId,
      move: newMoveTracker(),
      lastSnapAt: 0,
      potionReadyAt: 0,
      busy: false,
      ready: false,
    };
    if (this.sim) {
      // Rejoining the same trial.
      this.session = { id: client.sessionId, s };
      const p = this.sim.me();
      s.move.speedMult = p?.fx.moveSpeed ?? 1;
      if (p) client.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
      return;
    }
    if (!takeTrialTicket(options?.ticket, auth.uid)) throw new Error("That ticket was already used.");
    this.uid = auth.uid;
    this.attemptId = auth.ticket.attemptId;
    const trial = trialFor(auth.legend.classId, auth.ticket.tier);
    this.trial = trial;
    const ring = TRIAL_RINGS[trial.trainer as keyof typeof TRIAL_RINGS];
    const playerId = `L-${client.sessionId}`;
    this.sim = new TrialSim(
      trial,
      ring,
      playerId,
      {
        onCooldown: (_id, key, seconds) => this.sendToPlayer(DUNGEON_MESSAGES.cooldown, { id: key, seconds } satisfies CooldownMessage),
        onProgress: (pr) => this.sendToPlayer(TRIAL_MESSAGES.progress, pr satisfies TrialProgress),
        onEnd: (e) => void this.finish(e),
        onMoved: (p) => {
          if (!this.session) return;
          resetMoveTracker(this.session.s.move);
          this.clients.getById(this.session.id)?.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
        },
      },
      Math.floor(Math.random() * 2 ** 31),
    );
    const progress = auth.progress;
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
      hp: vitals.hp,
      maxHp: vitals.hp,
      mana: vitals.mana,
      maxMana: vitals.mana,
    });
    s.move.speedMult = p.fx.moveSpeed;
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
    this.session = { id: client.sessionId, s };
    this.welcome = {
      runId: `trial-${this.attemptId}`,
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
    };
    const now = Date.now();
    this.trialWelcome = { trial, ring, startedAt: now, endsAt: now + trial.timeLimit * 1000, left: trial.timeLimit };
    this.mirror();
  }

  override onDrop(client: Client) {
    // A short grace period; nothing to do if it lapses (leaving settles the trial) or the room is closing.
    this.allowReconnection(client, RECONNECT_SECONDS).then(
      () => {},
      () => {},
    );
  }

  override onReconnect(client: Client) {
    const p = this.sim?.me();
    if (this.session && p) {
      resetMoveTracker(this.session.s.move);
      client.send(DUNGEON_MESSAGES.snap, { x: p.x, z: p.z } satisfies SnapMessage);
    }
  }

  override onLeave(client: Client) {
    if (this.session?.id !== client.sessionId) return;
    this.session = null;
    // Walking out of the ring before it's decided is giving up (canon: the fee stays paid).
    if (this.sim && !this.sim.ended) this.sim.yield();
    if (this.finishing) void this.finishing.then(() => this.close());
    else this.close();
  }

  private sessionOf(client: Client): Session | null {
    return this.session?.id === client.sessionId ? this.session.s : null;
  }

  /** The Legend, ready and still fighting. */
  private live(client: Client): Session | null {
    const s = this.sessionOf(client);
    return s?.ready && this.sim && !this.sim.ended && this.sim.me()?.alive ? s : null;
  }

  private tick(dt: number) {
    const sim = this.sim;
    if (!sim || !this.session?.s.ready || sim.ended) return;
    sim.step(dt);
    const events = sim.drainEvents();
    if (events.length) this.broadcast(DUNGEON_MESSAGES.fx, events satisfies CombatEvent[]);
    this.mirror();
  }

  /** Saves the result (passed: the new rank; failed: the failure and the longer wait), then tells the Legend. */
  private finish(e: TrialEnd): Promise<void> {
    if (this.finishing) return this.finishing;
    const trial = this.trial!;
    this.finishing = (async () => {
      const events = this.sim?.drainEvents() ?? [];
      if (events.length) this.broadcast(DUNGEON_MESSAGES.fx, events satisfies CombatEvent[]);
      this.mirror();
      let result: TrialResult = { passed: e.passed, tier: trial.tier, reason: e.reason };
      try {
        let extra: { retryAt?: number; failures?: number } = {};
        let settled = false;
        const out = await getServices().store.mutate(this.uid, `trial-end-${this.attemptId}`, (cur) => {
          const r = finishTrialRule(cur, this.attemptId, e.passed, Date.now());
          settled = r.ok && r.changed;
          if (r.ok) extra = { ...(r.retryAt ? { retryAt: r.retryAt } : {}), ...(r.failures ? { failures: r.failures } : {}) };
          return r;
        });
        if (!out.ok) throw new Error(out.error);
        // The attempt was called off while it ran (the owner changed their rank or class): nothing to save.
        result = settled
          ? { ...result, ...extra }
          : { passed: false, tier: trial.tier, reason: "This trial was called off before it ended. It doesn't count as a failure." };
        for (const listen of progressListeners) listen(this.uid, out.progress);
        this.sendToPlayer(GROWTH_MESSAGES.progress, { progress: out.progress } satisfies ProgressMessage);
      } catch (err) {
        console.error("saving a trial result failed", err);
        result = { passed: false, tier: trial.tier, reason: "The result couldn't be saved. Your trainer will see you again soon." };
      }
      this.result = result;
      this.sendToPlayer(TRIAL_MESSAGES.result, result);
      this.clock.setTimeout(() => this.close(), LINGER_MS);
    })();
    return this.finishing;
  }

  private mirror() {
    const sim = this.sim;
    if (!sim) return;
    const st = this.state;
    st.floor = 0;
    st.phase = sim.ended ? "cleared" : "fight";
    st.wave = Math.min(sim.waveSent, sim.trial.waves.length);
    st.waves = sim.trial.waves.length + 1;
    st.exitOpen = false;
    st.night = false;
    st.bossId = sim.echoId ?? "";
    st.leaderId = sim.playerId;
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
      // The echo's ward shows like a boss's shield (it can't fall yet).
      o.shielded = m.shielded || (m.id === sim.echoId && sim.warded());
      o.fx =
        (sim.time < m.burnUntil ? MONSTER_FX.burning : 0) |
        (sim.time < m.slowUntil ? MONSTER_FX.slowed : 0) |
        (sim.time < m.frozenUntil ? MONSTER_FX.frozen : 0) |
        (sim.time < m.stunUntil ? MONSTER_FX.stunned : 0) |
        (sim.time < m.rootedUntil ? MONSTER_FX.rooted : 0);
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
    sync(st.chests, sim.chests, DungeonChest, () => {});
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
    const p = this.sim?.me();
    if (!s || !p) return;
    const now = Date.now();
    const verdict = checkMove(s.move, p, m, (x, z) => this.sim!.walkable(x, z, SERVER_WALK_RADIUS), now);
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
      this.sim!.heal(this.sim!.playerId, item.restores.hp ?? 0, item.restores.mana ?? 0);
      this.sendToPlayer(DUNGEON_MESSAGES.cooldown, { id: "potion", seconds: PLAYER_COMBAT.potionCooldown } satisfies CooldownMessage);
      return { ok: true, inventory: out.progress.inventory };
    } finally {
      s.busy = false;
    }
  }

  private actor(client: Client) {
    const s = this.sessionOf(client);
    return s ? { uid: s.uid, name: s.name, token: s.token } : null;
  }

  /** Closes the room (quietly if it's already closing). */
  private close() {
    this.disconnect().catch(() => {});
  }

  private sendToPlayer(type: string, message: unknown) {
    if (this.session) this.clients.getById(this.session.id)?.send(type, message);
  }

  override onDispose() {
    // A room torn down mid-trial (the server stopping) still settles the attempt as a failure.
    if (this.sim && !this.sim.ended && this.uid) this.sim.yield();
  }
}
