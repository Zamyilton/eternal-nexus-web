// Terra's hired apprentices are server-owned combat actors, not extra party
// members. They may absorb monster damage and fight back, but never receive
// loot, XP, boss prizes, checkpoint rewards or party-size scaling.
import {
  APPRENTICE_RULES, DEFAULT_APPEARANCE, apprenticeActive, apprenticeVitals, apprenticeLevel, apprenticeName, apprenticeXpSplit, apprenticeClassOf, apprenticeReach, apprenticeAttackId,
  type ApprenticeState, type ElementId,
} from "@eternal-nexus/shared";
import { createBaseStats } from "@eternal-nexus/shared";
import { DungeonSim, type SimHooks, type SimPlayer, type SimMonster } from "./sim";

interface Escort {
  ownerId: string;
  uid: string;
  hire: ApprenticeState;
  nextStrike: number;
  /** Owner-selected, server-observed attack target; cleared on death, escape or distance. */
  focus: { id: string; kind: "monster" | "legend" } | null;
}

export class EscortDungeonSim extends DungeonSim {
  readonly escorts = new Map<string, Escort>();
  private readonly escortHooks: SimHooks & { onApprenticeXp?: (uid: string, id: string, amount: number, killId: string) => void };
  private strikingEscort: Escort | null = null;

  constructor(hooks: SimHooks & { onApprenticeXp?: (uid: string, id: string, amount: number, killId: string) => void } = {}, seed = Date.now()) {
    super(hooks, seed);
    this.escortHooks = hooks;
  }

  addEscort(owner: SimPlayer, uid: string, hire: ApprenticeState): SimPlayer | null {
    if (!apprenticeActive(hire)) return null;
    if (this.escorts.has(hire.id)) return this.players.get(hire.id) ?? null;
    this.removeEscort(owner.id);
    const vitals = apprenticeVitals(hire.rank, hire.xp);
    const stats = createBaseStats();
    stats.hp = vitals.hp;
    stats.strength += hire.rank * 3;
    stats.defense += hire.rank * 2;
    const guard = this.addPlayer({
      id: hire.id, name: apprenticeName(hire, owner.name),
      classId: apprenticeClassOf(hire.trainer), appearance: DEFAULT_APPEARANCE,
      stats, level: apprenticeLevel(hire.rank, hire.xp),
      power: hire.rank * 6, deepestFloor: 0,
      skills: new Set(), hp: vitals.hp, maxHp: vitals.hp, mana: 10, maxMana: 10,
    });
    // Choose the first legal offset from the owner's spawn, even on dungeon
    // floors whose narrow entrance makes fixed offsets clip into the wall.
    guard.x = owner.x; guard.z = owner.z;
    let found = false;
    for (const radius of [1.2, 2, 3, 4, 5, 6, 0]) {
      for (let i = 0; i < 24; i++) {
        const theta = i * Math.PI / 12;
        const x = owner.x + Math.sin(theta) * radius;
        const z = owner.z + Math.cos(theta) * radius;
        if (this.walkable(x, z)) {
          guard.x = x; guard.z = z; found = true; break;
        }
      }
      if (found) break;
    }
    this.escorts.set(hire.id, { ownerId: owner.id, uid, hire, nextStrike: 0, focus: null });
    return guard;
  }

  removeEscort(ownerId: string) {
    for (const [id, escort] of [...this.escorts]) if (escort.ownerId === ownerId) {
      this.escorts.delete(id);
      this.removePlayer(id);
    }
  }

  protected override healTargets(p: SimPlayer, target: "self" | "ally" | "area", radius: number): SimPlayer[] {
    const found = super.healTargets(p, target, radius);
    if (target === "self") return found;
    const guards = [...this.escorts].flatMap(([id, meta]) => {
      const q = this.players.get(id);
      return q && q.alive && !q.away && q.hp < q.maxHp &&
        Math.hypot(q.x - p.x, q.z - p.z) <= radius &&
        // Only heal guards whose owner is allied to the healer.
        meta.ownerId === p.id ? [q] : [];
    });
    return target === "area" ? [...found, ...guards] :
      [...found, ...guards].sort((a,b) => a.hp/a.maxHp-b.hp/b.maxHp).slice(0,1);
  }

  protected override rewardKill(m: SimMonster, def: Parameters<DungeonSim["rewardKill"]>[1]) {
    const credited = this.strikingEscort;
    const owner = credited ? this.players.get(credited.ownerId) : null;
    const before = owner?.xpPending ?? 0;
    super.rewardKill(m, def);
    if (!credited || !owner || m.summoned || def.ai === "boss") return;
    const earned = Math.max(0, owner.xpPending - before);
    const split = apprenticeXpSplit(Math.round(earned));
    owner.xpPending = before + split.owner;
    this.trainEscort(credited, split.apprentice, m.id);
  }

  private trainEscort(escort: Escort, xp: number, killId: string) {
    const guard = this.players.get(escort.hire.id);
    if (!guard || !xp) return;
    escort.hire = { ...escort.hire, xp: (escort.hire.xp ?? 0) + xp };
    const vitals = apprenticeVitals(escort.hire.rank, escort.hire.xp);
    guard.level = apprenticeLevel(escort.hire.rank, escort.hire.xp);
    guard.maxHp = vitals.hp;
    guard.hp = vitals.hp; // the owner's guard is restored by training
    this.escortHooks.onApprenticeXp?.(escort.uid, escort.hire.id, xp, killId);
  }

  override alivePlayers() {
    return super.alivePlayers().filter(p => !this.escorts.has(p.id));
  }

  override partySize() {
    return Math.max(1, super.partySize() - this.escorts.size);
  }

  override floorXp(boss: boolean) {
    // The base calculation also consults players.values() for team
    // contributions. Exclude the escort to prevent diluting real XP.
    const escorts = [...this.escorts.keys()].map(id => [id, this.players.get(id)] as const);
    for (const [id] of escorts) this.players.delete(id);
    try { return super.floorXp(boss); }
    finally { for (const [id, p] of escorts) if (p) this.players.set(id, p); }
  }

  /** The combat resolver, not the client, chooses an apprentice's target.
   * Any real HP loss inflicted by its owner orders the escort to pursue that
   * monster. Using owner as the damage actor also credits the owner for
   * damage meters, killing blows and rewards, never a second Legend.
   */
  protected override hurtMonster(
    monster: SimMonster, raw: number, crit: boolean, by: SimPlayer, knockback: number,
    element?: ElementId, onHit?: Parameters<DungeonSim["applyHit"]>[1], poise = 1,
    from?: { x: number; z: number },
  ): number {
    const dealt = super.hurtMonster(monster, raw, crit, by, knockback, element, onHit, poise, from);
    if (dealt > 0) for (const escort of this.escorts.values()) {
      if (escort.ownerId === by.id) escort.focus = { id: monster.id, kind: "monster" };
    }
    return dealt;
  }

  /** PvP assistance only during an existing duel/sparring consent. */
  protected override hurtFoe(
    victim: SimPlayer, raw: number, crit: boolean, by: SimPlayer,
    element?: ElementId,
    opts: Parameters<DungeonSim["hurtFoe"]>[5] = {},
  ) {
    const before = victim.hp;
    super.hurtFoe(victim, raw, crit, by, element, opts);
    if (victim.hp < before) for (const escort of this.escorts.values()) {
      if (escort.ownerId === by.id) escort.focus = { id: victim.id, kind: "legend" };
    }
  }

  override step(dt: number) {
    this.stepEscorts(dt);
    super.step(dt);
    // The simulation can kill escorts after their own movement tick.
    for (const [id, escort] of [...this.escorts]) {
      if (!apprenticeActive(escort.hire) || !this.players.has(escort.ownerId)) {
        this.escorts.delete(id);
        this.removePlayer(id);
      }
    }
  }

  private stepEscorts(dt: number) {
    for (const [id, escort] of [...this.escorts]) {
      const guard = this.players.get(id);
      const owner = this.players.get(escort.ownerId);
      if (!guard || !owner || !owner.alive || owner.away) {
        if (guard) guard.away = true;
        continue;
      }
      if (!guard.alive) continue;
      guard.away = false;
      // Order of priority: the thing the owner actually hit, then a monster
      // threatening the nearby party. Never follow a target into another room.
      let target: SimMonster | SimPlayer | null = null;
      let enemyIsLegend = false;
      if (escort.focus) {
        if (escort.focus.kind === "monster") {
          const marked = this.monsters.get(escort.focus.id);
          if (marked && marked.hp > 0 && marked.anim !== "dead" && marked.spawnLeft <= 0
              && Math.hypot(marked.x - owner.x, marked.z - owner.z) < 23) target = marked;
        } else {
          const marked = this.players.get(escort.focus.id);
          if (marked && marked.hp > 0 && marked.alive && !marked.away &&
              (this.consent(owner, marked) === "fight" || this.consent(owner, marked) === "spar") &&
              Math.hypot(marked.x - owner.x, marked.z - owner.z) < 23) {
            target = marked;
            enemyIsLegend = true;
          }
        }
        if (!target) escort.focus = null;
      }
      if (!target && this.phase === "fight") {
        let nearest = 8;
        for (const m of this.monsters.values()) {
          if (m.anim === "dead" || m.hp <= 0 || m.spawnLeft > 0 ||
              Math.hypot(m.x - owner.x, m.z - owner.z) > 16) continue;
          const d = Math.hypot(m.x - guard.x, m.z - guard.z);
          if (d < nearest) { nearest = d; target = m; }
        }
      }
      const anchor = target && this.phase === "fight" ? target : owner;
      const gap = target && this.phase === "fight" ? apprenticeReach(escort.hire.trainer) - .8 : APPRENTICE_RULES.followDistance;
      const distance = Math.hypot(anchor.x - guard.x, anchor.z - guard.z);
      if (distance > APPRENTICE_RULES.teleportDistance || !this.walkable(guard.x, guard.z, 0.35)) {
        for (let n = 0; n < 12; n++) {
          const theta = n * Math.PI / 6;
          const tx = owner.x + Math.cos(theta) * 1.8, tz = owner.z + Math.sin(theta) * 1.8;
          if (this.walkable(tx, tz, 0.35)) { guard.x = tx; guard.z = tz; break; }
        }
        guard.gait = 0;
      } else if (distance > gap + 0.06) {
        const dx = (anchor.x - guard.x) / distance, dz = (anchor.z - guard.z) / distance;
        const step = Math.min(distance - gap, apprenticeVitals(escort.hire.rank).speed * dt);
        let walked = false;
        for (const angle of [0, .35, -.35, .8, -.8, 1.3, -1.3, Math.PI]) {
          const ox = dx * Math.cos(angle) - dz * Math.sin(angle);
          const oz = dx * Math.sin(angle) + dz * Math.cos(angle);
          const x = guard.x + ox * step, z = guard.z + oz * step;
          if (this.walkable(x, z, 0.35)) {
            guard.x = x; guard.z = z;
            guard.rotY = Math.atan2(ox, oz);
            walked = true; break;
          }
        }
        guard.gait = walked ? 1 : 0;
      } else guard.gait = 0;

      if (!target || this.phase !== "fight" || this.time < escort.nextStrike) continue;
      if (Math.hypot(target.x - guard.x, target.z - guard.z) > apprenticeReach(escort.hire.trainer)) continue;
      escort.nextStrike = this.time + APPRENTICE_RULES.hitEverySeconds;
      guard.rotY = Math.atan2(target.x - guard.x, target.z - guard.z);
      if (enemyIsLegend) {
        // PvP uses the owner's existing duel/sparring consent and a fraction of
        // monster damage, so a hired bodyguard cannot dominate Legend fights.
        this.hurtFoe(target as SimPlayer,
          apprenticeVitals(escort.hire.rank, escort.hire.xp).damage * APPRENTICE_RULES.pvpDamageShare,
          false, owner);
      } else {
        this.strikingEscort = escort;
        const dealt = this.hurtMonster(target as SimMonster,
          apprenticeVitals(escort.hire.rank, escort.hire.xp).damage, false, owner, 0.15,
          undefined, undefined, 1, { x: guard.x, z: guard.z });
        this.strikingEscort = null;
        if (dealt > 0) console.info(`[escort:hit] owner=${escort.uid} target=${target.id} credited=${dealt} hp=${target.hp}`);
      }
      this.emit({ t: "swing", id, attack: apprenticeAttackId(escort.hire.trainer) });
    }
  }
}
