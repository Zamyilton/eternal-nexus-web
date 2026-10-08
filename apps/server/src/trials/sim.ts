// A rank trial's fight (shared trials.ts): the Terra simulation in a round
// sparring ring at the trainer's training ground. One Legend; two waves of
// the trainer's constructs, then the trainer's echo. The echo stays warded
// until the Legend has shown everything the trial asks for (several skills,
// controlling foes, turning blows aside, critical hits), so a trial is never
// lost on a technicality, only to the clock or by falling. Nothing here pays
// out: a trial earns its rank, not Nexium or loot.

import {
  PLAYER_COMBAT,
  floorPlan,
  ringArena,
  type MonsterDef,
  type TrialDefinition,
  type TrialObjectiveKind,
  type TrialProgress,
  type TrialRing,
} from "@eternal-nexus/shared";
import { DungeonSim, type SimHooks, type SimMonster, type SimPlayer } from "../dungeon/sim";

/** Seconds before the first wave (the trainer's words), and between waves. */
const INTRO_SECONDS = 3;
const WAVE_GAP = 1.6;

export type TrialEnd = { passed: true; reason: string } | { passed: false; reason: string };

export interface TrialHooks extends SimHooks {
  /** Something worth telling the Legend (objectives, a wave down, the trainer's word). */
  onProgress?(progress: TrialProgress): void;
  /** It's over. */
  onEnd?(end: TrialEnd): void;
}

export class TrialSim extends DungeonSim {
  readonly done: Partial<Record<TrialObjectiveKind, number>> = {};
  private usedSkills = new Set<string>();
  /** Waves sent so far (the echo comes after the last). */
  waveSent = 0;
  echoId: string | null = null;
  echoDown = false;
  ended: TrialEnd | null = null;
  private nextAt = INTRO_SECONDS;
  private trialHooks: TrialHooks;
  private spoken = new Set<string>();
  private wardDown = false;

  constructor(
    readonly trial: TrialDefinition,
    readonly ring: TrialRing,
    readonly playerId: string,
    hooks: TrialHooks = {},
    seed = Date.now(),
  ) {
    super(
      {
        ...hooks,
        onSkillUsed: (p, id) => {
          if (p.id !== playerId || this.usedSkills.has(id)) return;
          this.usedSkills.add(id);
          this.count("skills", this.usedSkills.size, true);
        },
        onControl: (p) => p.id === playerId && this.count("control", 1),
        onAfflict: (p) => p.id === playerId && this.count("afflict", 1),
        onCrit: (p) => p.id === playerId && this.count("crits", 1),
        onBlock: (p) => p.id === playerId && this.count("blocks", 1),
        onFell: (p, lost) => {
          hooks.onFell?.(p, lost);
          if (p.id === playerId) this.end({ passed: false, reason: "You fell. Get up, train, and come back." });
        },
      },
      seed,
    );
    this.trialHooks = hooks;
    this.floors = false;
    this.floor = trial.floor;
    this.plan = floorPlan(trial.floor);
    this.arena = ringArena(ring.r);
    this.phase = "fight";
  }

  override walkable(x: number, z: number, radius = PLAYER_COMBAT.radius - 0.15) {
    return Math.hypot(x, z) <= this.ring.r - radius;
  }

  protected override clampMonster(m: SimMonster) {
    const d = Math.hypot(m.x, m.z);
    const max = this.ring.r - m.radius;
    if (d > max && d > 1e-6) {
      m.x *= max / d;
      m.z *= max / d;
    }
  }

  /**
   * The echo is warded until the Legend has shown everything asked: it takes a
   * quarter of the damage and can't fall, but stuns, crits and blows still
   * count against it (a ward that blocked everything could leave a trial
   * impossible once the waves are down).
   */
  warded(): boolean {
    return !!this.echoId && !this.objectivesMet();
  }

  protected override takenBy(m: SimMonster): number {
    return m.id === this.echoId && this.warded() ? 0.25 : 1;
  }

  protected override hpFloor(m: SimMonster): number {
    return m.id === this.echoId && this.warded() ? 1 : 0;
  }

  /** No Nexium, XP or loot from a trial's foes. */
  protected override rewardKill(_m: SimMonster, _def: MonsterDef) {}

  /** Every objective met. */
  objectivesMet(): boolean {
    return this.trial.objectives.every((o) => (this.done[o.kind] ?? 0) >= o.count);
  }

  progress(say?: string): TrialProgress {
    return { done: { ...this.done }, wave: Math.min(this.waveSent, this.trial.waves.length), echoDown: this.echoDown, ...(say ? { say } : {}) };
  }

  private count(kind: TrialObjectiveKind, n: number, absolute = false) {
    if (this.ended || !this.trial.objectives.some((o) => o.kind === kind)) return;
    const before = this.done[kind] ?? 0;
    this.done[kind] = absolute ? Math.max(before, n) : before + n;
    const goal = this.trial.objectives.find((o) => o.kind === kind)!;
    const met = before < goal.count && this.done[kind]! >= goal.count;
    this.trialHooks.onProgress?.(this.progress(met ? this.line(`met-${kind}`) : undefined));
    // Everything shown: the echo's ward falls.
    if (this.echoId && !this.wardDown && this.objectivesMet()) {
      this.wardDown = true;
      this.trialHooks.onProgress?.(this.progress(this.line("unwarded")));
    }
  }

  /** The trainer's words at each turn of the trial (placeholders). */
  private line(key: string): string | undefined {
    if (this.spoken.has(key)) return undefined;
    this.spoken.add(key);
    const lines: Record<string, string> = {
      "met-skills": "Good. You know more than one trick.",
      "met-control": "That's it: make them dance to your tune.",
      "met-afflict": "Good. The mana answers you now.",
      "met-blocks": "A blow turned aside is a blow you never feel.",
      "met-crits": "Lucky? There's no such thing. Again.",
      wave1: "The first are down. Here come more.",
      echo: "Now face me. Or my echo, at least.",
      warded: "My echo won't fall until you've shown me everything I asked for.",
      unwarded: "You've shown me what I wanted. Now finish it.",
      hurry: "Thirty seconds. Make them count.",
    };
    return lines[key];
  }

  /** Where foes appear: around the far side of the ring from the Legend. */
  private spawnSpot(i: number, n: number): { x: number; z: number } {
    const p = this.players.get(this.playerId);
    const away = p ? Math.atan2(-p.x, -p.z) : Math.PI;
    const spread = Math.min(Math.PI * 0.9, 0.5 * n);
    const a = away + (n > 1 ? -spread / 2 + (spread * i) / (n - 1) : 0);
    const d = this.ring.r * 0.7;
    return { x: Math.sin(a) * d, z: Math.cos(a) * d };
  }

  private sendWave(index: number) {
    const wave = this.trial.waves[index]!;
    const kinds = Object.entries(wave).flatMap(([kind, n]) => Array.from({ length: n }, () => kind));
    kinds.forEach((kind, i) => {
      const at = this.spawnSpot(i, kinds.length);
      this.spawn(kind, at.x, at.z, 0.9, { hp: this.trial.hpScale, damage: this.trial.damageScale });
    });
  }

  private sendEcho() {
    const at = this.spawnSpot(0, 1);
    const m = this.spawn(this.trial.echo, at.x, at.z, 1.2, { hp: this.trial.hpScale, damage: this.trial.damageScale });
    this.echoId = m.id;
    this.bossId = m.id;
    this.wardDown = this.objectivesMet();
    this.trialHooks.onProgress?.(this.progress(this.line(this.wardDown ? "echo" : "warded")));
  }

  override step(dt: number) {
    if (this.ended) return;
    super.step(dt);
    const p = this.players.get(this.playerId);
    if (!p) return;
    if (this.time >= this.trial.timeLimit) {
      this.end({ passed: false, reason: "Time. You weren't ready. Train, and come back." });
      return;
    }
    if (this.trial.timeLimit - this.time < 30 && this.trial.timeLimit - this.time > 29) {
      const say = this.line("hurry");
      if (say) this.trialHooks.onProgress?.(this.progress(say));
    }
    const living = [...this.monsters.values()].some((m) => m.anim !== "dead");
    if (living) {
      this.nextAt = this.time + WAVE_GAP;
      return;
    }
    if (this.echoId) {
      if (!this.echoDown) {
        this.echoDown = true;
        this.end({ passed: true, reason: "Well fought. Come and receive your rank." });
      }
      return;
    }
    if (this.time < this.nextAt) return;
    if (this.waveSent < this.trial.waves.length) {
      if (this.waveSent === 1) {
        const say = this.line("wave1");
        if (say) this.trialHooks.onProgress?.(this.progress(say));
      }
      this.sendWave(this.waveSent++);
      this.trialHooks.onProgress?.(this.progress());
    } else this.sendEcho();
    this.nextAt = this.time + WAVE_GAP;
  }

  /** Giving up (canon: the fee stays paid). */
  yield() {
    this.end({ passed: false, reason: "You yielded. There's no shame in knowing you're not ready." });
  }

  private end(e: TrialEnd) {
    if (this.ended) return;
    this.ended = e;
    // Everything stops where it stands.
    for (const m of this.monsters.values()) if (m.anim !== "dead") m.anim = "idle";
    this.trialHooks.onEnd?.(e);
  }

  /** The Legend in the ring. */
  me(): SimPlayer | undefined {
    return this.players.get(this.playerId);
  }
}
