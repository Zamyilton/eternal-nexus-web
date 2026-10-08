"use client";

// Martial Arts ranks in the capital: the rank tab at a class trainer (where
// a Legend stands, what the next rank asks for, the trial and its fee), the
// path chooser (subclass, then branch: a permanent choice), and the ceremony
// when the trainer presents a rank passed in a trial. The server decides
// everything; this shows it and asks.

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import {
  BRANCH_PERKS,
  CLASSES,
  CLASS_TRAINER,
  MARTIAL_RANKS,
  NPCS,
  SKILL_LIST,
  SUBCLASS_PERKS,
  STATS,
  branchBlock,
  classSkillsKnown,
  getMartialRank,
  nextRankStep,
  pathTitle,
  subclassBlock,
  subclassDef,
  trialCheck,
  trialFor,
  type AppearanceRecipe,
  type BranchId,
  type CeremonyMessage,
  type ClassId,
  type GearLookRecipe,
  type NpcId,
  type PathPerk,
  type ProgressDoc,
  type SubclassId,
} from "@eternal-nexus/shared";
import type { HubConnection } from "@/lib/hub";

const CreatorStage = dynamic(() => import("./CreatorStage"), { ssr: false });

/** What a path's off-hand piece is called, for the choice screen. */
const OFFHAND_NAMES: Record<string, string> = {
  shield_badge_color: "a crested shield",
  shield_spikes_color: "a spiked shield",
  dagger: "a parrying dagger",
  axe_1handed: "a hand axe",
  wand: "a focus wand",
  spellbook_closed: "a ledger",
  spellbook_open: "an open tome",
  arrow_crossbow_bundle: "a bundle of bolts",
  mug_full: "a tankard",
};

function lookLine(perk: PathPerk): string {
  const bits = [perk.look.offhand ? `Carries ${OFFHAND_NAMES[perk.look.offhand] ?? "a new off-hand piece"}` : "Keeps their hands free"];
  if (perk.look.head === "hood") bits.push("wears a hood");
  return `${bits.join(" and ")}, with an aura of its colour.`;
}

function growthLine(perk: PathPerk): string | null {
  const g = Object.entries(perk.growth);
  if (!g.length) return null;
  return `Grows ${g.map(([id, k]) => `${STATS[id as keyof typeof STATS]?.name ?? id} ×${k}`).join(", ")} per point (canon).`;
}

const minutes = (ms: number) => {
  const m = Math.ceil(ms / 60_000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};

/** "Primordial Adept · Knight" (rank, then path). */
export function rankTitle(classId: ClassId, p: Pick<ProgressDoc, "martialRank" | "subclass" | "branch">): string {
  const rank = getMartialRank(p.martialRank)?.name ?? "Novice Channeler";
  const path = pathTitle(classId, p);
  return path ? `${rank} · ${path}` : rank;
}

/* ---------- The rank tab ---------- */

export function RankTab({
  npcId,
  classId,
  progress,
  hub,
  online,
  onTicket,
  onChoosePath,
}: {
  npcId: NpcId;
  classId: ClassId;
  progress: ProgressDoc;
  hub: HubConnection | null;
  online: boolean;
  onTicket: (ticket: string) => void;
  onChoosePath: (kind: "subclass" | "branch") => void;
}) {
  const trainer = CLASS_TRAINER[classId];
  const [now, setNow] = useState(() => Date.now());
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (npcId !== trainer) {
    return (
      <p className="hub-note">
        {NPCS[npcId].name} doesn&apos;t test {CLASSES[classId].name}s. Your rank trials are run by {NPCS[trainer].name} ({NPCS[trainer].title}).
      </p>
    );
  }

  const step = nextRankStep(progress.martialRank);
  const check = trialCheck(progress, classId, now);
  const trial = step ? trialFor(classId, step.tier) : null;
  const sub = subclassDef(classId, progress.subclass);
  const canSubclass = !progress.subclass && CLASSES[classId].subclasses.some((s) => !subclassBlock(classId, progress.martialRank, progress, s.id));
  const canBranch = Boolean(sub) && !progress.branch && sub!.branches.some((b) => !branchBlock(classId, progress.martialRank, progress, b.id, progress.magic));
  const known = classSkillsKnown(classId, progress.skills);
  const retryAt = progress.rankTrial && step && progress.rankTrial.tier === step.tier ? progress.rankTrial.retryAt : 0;

  const begin = async () => {
    if (!hub || busy) return;
    setBusy(true);
    setError(null);
    const res = await hub.beginTrial();
    setBusy(false);
    setConfirm(false);
    if (res.ok) onTicket(res.ticket);
    else setError(res.error);
  };

  return (
    <div className="rank-tab">
      <div className="rank-now">
        <div className="kicker">Martial Arts rank · {progress.martialRank} of 10</div>
        <div className="rank-name">{getMartialRank(progress.martialRank)?.name}</div>
        <div className="muted small">{pathTitle(classId, progress) || "No path chosen yet"}</div>
        <ol className="rank-ladder" aria-label="The ten ranks">
          {MARTIAL_RANKS.map((r) => (
            <li key={r.tier} className={r.tier < progress.martialRank ? "is-done" : r.tier === progress.martialRank ? "is-now" : ""} title={r.name} />
          ))}
        </ol>
      </div>

      {(canSubclass || canBranch) && (
        <div className="rank-path-call">
          <p>{canSubclass ? `As a ${getMartialRank(progress.martialRank)?.name}, you may choose your path.` : "Your path now branches."}</p>
          <button type="button" className="btn btn-gold" disabled={!online} onClick={() => onChoosePath(canSubclass ? "subclass" : "branch")}>
            {canSubclass ? "Choose your path" : "Choose your branch"}
          </button>
        </div>
      )}

      {step && trial ? (
        <section className="rank-next">
          <h3 className="hub-sub">Next: {getMartialRank(step.tier)?.name}</h3>
          <ul className="rank-reqs">
            <Req ok={progress.xp >= step.xp} label={`XP: ${progress.xp.toLocaleString()} / ${step.xp.toLocaleString()} (about level ${step.level})`} />
            <Req ok={known >= trial.skillsNeeded} label={`${CLASSES[classId].name} skills known: ${known} / ${trial.skillsNeeded}`} />
            {trial.needsSubclass && <Req ok={Boolean(progress.subclass)} label="A subclass chosen" />}
            {trial.needsBranch && <Req ok={Boolean(progress.branch)} label="A branch chosen" />}
            <Req ok={progress.nexium >= step.fee} label={`Fee: ◈ ${step.fee.toLocaleString()} (paid to register; not refunded, pass or fail)`} />
            {retryAt > now && <Req ok={false} label={`Next attempt in ${minutes(retryAt - now)} (${progress.rankTrial?.failures ?? 0} failed so far)`} />}
          </ul>
          <div className="rank-trial">
            <div className="rank-trial-title">{trial.title}</div>
            <p className="muted small">
              In the ring at the {NPCS[trainer].title}: two waves of {NPCS[trainer].name.split(" ").pop()}&apos;s constructs, then their echo, within{" "}
              {Math.round(trial.timeLimit / 60)} minutes. Show:
            </p>
            <ul className="rank-objectives">
              {trial.objectives.map((o) => (
                <li key={o.kind}>{o.label}</li>
              ))}
            </ul>
            <p className="muted small">Fall, run out of time or leave the ring and the attempt fails; each failure lengthens the wait before the next.</p>
          </div>
          {confirm ? (
            <div className="rank-confirm" role="alertdialog" aria-label="Begin the trial">
              <p>
                Pay <strong>◈ {step.fee.toLocaleString()}</strong> and step into the ring? The fee isn&apos;t refunded, pass or fail.
              </p>
              <div className="row">
                <button type="button" className="btn btn-gold" disabled={busy || !online} onClick={begin}>
                  {busy ? "Registering…" : "Begin the trial"}
                </button>
                <button type="button" className="btn btn-small" onClick={() => setConfirm(false)}>
                  Not yet
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn-gold" disabled={!check.ok || !online} onClick={() => setConfirm(true)}>
              Register for the trial
            </button>
          )}
          {!check.ok && <p className="hub-row-why">{check.error}</p>}
          {error && <p className="hub-msg hub-msg-err">{error}</p>}
        </section>
      ) : (
        <p className="hub-note">You hold the highest rank there is.</p>
      )}
    </div>
  );
}

function Req({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li className={ok ? "is-ok" : "is-not"}>
      <span aria-hidden="true">{ok ? "✓" : "·"}</span> {label}
    </li>
  );
}

/* ---------- Choosing a path ---------- */

interface PathOption {
  id: string;
  name: string;
  description: string;
  perk: PathPerk;
  /** Why it can't be chosen (null: it can). */
  block: string | null;
  skills: Array<{ name: string; rank?: number; description: string }>;
  gear: GearLookRecipe;
}

function optionsFor(kind: "subclass" | "branch", classId: ClassId, progress: ProgressDoc): PathOption[] {
  if (kind === "subclass")
    return CLASSES[classId].subclasses.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      perk: SUBCLASS_PERKS[s.id],
      block: subclassBlock(classId, progress.martialRank, progress, s.id),
      skills: SKILL_LIST.filter((k) => k.subclass === s.id || s.branches.some((b) => b.id === k.branch)).map((k) => ({
        name: k.branch ? `${k.name} (${s.branches.find((b) => b.id === k.branch)!.name})` : k.name,
        rank: k.rank,
        description: k.description,
      })),
      gear: { s: s.id },
    }));
  const sub = subclassDef(classId, progress.subclass)!;
  return sub.branches.map((b) => ({
    id: b.id,
    name: b.name,
    description: b.description,
    perk: BRANCH_PERKS[b.id],
    block: branchBlock(classId, progress.martialRank, progress, b.id, progress.magic),
    skills: [
      ...SKILL_LIST.filter((k) => k.branch === b.id).map((k) => ({ name: k.name, rank: k.rank, description: k.description })),
      ...b.keyAbilities.filter((n) => !SKILL_LIST.some((k) => k.branch === b.id && k.name === n)).map((n) => ({ name: n, description: "Canon key ability: your element's spell, stronger on this branch." })),
    ],
    gear: { s: sub.id, br: b.id },
  }));
}

export function PathChooser({
  kind,
  classId,
  progress,
  recipe,
  hub,
  preview,
  onClose,
}: {
  kind: "subclass" | "branch";
  classId: ClassId;
  progress: ProgressDoc;
  recipe: AppearanceRecipe;
  hub: HubConnection | null;
  /** Show the 3D preview (off in the 2D view). */
  preview: boolean;
  onClose: (chose: string | null) => void;
}) {
  const options = useMemo(() => optionsFor(kind, classId, progress), [kind, classId, progress]);
  const [sel, setSel] = useState(() => options.find((o) => !o.block)?.id ?? options[0]!.id);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opt = options.find((o) => o.id === sel)!;
  const growth = growthLine(opt.perk);

  const choose = async () => {
    if (!hub || busy || opt.block) return;
    setBusy(true);
    setError(null);
    const res = await hub.choosePath(kind === "subclass" ? { subclass: opt.id } : { branch: opt.id });
    setBusy(false);
    if (res.ok) onClose(opt.name);
    else setError(res.error);
  };

  return (
    <div className="path-chooser" role="dialog" aria-label={kind === "subclass" ? "Choose your path" : "Choose your branch"}>
      <div className="path-chooser-head">
        <div>
          <div className="kicker">{CLASSES[classId].name} · {kind === "subclass" ? "Choose your path" : `The ${subclassDef(classId, progress.subclass)?.name} path branches`}</div>
          <h2>{kind === "subclass" ? "Which way will you walk?" : "Choose your branch"}</h2>
        </div>
        <button type="button" className="btn btn-small" onClick={() => onClose(null)}>
          Later
        </button>
      </div>
      <div className="path-options" role="tablist">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="tab"
            aria-selected={o.id === sel}
            className={`path-option${o.id === sel ? " is-on" : ""}${o.block ? " is-locked" : ""}`}
            style={{ ["--path" as string]: o.perk.look.color }}
            onClick={() => {
              setSel(o.id);
              setSure(false);
            }}
          >
            <span className="path-option-name">{o.name}</span>
            {o.block && <span className="path-option-lock">{o.block}</span>}
          </button>
        ))}
      </div>
      <div className="path-detail" style={{ ["--path" as string]: opt.perk.look.color }}>
        {preview && (
          <div className="path-preview">
            <CreatorStage recipe={recipe} classId={classId} gear={opt.gear} glow={opt.perk.look.color} />
          </div>
        )}
        <div className="path-text">
          <h3>{opt.name}</h3>
          <p className="small">{opt.description}</p>
          <ul className="path-passives">
            {growth && <li>{growth}</li>}
            {opt.perk.passive.filter((p) => !p.includes("(canon)") || !growth).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <p className="muted small">{lookLine(opt.perk)}</p>
          {opt.skills.length > 0 && (
            <>
              <h4 className="hub-sub">Skills it opens (learned from {NPCS[CLASS_TRAINER[classId]].name.split(" ").pop()} for Nexium)</h4>
              <ul className="path-skills">
                {opt.skills.map((k) => (
                  <li key={k.name}>
                    <strong>{k.name}</strong>
                    {k.rank ? <span className="muted small"> · rank {k.rank}</span> : null}
                    <div className="muted small">{k.description}</div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
      <div className="path-actions">
        {sure ? (
          <>
            <p className="small">This is for good: only the owner can undo a path. Walk the path of the {opt.name}?</p>
            <button type="button" className="btn btn-gold" disabled={busy || !hub} onClick={choose}>
              {busy ? "Choosing…" : `I am a ${opt.name}`}
            </button>
            <button type="button" className="btn btn-small" onClick={() => setSure(false)}>
              Let me think
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-gold" disabled={Boolean(opt.block) || !hub} onClick={() => setSure(true)}>
            Choose the {opt.name}
          </button>
        )}
        {error && <p className="hub-msg hub-msg-err">{error}</p>}
      </div>
    </div>
  );
}

/* ---------- The ceremony ---------- */

/**
 * The trainer presents the rank: their words one line at a time, then the
 * rank's name. (The light on the Legend and the chat announcement come from
 * the server's rankedUp and the scene.)
 */
export function CeremonyOverlay({ ceremony, onDone }: { ceremony: CeremonyMessage; onDone: (choosePath: boolean) => void }) {
  const [shown, setShown] = useState(1);
  const all = ceremony.lines.length + 1;
  useEffect(() => {
    if (shown >= all) return;
    const t = setTimeout(() => setShown((n) => n + 1), 2200);
    return () => clearTimeout(t);
  }, [shown, all]);
  const rank = getMartialRank(ceremony.tier)!;
  const done = shown >= all;
  return (
    <div className="ceremony" role="dialog" aria-label={`You are now ${rank.name}`} onClick={() => setShown(all)}>
      <div className="ceremony-card">
        <div className="kicker">{NPCS[ceremony.trainer].name}</div>
        {ceremony.lines.slice(0, shown).map((l, i) => (
          <p key={i} className="ceremony-line">
            &ldquo;{l}&rdquo;
          </p>
        ))}
        {done && (
          <>
            <div className="ceremony-rank">{rank.name}</div>
            <div className="muted small">Martial Arts rank {ceremony.tier} of 10</div>
            <div className="row">
              {ceremony.unlocks && (
                <button type="button" className="btn btn-gold" onClick={() => onDone(true)}>
                  {ceremony.unlocks === "subclass" ? "Choose your path" : "Choose your branch"}
                </button>
              )}
              <button type="button" className={ceremony.unlocks ? "btn btn-small" : "btn btn-gold"} onClick={() => onDone(false)}>
                Rise
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export const subclassOrBranch = (p: { subclass?: SubclassId; branch?: BranchId }) => (p.subclass ? (p.branch ? "branch" : "subclass") : null);
