"use client";

import { currentFirstStep, firstStepsActive, firstStepsOf, type ClassId, type FirstStep, type ProgressDoc } from "@eternal-nexus/shared";
import { useEffect, useRef, useState } from "react";

/** Steps with somewhere to take the Legend ("bank" happens in Terra). */
const SHOWABLE = new Set<FirstStep["id"]>(["skill", "floor", "stats"]);

/**
 * First Steps (firstSteps.ts): a small card under the Legend's plate that
 * walks a brand-new Legend through their first ten minutes, one step at a
 * time. Each step ticks itself off from what the server saved.
 */
export function FirstSteps({
  progress,
  classId,
  onShow,
  onPutAway,
}: {
  progress: ProgressDoc | null;
  classId: ClassId;
  /** "Show me": take the Legend to where the step happens (the capital only). */
  onShow?: (step: FirstStep) => void;
  /** Finished or put away for good (the capital only: the server remembers). */
  onPutAway?: () => void;
}) {
  const [folded, setFolded] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const doneBefore = useRef<Set<string> | null>(null);
  const steps = progress ? firstStepsOf(progress, classId) : [];
  const doneKey = steps.filter((s) => s.done).map((s) => s.id).join(",");

  // A step just ticked off: say so for a moment (not for steps done before the card appeared).
  useEffect(() => {
    const now = new Set(doneKey ? doneKey.split(",") : []);
    const before = doneBefore.current;
    doneBefore.current = now;
    if (!before) return;
    const ticked = [...now].find((id) => !before.has(id));
    if (!ticked) return;
    setFresh(ticked);
    setFolded(false);
    const t = setTimeout(() => setFresh(null), 4000);
    return () => clearTimeout(t);
  }, [doneKey]);

  if (!firstStepsActive(progress)) return null;
  const step = currentFirstStep(steps);
  const count = steps.filter((s) => s.done).length;
  const justDone = fresh ? steps.find((s) => s.id === fresh) : null;

  return (
    <section className={`hud-plate first-steps${folded ? " is-folded" : ""}${justDone ? " is-fresh" : ""}`} aria-label="Getting started">
      <div className="first-steps-top">
        <button type="button" className="first-steps-head" aria-expanded={!folded} onClick={() => setFolded((f) => !f)}>
          <span className="first-steps-kicker">Getting started</span>
          <span className="first-steps-count">
            {count}/{steps.length}
          </span>
        </button>
        {onPutAway && step && (
          <button type="button" className="first-steps-hide" aria-label="Hide the guide for good" title="Hide the guide" onClick={onPutAway}>
            ✕
          </button>
        )}
      </div>
      {!folded && (
        <div className="first-steps-body">
          {justDone && <p className="first-steps-tick">✓ {justDone.title}</p>}
          {step ? (
            <>
              {onShow && SHOWABLE.has(step.id) ? (
                // The title takes them there too: on a phone held sideways it's the only button.
                <button type="button" className="first-steps-title is-link" onClick={() => onShow(step)}>
                  {step.title} <span aria-hidden="true">›</span>
                </button>
              ) : (
                <p className="first-steps-title">{step.title}</p>
              )}
              <p className="first-steps-hint">{step.hint}</p>
              {onShow && SHOWABLE.has(step.id) && (
                <div className="first-steps-actions">
                  <button type="button" className="btn btn-small btn-gold" onClick={() => onShow(step)}>
                    {step.id === "floor" ? "To the Portal Gate" : step.id === "stats" ? "Open Stats" : "Take me there"}
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <p className="first-steps-title">You know the way now, Legend.</p>
              <p className="first-steps-hint">Train, descend, bank, grow. The deeper floors are waiting.</p>
              {onPutAway && (
                <div className="first-steps-actions">
                  <button type="button" className="btn btn-small btn-gold" onClick={onPutAway}>
                    Done
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
