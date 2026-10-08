"use client";

import { useEffect, useRef, useState } from "react";
import { CLASSES, nameWhereLabel, type NameChoice, type NamePurpose } from "@eternal-nexus/shared";
import type { SocialClient } from "@/lib/social";

// Name shortcuts (shared names.ts): a small list of the Legends a typed name
// could mean (name, class, level, where), shown by the chat box, the Friends
// panel and the party panel, either as the player types or when the server
// answers "several Legends start with that". Tapping one uses that name.

export function NamePicker({
  choices,
  hint,
  onPick,
  label = "Legends matching",
}: {
  choices: NameChoice[];
  hint?: string | null;
  onPick: (name: string) => void;
  label?: string;
}) {
  if (!choices.length && !hint) return null;
  return (
    <div className="name-picker" role="listbox" aria-label={label}>
      {choices.map((c) => (
        <button
          key={c.name}
          type="button"
          role="option"
          aria-selected={false}
          className={`name-choice is-${c.where}`}
          // Before the input loses focus (phones close the keyboard on blur).
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => onPick(c.name)}
        >
          <span className="name-choice-name">{c.name}</span>
          <span className="name-choice-meta">
            {CLASSES[c.classId].name} · Lv {c.level}
            <span className={`name-choice-where is-${c.where}`}>{nameWhereLabel(c.where)}</span>
          </span>
        </button>
      ))}
      {hint && <p className="name-picker-hint">{hint}</p>}
    </div>
  );
}

/** How long typing must pause before asking the server (ms). */
const DEBOUNCE_MS = 250;

/**
 * Legends whose name starts with `query`, as the player types (null while
 * there's nothing to look up). The server rate-limits searches; this waits
 * for a pause in typing and keeps only the newest answer.
 */
export function useNameSuggestions(social: SocialClient | null, query: string, purpose: NamePurpose, enabled = true) {
  const [found, setFound] = useState<{ query: string; choices: NameChoice[]; hint?: string } | null>(null);
  const seq = useRef(0);
  const q = query.trim();
  useEffect(() => {
    const id = ++seq.current;
    if (!enabled || !social?.online || !/^[A-Za-z0-9_-]{1,16}$/.test(q)) {
      setFound(null);
      return;
    }
    const t = setTimeout(() => {
      void social.search(q, purpose).then((res) => {
        if (id !== seq.current) return;
        setFound(res.ok ? { query: q, choices: res.choices, ...(res.hint ? { hint: res.hint } : {}) } : null);
      });
    }, DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [social, q, purpose, enabled]);
  // Hide a list that no longer fits what's typed (and the exact name already typed in full).
  if (!found || found.query.toLowerCase() !== q.toLowerCase()) return null;
  if (found.choices.length === 1 && found.choices[0]!.name.toLowerCase() === q.toLowerCase()) return null;
  return found;
}
