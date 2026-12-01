"use client";

// Magic UI: the elemental affinity picker (character creator, the first visit
// to Aetheria, Thalorin), mastery bars (stats panel, Thalorin) and the skill
// bar editor (Bag, Terra's stats panel). Every change goes to the server,
// which decides (magic.ts, skillBar.ts); these only show and ask.

import { useState } from "react";
import {
  ELEMENT_IDS,
  ELEMENTS,
  MASTERY_TIERS,
  POTION_HP,
  POTION_MANA,
  SKILL_BAR_SLOTS,
  SKILLS,
  canChooseAffinity,
  elementSpells,
  magicOf,
  masteryProgress,
  skillBarOf,
  skillAllowed,
  skillLevel,
  usesToNext,
  type ActionId,
  type ClassId,
  type ElementId,
  type HubResponse,
  type MagicProgress,
  type ProgressDoc,
} from "@eternal-nexus/shared";
import { KeyLabel } from "./KeyLabel";

/** Where the creator leaves a new Mage's chosen element until Aetheria sends it to the server. */
export const PENDING_AFFINITY_KEY = "en:affinity";

export function readPendingAffinity(): ElementId | null {
  try {
    const v = sessionStorage.getItem(PENDING_AFFINITY_KEY);
    return v && (ELEMENT_IDS as readonly string[]).includes(v) ? (v as ElementId) : null;
  } catch {
    return null;
  }
}

export function setPendingAffinity(element: ElementId | null) {
  try {
    if (element) sessionStorage.setItem(PENDING_AFFINITY_KEY, element);
    else sessionStorage.removeItem(PENDING_AFFINITY_KEY);
  } catch {
    // Private mode: Aetheria will simply ask again.
  }
}

/** Four element cards; `held` ones are shown but can't be picked. */
export function ElementCards({
  value,
  onChange,
  held = [],
  disabled = false,
}: {
  value: ElementId | null;
  onChange: (e: ElementId) => void;
  held?: ElementId[];
  disabled?: boolean;
}) {
  return (
    <div className="element-cards" role="radiogroup" aria-label="Elemental affinity">
      {ELEMENT_IDS.map((id) => {
        const e = ELEMENTS[id];
        const has = held.includes(id);
        const spells = elementSpells(id).map((s) => s.name);
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={value === id}
            disabled={disabled || has}
            className={`element-card element-${id}${value === id ? " on" : ""}`}
            style={{ ["--el" as string]: e.color, ["--el-accent" as string]: e.accent }}
            onClick={() => onChange(id)}
          >
            <span className="element-name">
              <span className="element-dot" aria-hidden="true" />
              {e.name}
              {has && <span className="element-held"> · held</span>}
              {!e.canon && !has && <span className="element-held"> · web edition</span>}
            </span>
            <span className="element-plays">{e.plays}</span>
            <span className="element-spells">{spells.join(" · ")}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Pick, then confirm (an affinity is permanent). */
export function AffinityPicker({
  magic,
  busy,
  disabled,
  onPick,
}: {
  magic: MagicProgress;
  busy: boolean;
  disabled?: boolean;
  onPick: (element: ElementId) => void;
}) {
  const [pick, setPick] = useState<ElementId | null>(null);
  const first = magic.affinities.length === 0;
  return (
    <div className="affinity-picker">
      <ElementCards value={pick} onChange={setPick} held={magic.affinities} disabled={busy || disabled} />
      <p className="muted small">
        {first
          ? "Your first affinity is free and permanent. Its first spell is yours at once; the rest come from Thalorin as your mastery grows."
          : "Mastery opened your circuit to another element. The elements you hold stay yours."}
      </p>
      <button type="button" className="btn btn-gold" disabled={!pick || busy || disabled} onClick={() => pick && onPick(pick)}>
        {busy ? "Binding…" : pick ? `Bind ${ELEMENTS[pick].name}` : "Choose an element"}
      </button>
    </div>
  );
}

/** A Mage's held elements, with progress through the mastery tiers. */
export function MasteryList({ classId, progress }: { classId: ClassId; progress: ProgressDoc }) {
  if (classId !== "mage") return null;
  const magic = magicOf(progress);
  if (!magic.affinities.length) {
    return <p className="muted small mastery-none">No elemental affinity yet. Choose one with Astral Transmuter Thalorin at the Mage Tower.</p>;
  }
  return (
    <div className="mastery">
      <h3 className="hub-sub">Elemental mastery</h3>
      <ul className="mastery-list">
        {magic.affinities.map((id) => {
          const e = ELEMENTS[id];
          const m = masteryProgress(magic.mastery[id] ?? 0);
          const next = MASTERY_TIERS[m.tier + 1];
          return (
            <li key={id} className={`mastery-row element-${id}`} style={{ ["--el" as string]: e.color }}>
              <div className="mastery-head">
                <span className="mastery-name">{e.name}</span>
                <span className="mastery-tier">{m.name}</span>
              </div>
              <div
                className="mastery-bar"
                role="meter"
                aria-label={`${e.name} mastery`}
                aria-valuemin={0}
                aria-valuemax={m.master ? 1 : m.needed}
                aria-valuenow={m.master ? 1 : m.into}
              >
                <span className="mastery-bar-fill" style={{ width: `${Math.round(m.fraction * 100)}%` }} />
              </div>
              <div className="mastery-what muted small">
                {m.master ? "Mastered. Its spells stay yours." : `${m.into} / ${m.needed} to ${next!.name}`}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="muted small">
        {canChooseAffinity(classId, magic)
          ? "A new affinity is open to you: choose it with Thalorin at the Mage Tower."
          : "Mastery grows when your spells of that element hit monsters in Terra. Master an element to open another."}
      </p>
    </div>
  );
}

/** The first visit for a Mage without an affinity (an existing Mage, or a new one whose choice was lost). */
export function AffinityModal({ magic, onPick, busy, error }: { magic: MagicProgress; onPick: (e: ElementId) => void; busy: boolean; error: string | null }) {
  return (
    <div className="controls-card affinity-modal" role="dialog" aria-label="Choose your elemental affinity">
      <div className="kicker">MAGE · ELEMENTAL AFFINITY</div>
      <h2>Choose your element</h2>
      <p className="muted small">
        Every Mage binds one element to their mana circuit: fire, ice, lightning or earth. If you learned Mana Bolt, it becomes your
        element&apos;s first spell and its Nexium comes back to you.
      </p>
      <AffinityPicker magic={magic} busy={busy} onPick={onPick} />
      {error && <p className="hub-msg hub-msg-err">{error}</p>}
    </div>
  );
}

/* ---------- Skill bar ---------- */

export function slotLabel(entry: string): string {
  if (entry === POTION_HP) return "Health Potion";
  if (entry === POTION_MANA) return "Mana Potion";
  return SKILLS[entry]?.name ?? "";
}

/** A skill's own level (canon: grows only through use). */
export function SkillLevelTag({ uses }: { uses: number }) {
  const lv = skillLevel(uses);
  const next = usesToNext(uses);
  return (
    <span className="skill-lv" title={next === null ? "Mastered through use" : `About ${Math.ceil(next)} more uses to the next level`}>
      {" "}
      Lv {lv}
    </span>
  );
}

/** Choose which learned skills (and potions) sit on keys 1–8. */
export function SkillBarEditor({
  classId,
  progress,
  save,
}: {
  classId: ClassId;
  progress: ProgressDoc;
  save: ((bar: string[]) => Promise<HubResponse>) | null;
}) {
  const bar = skillBarOf(progress, classId);
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pool = [
    ...progress.skills.filter((id) => SKILLS[id] && !SKILLS[id]!.retired && skillAllowed(SKILLS[id]!, classId, progress)),
    POTION_HP,
    POTION_MANA,
  ];
  const put = async (entry: string) => {
    if (!save || busy) return;
    const next = [...bar];
    const from = next.indexOf(entry);
    if (entry && from >= 0) next[from] = next[sel] ?? ""; // swap
    next[sel] = entry;
    setBusy(true);
    setError(null);
    const res = await save(next);
    setBusy(false);
    if (!res.ok) setError(res.error);
    else setSel((s) => Math.min(SKILL_BAR_SLOTS - 1, s + 1));
  };
  return (
    <div className="skillbar-editor">
      <ol className="skillbar-slots" aria-label="Skill bar">
        {bar.map((entry, i) => (
          <li key={i}>
            <button
              type="button"
              className={`skillbar-slot${i === sel ? " on" : ""}${entry ? "" : " is-empty"}`}
              aria-pressed={i === sel}
              onClick={() => setSel(i)}
            >
              <KeyLabel action={`slot${i + 1}` as ActionId} className="skillbar-key" />
              <span className="skillbar-name">{slotLabel(entry) || "Empty"}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="muted small">
        Slot {sel + 1}: pick what goes there. {save ? "" : "Connect to the server to change it."}
      </p>
      <ul className="skillbar-pool">
        {pool.map((id) => (
          <li key={id}>
            <button type="button" className={`btn btn-small${bar.includes(id) ? " is-on-bar" : ""}`} disabled={!save || busy} onClick={() => void put(id)}>
              {slotLabel(id)}
              {SKILLS[id] && <SkillLevelTag uses={progress.skillUses?.[id] ?? 0} />}
              {bar.includes(id) && <span className="muted"> · {bar.indexOf(id) + 1}</span>}
            </button>
          </li>
        ))}
        <li>
          <button type="button" className="btn btn-small btn-ghost" disabled={!save || busy || !bar[sel]} onClick={() => void put("")}>
            Clear slot
          </button>
        </li>
      </ul>
      {error && <p className="hub-msg hub-msg-err">{error}</p>}
    </div>
  );
}
