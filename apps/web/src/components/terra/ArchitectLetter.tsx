"use client";

// Floor 100: laying a hand on the sealed door. The Architect's letter rolls
// slowly up the screen, then the door's inscription. Hold (pointer, Space or
// Enter) to read faster; Skip jumps to the end. With reduced motion the letter
// is a plain scrollable page.

import { useCallback, useEffect, useRef, useState } from "react";
import { ARCHITECT_LETTER, SEALED_DOOR_TRANSLATION } from "./architectLetter";

const SECONDS_PER_LINE = 2.7;
const FAST = 5;

export function ArchitectLetter({ onClose }: { onClose: () => void }) {
  const roll = useRef<HTMLDivElement>(null);
  const anim = useRef<Animation | null>(null);
  const [ended, setEnded] = useState(false);
  const [still] = useState(() => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

  const finish = useCallback(() => {
    anim.current?.cancel();
    setEnded(true);
  }, []);

  useEffect(() => {
    const el = roll.current;
    if (!el || still) return;
    const lines = ARCHITECT_LETTER.reduce((n, s) => n + s.length + 1, 0);
    const view = el.parentElement!.clientHeight;
    const a = el.animate(
      [{ transform: `translateY(${view}px)` }, { transform: `translateY(${-el.scrollHeight}px)` }],
      { duration: lines * SECONDS_PER_LINE * 1000, easing: "linear", fill: "forwards" },
    );
    anim.current = a;
    a.onfinish = () => setEnded(true);
    return () => a.cancel();
  }, [still]);

  // Hold to read faster; Escape skips, then closes.
  useEffect(() => {
    const fast = (on: boolean) => {
      if (anim.current) anim.current.playbackRate = on ? FAST : 1;
    };
    const down = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (ended) onClose();
        else finish();
      } else if ((e.key === " " || e.key === "Enter") && !ended) {
        e.preventDefault();
        fast(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === " " || e.key === "Enter") fast(false);
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
    };
  }, [ended, finish, onClose]);

  const hold = (on: boolean) => () => {
    if (anim.current && !ended) anim.current.playbackRate = on ? FAST : 1;
  };

  return (
    <div
      className={`architect-letter${still ? " is-still" : ""}${ended ? " is-ended" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="A message carved for whoever reaches the door"
      onPointerDown={hold(true)}
      onPointerUp={hold(false)}
      onPointerCancel={hold(false)}
      onPointerLeave={hold(false)}
    >
      {!ended && (
        <div className="architect-letter-view">
          <div className="architect-letter-roll" ref={roll}>
            {ARCHITECT_LETTER.map((stanza, i) => (
              <p key={i}>
                {stanza.map((line, j) => (
                  <span key={j}>{line}</span>
                ))}
              </p>
            ))}
          </div>
        </div>
      )}
      {ended && (
        <div className="architect-letter-end">
          <blockquote className="terra-inscription">“{SEALED_DOOR_TRANSLATION}”</blockquote>
          <p className="muted">It does not open.</p>
          <button type="button" className="btn btn-gold btn-small" onClick={onClose} autoFocus>
            Step back from the door
          </button>
        </div>
      )}
      {!ended && (
        <div className="architect-letter-foot">
          {!still && <span className="muted small">Hold to read faster</span>}
          <button
            type="button"
            className="btn btn-small"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={finish}
          >
            {still ? "Continue" : "Skip"}
          </button>
        </div>
      )}
    </div>
  );
}
