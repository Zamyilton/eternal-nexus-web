// Rank trials. Source: docs/canon.md → "Leveling System" → "Rank Advancement".
//
// Canon: to advance a rank a Legend needs the XP threshold, must pass a rank
// trial ("a formal challenge specific to the Legend's class and path… a combat
// trial against a powerful NPC or a gauntlet of increasingly difficult
// enemies", harder each tier) and pays a Nexium fee to register for it,
// non-refundable whatever happens. Failed trials can be retried after a
// cooldown that grows with each failure.
//
// Web edition (docs/decisions.md): each trial is a solo fight run by the
// Legend's class trainer in a sparring ring at their training ground: two
// waves of the trainer's constructs, then the trainer's own echo, inside a
// time limit, while showing the skills expected at that rank (using several
// different skills; controlling foes; turning blows aside; landing critical
// hits). Every number, name and objective here is a placeholder.

import { CLASSES, type ClassId } from "./classes";
import { SKILLS, skillForClass, type NpcId } from "./economy";
import type { Arena } from "./dungeon/arenas";
import { floorPlan } from "./dungeon/floors";
import { expectedFloorForLevel } from "./growth/leveling";
import type { ProgressDoc } from "./legend";
import { getMartialRank, nextRankStep, type MartialRankTier, type RankStep } from "./ranks";

/** Each class's trainer, who runs its rank trials (and teaches its skills). */
export const CLASS_TRAINER: Record<ClassId, "kaelan" | "thalorin" | "rorik"> = {
  swordsman: "kaelan",
  mage: "thalorin",
  merchant: "rorik",
};

/** What a trial asks a Legend to show, besides beating every foe in time. */
export type TrialObjectiveKind = "skills" | "control" | "afflict" | "blocks" | "crits";

export interface TrialObjective {
  kind: TrialObjectiveKind;
  count: number;
  label: string;
}

export interface TrialDefinition {
  classId: ClassId;
  tier: MartialRankTier;
  trainer: NpcId;
  /** "Trial of the Primordial Adept". */
  title: string;
  /** What the trainer says as it begins. */
  intro: string;
  objectives: TrialObjective[];
  /** Seconds to finish everything in. */
  timeLimit: number;
  /** Each wave comes once the last is down; the echo comes last. */
  waves: Array<Record<string, number>>;
  /** The trainer's echo: the trial's final foe. */
  echo: string;
  /** Foes are as strong as on this Terra floor (the one a Legend at the XP gate is expected to fight on). */
  floor: number;
  hpScale: number;
  damageScale: number;
  /** Own-class skills the Legend must know to register. */
  skillsNeeded: number;
  /** The path chosen so far that this rank expects (canon: trials are specific to class and path). */
  needsSubclass: boolean;
  needsBranch: boolean;
}

/** The sparring ring at each trainer's training ground (town coordinates), clear of buildings. */
export interface TrialRing {
  x: number;
  z: number;
  r: number;
}

/**
 * Open ground near each training ground, found from the town layout (a test
 * keeps them clear). The capital's small props inside a ring (lamps, barrels,
 * benches) are set aside while a trial runs.
 */
export const TRIAL_RINGS: Record<"kaelan" | "thalorin" | "rorik", TrialRing> = {
  kaelan: { x: -5.9, z: -6.2, r: 6 },
  // The Mage Tower stands close to its neighbours: the clear ground beside it is smaller.
  thalorin: { x: 26.2, z: -1.5, r: 5 },
  // Beside the Combat Training Ground's fenced yard, on the open ground towards the plaza.
  rorik: { x: 15.5, z: -0.2, r: 5.5 },
};

/** The ring as a fight's floor, in its own coordinates (its middle is 0, 0): open ground, nothing in the way. */
export function ringArena(r: number): Arena {
  return {
    floor: 1,
    layout: "hall",
    halfW: r,
    halfD: r,
    tiles: [],
    walls: [],
    props: [],
    solids: [],
    boxes: [],
    spikes: [],
    // The Legend enters at the south edge, facing the middle.
    start: { x: 0, z: r - 1.2, rotY: Math.PI },
    exit: { x: 0, z: -r },
    spawns: [],
    chest: { x: 0, z: 0 },
    sealedDoor: null,
  };
}

/** Props smaller than this (blocker radius) inside a ring are set aside during a trial. */
export const RING_PROP_RADIUS = 0.6;

export const TRIAL_TUNING = {
  /** Foes' HP and damage against the matching Terra floor (a trial is fought alone). */
  hp: 1.3,
  damage: 1,
  /** Seconds at the first trial, and more for each tier above. */
  baseTime: 150,
  timePerTier: 15,
  /** A trial that began this long ago and never finished counts as failed (a lost connection). */
  staleMs: 15 * 60_000,
  /** HP and mana are full when it starts; falling ends it (no Revival Charm in a trial). */
} as const;

const FOES: Record<"kaelan" | "thalorin" | "rorik", { first: string; second: string; echo: string }> = {
  kaelan: { first: "blade-construct", second: "bulwark-construct", echo: "echo-kaelan" },
  thalorin: { first: "arcane-construct", second: "mana-wisp", echo: "echo-thalorin" },
  rorik: { first: "drill-construct", second: "bolt-construct", echo: "echo-rorik" },
};

/** What each class's trials ask for at ranks 2–5; higher ranks ask for one more of each per rank. */
const ASKS: Record<ClassId, Array<Partial<Record<TrialObjectiveKind, number>>>> = {
  // Swordsmen hold the line: skills, staggering foes, turning blows aside.
  swordsman: [{ skills: 2 }, { skills: 2, control: 3 }, { skills: 3, blocks: 3 }, { skills: 3, control: 5, blocks: 4 }],
  // Mages shape the field with their element: burning, chilling, stunning, cursing (whatever their element does).
  mage: [{ skills: 2 }, { skills: 2, afflict: 4 }, { skills: 3, afflict: 8 }, { skills: 4, afflict: 12 }],
  // Merchants: gadgets, traps and luck-driven crits (CLAUDE.md).
  merchant: [{ skills: 2 }, { skills: 2, crits: 4 }, { skills: 3, control: 3, crits: 6 }, { skills: 4, control: 4, crits: 8 }],
};

const OBJECTIVE_ORDER: TrialObjectiveKind[] = ["skills", "control", "afflict", "blocks", "crits"];

export function objectiveLabel(kind: TrialObjectiveKind, count: number): string {
  switch (kind) {
    case "skills":
      return `Use ${count} different skills`;
    case "control":
      return `Stun, freeze, root or taunt foes ${count} times`;
    case "afflict":
      return `Burn, chill, freeze, stun, root or curse foes ${count} times`;
    case "blocks":
      return `Turn aside ${count} blows (guard, shield or parry)`;
    case "crits":
      return `Land ${count} critical hits`;
  }
}

const TRIAL_INTROS: Record<"kaelan" | "thalorin" | "rorik", string> = {
  kaelan: "Steel answers steel. Show me you have earned the next step.",
  thalorin: "The mana listens to those who have learned to speak to it. Speak.",
  rorik: "On the field, nobody waits for you to be ready. Begin.",
};

/** The trial for reaching `tier` (2–10). */
export function trialFor(classId: ClassId, tier: MartialRankTier): TrialDefinition {
  const trainer = CLASS_TRAINER[classId];
  const step = nextRankStep(tier - 1)!;
  const base = ASKS[classId][Math.min(tier, 5) - 2] ?? {};
  const extra = Math.max(0, tier - 5);
  const objectives = OBJECTIVE_ORDER.filter((k) => base[k]).map((k) => {
    // Never more than six different skills: a trial tests range, not owning every skill there is.
    const count = k === "skills" ? Math.min(6, base[k]! + extra) : base[k]! + extra;
    return { kind: k, count, label: objectiveLabel(k, count) };
  });
  const floor = expectedFloorForLevel(step.level);
  const plan = floorPlan(floor);
  const foes = FOES[trainer];
  return {
    classId,
    tier,
    trainer,
    title: `Trial of the ${getMartialRank(tier)!.name}`,
    intro: TRIAL_INTROS[trainer],
    objectives,
    timeLimit: TRIAL_TUNING.baseTime + TRIAL_TUNING.timePerTier * (tier - 2),
    waves: [
      { [foes.first]: 2 + Math.floor(tier / 3) },
      { [foes.first]: 1 + Math.floor(tier / 4), [foes.second]: 1 + Math.floor(tier / 3) },
    ],
    echo: foes.echo,
    floor,
    hpScale: plan.hpScale * TRIAL_TUNING.hp,
    damageScale: plan.damageScale * TRIAL_TUNING.damage,
    skillsNeeded: objectives.find((o) => o.kind === "skills")?.count ?? 2,
    needsSubclass: tier >= 3,
    needsBranch: tier >= 4,
  };
}

/** How many of their own class's skills (path and rank skills included; not the Church's) a Legend knows. */
export function classSkillsKnown(classId: ClassId, skills: string[]): number {
  return skills.filter((id) => {
    const s = SKILLS[id];
    return s && !s.retired && s.classId === classId && skillForClass(s, classId);
  }).length;
}

/** An attempt under way that will never finish (the Legend lost the connection long ago). */
export function staleAttempt(p: Pick<ProgressDoc, "rankTrial">, now: number): boolean {
  const a = p.rankTrial?.active;
  return !!a && now - a.startedAt > TRIAL_TUNING.staleMs;
}

export type TrialCheck = { ok: true; step: RankStep; trial: TrialDefinition } | { ok: false; error: string; step?: RankStep };

/**
 * Can this Legend register for their next rank trial now? Canon's three
 * conditions (XP, trial, fee) plus the retry cooldown, and what the trial
 * expects them to know. Shared by the server's check and the trainer's panel.
 */
export function trialCheck(
  p: Pick<ProgressDoc, "martialRank" | "xp" | "nexium" | "skills" | "subclass" | "branch" | "rankTrial">,
  classId: ClassId,
  now: number,
): TrialCheck {
  const step = nextRankStep(p.martialRank);
  if (!step) return { ok: false, error: "You hold the highest rank there is." };
  const trial = trialFor(classId, step.tier);
  const trainer = shortName(trial.trainer);
  if (p.rankTrial?.active && !staleAttempt(p, now)) return { ok: false, error: "Your trial is already under way.", step };
  if (p.xp < step.xp) return { ok: false, error: `Gather ${step.xp.toLocaleString()} XP first (level ${step.level}).`, step };
  const retryAt = p.rankTrial?.tier === step.tier ? p.rankTrial.retryAt : 0;
  if (retryAt > now) {
    const mins = Math.ceil((retryAt - now) / 60_000);
    return { ok: false, error: `${trainer} will test you again in ${mins} minute${mins === 1 ? "" : "s"}.`, step };
  }
  if (trial.needsSubclass && !p.subclass) return { ok: false, error: `Choose your path (a ${CLASSES[classId].name} subclass) first.`, step };
  if (trial.needsBranch && !p.branch) return { ok: false, error: "Choose the branch of your path first.", step };
  const known = classSkillsKnown(classId, p.skills);
  if (known < trial.skillsNeeded)
    return { ok: false, error: `Learn at least ${trial.skillsNeeded} ${CLASSES[classId].name} skills first (you know ${known}).`, step };
  if (p.nexium < step.fee) return { ok: false, error: `The trial's fee is ${step.fee.toLocaleString()} Nexium.`, step };
  return { ok: true, step, trial };
}

const SHORT: Record<string, string> = { kaelan: "Kaelan", thalorin: "Thalorin", rorik: "Commander Rorik" };
export const shortName = (npc: NpcId) => SHORT[npc] ?? npc;

/* ---------- Protocol ---------- */

/** Room name for the trial ring. */
export const TRIAL_ROOM = "trial";

export const RANK_MESSAGES = {
  /** Client → capital: register for the next rank's trial (pays the fee). Answer: BeginTrialResponse. */
  begin: "rank:begin",
  /** Client → capital: choose a subclass or a branch. Answer: ChoosePathResponse. */
  choose: "rank:choose",
  /** Capital → client: a rank to present (the ceremony), when the Legend is back. */
  ceremony: "rank:ceremony",
  /** Client → capital: the ceremony was seen. */
  ceremonySeen: "rank:ceremonySeen",
  /** Capital → everyone: someone was presented a new rank (others see the light). */
  rankedUp: "rank:rankedUp",
} as const;

export const TRIAL_MESSAGES = {
  /** Room → client: the trial, its objectives and the trainer's lines (TrialWelcome). Also a request (client → room) before the hello. */
  welcome: "trial:welcome",
  /** Room → client: objective progress, time left, the trainer's commentary (TrialProgress). */
  progress: "trial:progress",
  /** Room → client: passed or failed (TrialResult). */
  result: "trial:result",
  /** Client → room: give up (counts as a failure; canon: the fee isn't refunded). */
  yield: "trial:yield",
} as const;

export interface BeginTrialRequest {
  requestId: string;
}

export type BeginTrialResponse =
  | { ok: true; ticket: string; tier: MartialRankTier; fee: number; nexium: number }
  | { ok: false; error: string };

export interface ChoosePathRequest {
  requestId: string;
  subclass?: string;
  branch?: string;
}

export type ChoosePathResponse = { ok: true; subclass?: string; branch?: string } | { ok: false; error: string };

export interface CeremonyMessage {
  tier: MartialRankTier;
  trainer: NpcId;
  /** What the trainer says, line by line. */
  lines: string[];
  /** A subclass (or branch) can now be chosen. */
  unlocks: "subclass" | "branch" | null;
}

export interface RankedUpMessage {
  /** The Legend's presence id. */
  id: string;
  name: string;
  tier: MartialRankTier;
}

export interface TrialJoinOptions {
  ticket: string;
  idToken?: string;
}

export interface TrialWelcome {
  trial: TrialDefinition;
  ring: TrialRing;
  /** Server time it started, and when it runs out (epoch ms). */
  startedAt: number;
  endsAt: number;
  /** Seconds left on the trial's clock when this was sent (the clock starts once the Legend is in the ring). */
  left: number;
}

export interface TrialProgress {
  /** Objective kind → count so far. */
  done: Partial<Record<TrialObjectiveKind, number>>;
  /** Waves cleared (0–2), and whether the echo has fallen. */
  wave: number;
  echoDown: boolean;
  /** A line from the trainer (a wave cleared, an objective met, time running short). */
  say?: string;
}

export interface TrialResult {
  passed: boolean;
  tier: MartialRankTier;
  /** Why it ended, in the trainer's words. */
  reason: string;
  /** Failed: when they may try again (epoch ms). */
  retryAt?: number;
  failures?: number;
}

/** What the trainer says when presenting each rank (placeholders; canon gives no ceremony text). */
export function ceremonyLines(classId: ClassId, tier: MartialRankTier, trainer: NpcId): string[] {
  const rank = getMartialRank(tier)!.name;
  const who = shortName(trainer);
  const opener: Record<string, string> = {
    kaelan: "Kneel, and rise again.",
    thalorin: "The Tower bears witness.",
    rorik: "Fall in. Eyes front.",
  };
  return [
    opener[trainer] ?? "Step forward.",
    `By the authority of the Nexus and in the name of the ${trainer === "kaelan" ? "Swordmaster's Guild" : trainer === "thalorin" ? "Mage Tower" : "Combat Training Ground"}, I, ${who}, name you ${rank}.`,
    tier === 2
      ? `A ${CLASSES[classId].name} at this rank may choose their path. Choose well: it is yours for good.`
      : tier === 3
        ? "Your path now branches. Choose the way you will walk it."
        : "New techniques are yours to learn. Come and train when you are ready.",
  ];
}
