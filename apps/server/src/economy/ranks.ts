// Martial Arts ranks as pure rules (the store runs them in a transaction):
// registering for a rank trial (canon: the fee is paid to register and isn't
// refunded), its result (a rank passed, or a failure and a longer cooldown),
// choosing a subclass and a branch (paths.ts), and the owner's rank tool.

import {
  SKILLS,
  STAT_IDS,
  allocGain,
  branchBlock,
  getMartialRank,
  learnBlock,
  staleAttempt,
  subclassBlock,
  trialCheck,
  trialCooldownMs,
  CLASSES,
  type ClassId,
  type MartialRankTier,
  type PathChoice,
  type ProgressDoc,
  type SubclassId,
  type BranchId,
  GEAR,
  canEquip,
} from "@eternal-nexus/shared";
import type { Outcome } from "./rules";

const clone = (p: ProgressDoc): ProgressDoc => structuredClone(p);
const refuse = (error: string): Outcome => ({ ok: false, error });
const unchanged = (p: ProgressDoc): Outcome => ({ ok: true, progress: p, changed: false });

const pathOf = (p: ProgressDoc): PathChoice => ({
  ...(p.subclass ? { subclass: p.subclass } : {}),
  ...(p.branch ? { branch: p.branch } : {}),
});

/** Placed points are worth what the new path grows them at (canon: Guardians grow Defense at double the rate…). */
function regrow(p: ProgressDoc, classId: ClassId, before: PathChoice) {
  const after = pathOf(p);
  for (const id of STAT_IDS) p.stats[id] += allocGain(classId, id, p.alloc[id], after) - allocGain(classId, id, p.alloc[id], before);
}

/** An attempt that never came back (a lost connection long ago) counts as a failed one. */
function settleStale(p: ProgressDoc, now: number) {
  const t = p.rankTrial;
  if (!t?.active || !staleAttempt(p, now)) return;
  const failures = t.failures + 1;
  p.rankTrial = { tier: t.tier, failures, retryAt: t.active.startedAt + trialCooldownMs(failures) };
}

/**
 * Registers for the next rank's trial: canon's XP threshold and the retry
 * cooldown are checked, the fee is paid (non-refundable, canon) and the
 * attempt begins. The room then runs it under `attemptId`.
 */
export function beginTrialRule(
  current: ProgressDoc,
  classId: ClassId,
  attemptId: string,
  now: number,
): Outcome & { tier?: MartialRankTier; fee?: number } {
  const p = clone(current);
  settleStale(p, now);
  const check = trialCheck(p, classId, now);
  if (!check.ok) return refuse(check.error);
  const { step } = check;
  p.nexium -= step.fee;
  p.rankTrial = {
    tier: step.tier,
    failures: p.rankTrial?.tier === step.tier ? p.rankTrial.failures : 0,
    retryAt: 0,
    active: { id: attemptId, startedAt: now },
  };
  return {
    ok: true,
    progress: p,
    changed: true,
    tier: step.tier,
    fee: step.fee,
    entry: { kind: "rank-trial", ref: `rank-${step.tier}`, quantity: 1, nexium: -step.fee, balanceAfter: p.nexium },
  };
}

/**
 * The trial's result. Passed: the new rank, and a ceremony to come. Failed:
 * one more failure, and a longer wait before the next try (canon). An attempt
 * that isn't the one under way (already settled) changes nothing.
 */
export function finishTrialRule(
  current: ProgressDoc,
  attemptId: string,
  passed: boolean,
  now: number,
): Outcome & { tier?: MartialRankTier; retryAt?: number; failures?: number } {
  const t = current.rankTrial;
  if (!t?.active || t.active.id !== attemptId) return unchanged(current);
  const p = clone(current);
  if (passed) {
    p.martialRank = t.tier;
    delete p.rankTrial;
    p.ceremony = { tier: t.tier, at: now };
    return { ok: true, progress: p, changed: true, tier: t.tier };
  }
  const failures = t.failures + 1;
  const retryAt = now + trialCooldownMs(failures);
  p.rankTrial = { tier: t.tier, failures, retryAt };
  return { ok: true, progress: p, changed: true, tier: t.tier, retryAt, failures };
}

/** Chooses a subclass, or a branch of it (paths.ts): permanent, and the path's growth applies to every placed point. */
export function choosePathRule(current: ProgressDoc, classId: ClassId, req: { subclass?: unknown; branch?: unknown }): Outcome {
  const before = pathOf(current);
  const p = clone(current);
  if (req.subclass !== undefined) {
    const why = subclassBlock(classId, current.martialRank, before, req.subclass);
    if (why) return refuse(why);
    p.subclass = req.subclass as SubclassId;
  } else if (req.branch !== undefined) {
    const why = branchBlock(classId, current.martialRank, before, req.branch, current.magic);
    if (why) return refuse(why);
    p.branch = req.branch as BranchId;
  } else return refuse("Choose a subclass or a branch.");
  regrow(p, classId, before);
  return { ok: true, progress: p, changed: true };
}

/** The ceremony was seen: it isn't shown again. */
export function ceremonySeenRule(current: ProgressDoc): Outcome {
  if (!current.ceremony) return unchanged(current);
  const p = clone(current);
  delete p.ceremony;
  return { ok: true, progress: p, changed: true };
}

export interface RankChangeSummary {
  from: MartialRankTier;
  to: MartialRankTier;
  /** Path choices undone because the new rank is below where they unlock. */
  pathCleared: string[];
  /** Skills the Legend can no longer hold at this rank and path, refunded in full. */
  skillsRemoved: string[];
  skillRefund: number;
}

/**
 * Drops what a Legend can no longer hold at their rank and path: a subclass or
 * branch below its unlock rank, and skills that need a higher rank or another
 * path (each refunded in full). Returns what changed.
 */
export function fitRankAndPath(p: ProgressDoc, classId: ClassId): Omit<RankChangeSummary, "from" | "to"> {
  const before = pathOf(p);
  const pathCleared: string[] = [];
  const sub = CLASSES[classId].subclasses.find((s) => s.id === p.subclass);
  if (p.subclass && (!sub || p.martialRank < sub.unlockRankTier)) {
    pathCleared.push(sub?.name ?? p.subclass);
    delete p.subclass;
  }
  if (p.branch && (!p.subclass || !sub || p.martialRank < sub.branchUnlockRankTier || !sub.branches.some((b) => b.id === p.branch))) {
    pathCleared.push(sub?.branches.find((b) => b.id === p.branch)?.name ?? p.branch);
    delete p.branch;
  }
  regrow(p, classId, before);
  const skillsRemoved: string[] = [];
  let skillRefund = 0;
  const keep: string[] = [];
  for (const id of p.skills) {
    const s = SKILLS[id];
    if (!s || (!s.rank && !s.subclass && !s.branch)) {
      keep.push(id);
      continue;
    }
    // Would they still be allowed to learn it (ignoring "already known")?
    const why = learnBlock(s, classId, { ...p, skills: [], level: Math.max(p.level, s.level ?? 1) });
    if (why) {
      skillsRemoved.push(s.name);
      skillRefund += s.price;
    } else keep.push(id);
  }
  p.skills = keep;
  if (p.skillBar) p.skillBar = p.skillBar.map((id) => (id && !keep.includes(id) ? "" : id));
  p.nexium += skillRefund;
  return { pathCleared, skillsRemoved, skillRefund };
}

/**
 * Owner tool: sets a Legend's Martial Arts rank (testing, or putting right a
 * mistake). Going down undoes what the lower rank can't hold (path choices,
 * skills, each skill refunded); the trial cooldown is cleared either way.
 */
export function adminRankRule(current: ProgressDoc, classId: ClassId, tier: unknown, byUid: string): Outcome & { summary?: RankChangeSummary } {
  if (typeof tier !== "number" || !Number.isInteger(tier) || !getMartialRank(tier)) return refuse("Choose a rank from 1 to 10.");
  const from = current.martialRank;
  const p = clone(current);
  p.martialRank = tier as MartialRankTier;
  delete p.rankTrial;
  if (p.ceremony && p.ceremony.tier > tier) delete p.ceremony;
  const fit = fitRankAndPath(p, classId);
  // Downgrading rank cannot leave a restricted grimoire actively equipped.
  for (const [slot, id] of Object.entries(p.equipped)) {
    const inst = p.gear.find((g) => g.id === id);
    const base = inst ? GEAR[inst.base] : undefined;
    if (base && canEquip(base, classId, p.level, p.martialRank))
      delete p.equipped[slot as keyof typeof p.equipped];
  }
  const changed = from !== tier || fit.pathCleared.length > 0 || fit.skillsRemoved.length > 0 || !!current.rankTrial;
  if (!changed) return refuse("They're already that rank.");
  return {
    ok: true,
    progress: p,
    changed: true,
    summary: { from, to: tier as MartialRankTier, ...fit },
    entry: { kind: "admin", ref: `rank:${from}->${tier}:${byUid}`, quantity: 1, nexium: fit.skillRefund, balanceAfter: p.nexium },
  };
}
