// Terra's hired apprentices are server-owned combat actors, not extra party
// members. They may absorb monster damage and fight back, but never receive
// loot, XP, boss prizes, checkpoint rewards or party-size scaling.
import {
  APPRENTICE_RULES, DEFAULT_APPEARANCE, apprenticeActive, apprenticeVitals,
  type ApprenticeState,
} from "@eternal-nexus/shared";
import { createBaseStats } from "@eternal-nexus/shared";
import { DungeonSim, type SimHooks, type SimPlayer, type SimMonster } from "./sim";

interface Escort {
  ownerId: string;
  uid: string;
  hire: ApprenticeState;
  nextStrike: number;
  /** Observable attack sequence for animation clients. */
}

export class EscortDungeonSim extends DungeonSim {
  readonly escorts = new Map<string, Escort>();

  constructor(hooks: SimHooks = {}, seed = Date.now()) {
    super(hooks, seed);
  }

  addEscort(owner: SimPlayer, uid: string, hire: ApprenticeState): SimPlayer | null {
    if (!apprenticeActive(hire)) return null;
    if (this.escorts.has(hire.id)) return this.players.get(hire.id) ?? null;
    this.removeEscort(owner.id);
    const vitals = apprenticeVitals(hire.rank);
    const stats = createBaseStats();
    stats.hp = vitals.hp;
    stats.strength += hire.rank * 3;
    stats.defense += hire.rank * 2;
    const guard = this.addPlayer({
      id: hire.id, name: `Apprentice · ${owner.name}`,
      classId: "swordsman", appearance: DEFAULT_APPEARANCE,
      stats, level: Math.max(1, hire.rank * 8),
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
    this.escorts.set(hire.id, { ownerId: owner.id, uid, hire, nextStrike: 0 });
    return guard;
  }

  removeEscort(ownerId: string) {
    for (const [id, escort] of [...this.escorts]) if (escort.ownerId === ownerId) {
      this.escorts.delete(id);
      this.removePlayer(id);
    }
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
      const distance = Math.hypot(owner.x - guard.x, owner.z - guard.z);
      if (distance > APPRENTICE_RULES.teleportDistance || !this.walkable(guard.x, guard.z, 0.35)) {
        for (let n = 0; n < 12; n++) {
          const theta = n * Math.PI / 6;
          const tx = owner.x + Math.cos(theta) * 1.8, tz = owner.z + Math.sin(theta) * 1.8;
          if (this.walkable(tx, tz, 0.35)) { guard.x = tx; guard.z = tz; break; }
        }
        guard.gait = 0;
      } else if (distance > APPRENTICE_RULES.followDistance) {
        const dx = (owner.x - guard.x) / distance, dz = (owner.z - guard.z) / distance;
        const step = Math.min(distance - APPRENTICE_RULES.followDistance, apprenticeVitals(escort.hire.rank).speed * dt);
        let walked = false;
        // Try the direct line, then gently steer to either side of obstacles.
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

      // Real damage, validated against a live monster with server HP.
      if (this.phase !== "fight" || this.time < escort.nextStrike) continue;
      let foe: SimMonster | null = null;
      let nearest = 3.2;
      for (const monster of this.monsters.values()) {
        if (monster.anim === "dead" || monster.spawnLeft > 0 || monster.hp <= 0) continue;
        const d = Math.hypot(monster.x - guard.x, monster.z - guard.z);
        if (d < nearest) { nearest = d; foe = monster; }
      }
      if (!foe) continue;
      escort.nextStrike = this.time + APPRENTICE_RULES.hitEverySeconds;
      guard.rotY = Math.atan2(foe.x - guard.x, foe.z - guard.z);
      // The owner's combat credit is intentional: no rewards for an NPC.
      this.hurtMonster(foe, apprenticeVitals(escort.hire.rank).damage, false, owner, 0.15);
      this.emit({ t: "swing", id, attack: "sword" });
    }
  }
}
