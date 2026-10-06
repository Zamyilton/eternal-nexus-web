"use client";

import { keyLabel, type ActionId } from "@eternal-nexus/shared";
import { useBindings } from "@/lib/controlPrefs";

// The player's actual key for an action, as a little key cap: every prompt
// and the controls lists use these, so rebinding a key changes them all.

/** The action's main key (and its second one, with `both`). Nothing if it has no key. */
export function KeyLabel({ action, both = false, className }: { action: ActionId; both?: boolean; className?: string }) {
  const [a, b] = useBindings()[action];
  const keys = [a, both ? b : null].filter((k): k is string => Boolean(k));
  if (!keys.length) return null;
  return (
    <>
      {keys.map((k, i) => (
        <span key={k}>
          {i > 0 && <span className="key-or"> or </span>}
          <kbd className={className}>{keyLabel(k)}</kbd>
        </span>
      ))}
    </>
  );
}

/** The action's main key as plain text ("E"), for titles and sentences. */
export function useKeyText(action: ActionId): string {
  const [a, b] = useBindings()[action];
  return a || b ? keyLabel(a ?? b) : "";
}
