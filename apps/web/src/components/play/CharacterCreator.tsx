"use client";

import { FirebaseError } from "firebase/app";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  APPEARANCE_OPTIONS,
  APPEARANCE_PART_LABELS,
  CLASS_LIST,
  CLASSES,
  DEFAULT_APPEARANCE,
  ELEMENTS,
  HAIR_COLORS,
  isValidLegendName,
  LEGEND_NAME_HINT,
  OUTFIT_COLORS,
  randomAppearance,
  SKIN_TONES,
  STATS,
  type AppearancePart,
  type AppearanceRecipe,
  type GearLookRecipe,
  type ClassId,
  type ColorOption,
  type ElementId,
} from "@eternal-nexus/shared";
import { createLegend, isNameAvailable, watchProgress } from "@/lib/legends";
import { gearLookOf } from "@eternal-nexus/shared";
import { Avatar2D } from "../avatar/Avatar2D";
import { Scene3D } from "../three/Scene3D";
import { useAuth } from "./AuthProvider";
import { firebaseAuth } from "@/lib/firebase";
import { GAME_SERVER_URL } from "@/lib/hub";
import { ElementCards, setPendingAffinity } from "./Magic";
import { No3DNotice } from "./No3DNotice";
import { VoicePicker } from "./VoicePicker";
import { FirebaseMissing, PlayLoading } from "./PlayStatus";

const CreatorStage = dynamic(() => import("./CreatorStage"), {
  ssr: false,
  loading: () => <div className="stage-loading">Summoning…</div>,
});

type Step = "look" | "voice" | "class" | "name";
const STEPS: { id: Step; label: string }[] = [
  { id: "look", label: "Look" },
  { id: "voice", label: "Voice" },
  { id: "class", label: "Class" },
  { id: "name", label: "Name" },
];

// Parts with a single option (the face, which comes with each pack head) aren't shown.
const SHAPE_PARTS = (["hd", "fc", "hs", "bd", "of"] as AppearancePart[]).filter((p) => APPEARANCE_OPTIONS[p].length > 1);
const COLOR_PARTS: { part: AppearancePart; list: readonly ColorOption[] }[] = [
  { part: "sk", list: SKIN_TONES },
  { part: "hc", list: HAIR_COLORS },
  { part: "oc", list: OUTFIT_COLORS },
];

export function CharacterCreator({ edit }: { edit: boolean }) {
  const { state, setLegend } = useAuth();
  const router = useRouter();
  const existing = state.status === "signedIn" && state.legend !== "loading" ? state.legend : null;

  const [step, setStep] = useState<Step>("look");
  const [recipe, setRecipe] = useState<AppearanceRecipe>({ ...DEFAULT_APPEARANCE, showArmor: false });
  const [equippedLook, setEquippedLook] = useState<GearLookRecipe>({});
  const [classId, setClassId] = useState<ClassId>("swordsman");
  const [element, setElement] = useState<ElementId | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seeded, setSeeded] = useState(false);

  // Route guard + seed the editor with the saved look when editing.
  useEffect(() => {
    if (state.status === "signedOut" || (state.status === "signedIn" && state.legendError)) router.replace("/play");
    if (state.status !== "signedIn" || state.legend === "loading") return;
    if (state.legend && !edit) router.replace("/play/aetheria");
    if (!state.legend && edit) router.replace("/play/create");
    if (state.legend && edit && !seeded) {
      // Legacy Legends displayed their equipped armour; the editor defaults to
      // the chosen cosmetic look so saving actually changes their appearance.
      setRecipe({ ...state.legend.appearance, showArmor: state.legend.appearance.showArmor ?? false });
      setClassId(state.legend.classId);
      setSeeded(true);
    }
  }, [state, edit, router, seeded]);

  const editUid = edit && existing && state.status === "signedIn" ? state.user.uid : null;
  useEffect(() => {
    if (!editUid) return;
    return watchProgress(editUid, (progress) => setEquippedLook(gearLookOf(progress)));
  }, [editUid]);

  if (state.status === "unconfigured") return <FirebaseMissing />;
  if (state.status !== "signedIn" || state.legend === "loading" || (edit && !seeded) || (!edit && existing)) {
    return <PlayLoading />;
  }
  const uid = state.user.uid;

  const set = (part: AppearancePart, value: number) => setRecipe((r) => ({ ...r, [part]: value, showArmor: false }));
  const cycle = (part: AppearancePart, dir: 1 | -1) => {
    const n = APPEARANCE_OPTIONS[part].length;
    setRecipe((r) => ({ ...r, [part]: (r[part] + dir + n) % n, showArmor: false }));
  };

  async function onSaveLook() {
    if (!existing) return;
    setBusy(true);
    setError(null);
    try {
      const token = await firebaseAuth().currentUser?.getIdToken();
      if (!token || !GAME_SERVER_URL) throw new Error("Game server unavailable; check your connection.");
      const response = await fetch(GAME_SERVER_URL.replace(/\/$/, "") + "/legend/appearance", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ appearance: recipe }),
        cache: "no-store",
      });
      const result = await response.json() as { ok: boolean; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error || "Could not save your look.");
      setLegend({ ...existing, appearance: recipe });
      router.push("/play/aetheria");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Couldn\u0027t save your look. Check your connection and try again.",
      );
      setBusy(false);
    }
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (classId === "mage" && !element) {
      setError("Choose your Mage's element first (Class step).");
      return;
    }
    if (!isValidLegendName(trimmed)) {
      setError(LEGEND_NAME_HINT);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (!(await isNameAvailable(trimmed))) {
        setError(`“${trimmed}” is already taken. Try another name.`);
        setBusy(false);
        return;
      }
      await createLegend(uid, trimmed, classId, recipe);
      // The element goes to the game server on arrival (it decides; the client can't write magic).
      setPendingAffinity(classId === "mage" ? element : null);
      setLegend({ uid, name: trimmed, classId, appearance: recipe });
      router.replace("/play/aetheria");
    } catch (err) {
      setError(
        err instanceof FirebaseError && err.code === "permission-denied"
          ? "That name was just claimed, or the Legend couldn't be saved. Try another name."
          : "Couldn't create your Legend. Check your connection and try again.",
      );
      setBusy(false);
    }
  }

  const cls = CLASSES[classId];
  const stepIndex = STEPS.findIndex((s) => s.id === step);
  const stageTag = (
    <div className="stage-tag">
      <b>{edit && existing ? existing.name : name.trim() || "Unnamed Legend"}</b>
      <span>
        Human · {cls.name} · {cls.weaponName}
      </span>
    </div>
  );

  return (
    <div className="creator">
      <div className="creator-stage">
        <Scene3D
          checking={<div className="stage-loading">Summoning…</div>}
          fallback={(reason, retry) => (
            <div className="stage-2d">
              <No3DNotice reason={reason} onRetry={retry} compact />
              <div className="stage-2d-figure">
                {stageTag}
                <Avatar2D recipe={recipe} classId={classId} gear={edit ? equippedLook : undefined} className="stage-2d-avatar" />
              </div>
            </div>
          )}
        >
          <CreatorStage recipe={recipe} classId={classId} gear={edit ? equippedLook : undefined} />
          {stageTag}
          <div className="stage-hint">Drag to turn · pinch or scroll to zoom</div>
        </Scene3D>
      </div>

      <aside className="creator-panel">
        <header className="creator-head">
          <div className="kicker">{edit ? "CHANGE YOUR LOOK" : "SHAPE YOUR LEGEND"}</div>
          {!edit && (
            <ol className="steps-nav">
              {STEPS.map((s, i) => (
                <li key={s.id}>
                  <button type="button" className={s.id === step ? "on" : i < stepIndex ? "done" : ""} onClick={() => setStep(s.id)}>
                    <span>{i + 1}</span>
                    {s.label}
                  </button>
                </li>
              ))}
            </ol>
          )}
        </header>

        <div className="creator-body">
          {step === "look" && (
            <section>
              <div className="section-row">
                <h2>Appearance</h2>
                <button type="button" className="btn btn-small" onClick={() =>
                    setRecipe((r) => ({ ...randomAppearance(), showArmor: false, ...(r.gd !== undefined ? { gd: r.gd, vc: r.vc, cp: r.cp } : {}) }))
                  }>
                  Randomise
                </button>
              </div>
              <p className="muted">Every Legend arrives in the Nexus as a human. Race can change only much later, and only once.</p>
              <div className="pickers">
                {SHAPE_PARTS.map((part) => (
                  <div className="picker" key={part}>
                    <span className="picker-label">{APPEARANCE_PART_LABELS[part]}</span>
                    <div className="cycler">
                      <button type="button" aria-label={`Previous ${APPEARANCE_PART_LABELS[part]}`} onClick={() => cycle(part, -1)}>
                        ‹
                      </button>
                      <span>{APPEARANCE_OPTIONS[part][recipe[part]]?.name}</span>
                      <button type="button" aria-label={`Next ${APPEARANCE_PART_LABELS[part]}`} onClick={() => cycle(part, 1)}>
                        ›
                      </button>
                    </div>
                  </div>
                ))}
                {COLOR_PARTS.map(({ part, list }) => (
                  <div className="picker picker-colors" key={part}>
                    <span className="picker-label">
                      {APPEARANCE_PART_LABELS[part]} <em>{list[recipe[part]]?.name}</em>
                    </span>
                    <div className="swatches" role="radiogroup" aria-label={APPEARANCE_PART_LABELS[part]}>
                      {list.map((c, i) => (
                        <button
                          key={c.name}
                          type="button"
                          role="radio"
                          aria-checked={recipe[part] === i}
                          aria-label={c.name}
                          className={recipe[part] === i ? "on" : ""}
                          style={{ background: c.hex }}
                          onClick={() => set(part, i)}
                        />
                      ))}
                    </div>
                  </div>
                ))}
                <label className="picker" style={{ cursor: "pointer" }}>
                  <span className="picker-label">
                    Show equipped armour visually
                    <small className="muted" style={{ display: "block" }}>
                      Turn off to wear your chosen outfit and hairstyle while keeping all equipped items and their bonuses.
                    </small>
                  </span>
                  <input
                    type="checkbox"
                    checked={recipe.showArmor === true}
                    onChange={(e) => setRecipe((current) => ({ ...current, showArmor: e.target.checked }))}
                    aria-label="Show equipped armour visually"
                  />
                </label>
              </div>
              {edit && (
                <>
                  <h2 style={{ marginTop: "1.2rem" }}>Voice</h2>
                  {recipe.gd === undefined && <p className="muted small">Your Legend has no voice yet. Choose one so others hear you in battle.</p>}
                  <VoicePicker recipe={recipe} onChange={setRecipe} />
                </>
              )}
            </section>
          )}

          {step === "voice" && (
            <section>
              <h2>Your voice</h2>
              <p className="muted">How your Legend sounds in a fight, and the catchphrase they call out. Tap a choice to hear it.</p>
              <VoicePicker recipe={recipe} onChange={setRecipe} />
            </section>
          )}

          {step === "class" && (
            <section>
              <h2>Choose your class</h2>
              <p className="muted">
                Your class defines your combat identity and which skills your mana circuit accepts. It's set once you arrive.
              </p>
              <div className="class-cards" role="radiogroup" aria-label="Class">
                {CLASS_LIST.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={classId === c.id}
                    className={`class-card class-${c.id} ${classId === c.id ? "on" : ""}`}
                    onClick={() => setClassId(c.id)}
                  >
                    <span className="class-name">{c.name}</span>
                    <span className="class-tag">
                      {c.tagline} · {c.weaponName}
                    </span>
                  </button>
                ))}
              </div>
              <div className={`class-detail class-${cls.id}`}>
                <p className="class-desc">{cls.description}</p>
                <dl>
                  <dt>Affinities</dt>
                  <dd>
                    {cls.affinities.map((a) => STATS[a].name).join(", ")} — {cls.affinityNote}
                  </dd>
                  <dt>In combat</dt>
                  <dd>{cls.combatStyle}</dd>
                  <dt>Paths that open with rank</dt>
                  <dd>
                    <ul className="subclass-list">
                      {cls.subclasses.map((s) => (
                        <li key={s.id}>
                          <b>{s.name}</b> — {s.branches.map((b) => b.name).join(", ")}
                        </li>
                      ))}
                    </ul>
                  </dd>
                </dl>
              </div>
              {classId === "mage" && !edit && (
                <div className="creator-affinity">
                  <h3>Your element</h3>
                  <p className="muted small">
                    Every Mage binds one element to their mana circuit. It&apos;s permanent, and its first spell is yours on arrival. Master it
                    in Terra and another element opens to you.
                  </p>
                  <ElementCards value={element} onChange={setElement} />
                </div>
              )}
            </section>
          )}

          {step === "name" && (
            <form id="create-form" onSubmit={onCreate}>
              <h2>Name your Legend</h2>
              <p className="muted">This is the name other Legends will see. It's yours alone and can't be changed here later.</p>
              <label className="name-field">
                <span>Legend name</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={16}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="e.g. Ashveil"
                  aria-describedby="name-hint"
                />
              </label>
              <p id="name-hint" className="muted small">
                {LEGEND_NAME_HINT}
              </p>
              <div className="summary">
                <div>
                  <span>Race</span>
                  <b>Human</b>
                </div>
                <div>
                  <span>Class</span>
                  <b>{cls.name}</b>
                </div>
                {classId === "mage" && (
                  <div>
                    <span>Element</span>
                    <b>{element ? ELEMENTS[element].name : "Not chosen"}</b>
                  </div>
                )}
                <div>
                  <span>Rank</span>
                  <b>Novice Channeler</b>
                </div>
                <div>
                  <span>Arrival</span>
                  <b>Planet Aetheria</b>
                </div>
              </div>
            </form>
          )}

          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <footer className="creator-foot">
          {edit ? (
            <>
              <button type="button" className="btn btn-ghost" onClick={() => router.push("/play/aetheria")} disabled={busy}>
                Cancel
              </button>
              <button type="button" className="btn btn-gold" onClick={onSaveLook} disabled={busy}>
                {busy ? "Saving…" : "Save look"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setStep(STEPS[Math.max(0, stepIndex - 1)]!.id)}
                disabled={busy || stepIndex === 0}
              >
                Back
              </button>
              {step !== "name" ? (
                <button
                  type="button"
                  className="btn btn-gold"
                  disabled={step === "voice" && recipe.gd === undefined}
                  title={step === "voice" && recipe.gd === undefined ? "Choose your Legend's gender first" : undefined}
                  onClick={() => setStep(STEPS[stepIndex + 1]!.id)}
                >
                  Next: {STEPS[stepIndex + 1]!.label}
                </button>
              ) : (
                <button type="submit" form="create-form" className="btn btn-gold" disabled={busy}>
                  {busy ? "Arriving…" : "Enter Aetheria"}
                </button>
              )}
            </>
          )}
        </footer>
      </aside>
    </div>
  );
}
