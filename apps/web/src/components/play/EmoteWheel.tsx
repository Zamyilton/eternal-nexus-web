"use client";

import { useEffect, useRef } from "react";
import { EMOTES, EMOTE_WHEEL, type EmoteId } from "@eternal-nexus/shared";
import { KeyLabel } from "./KeyLabel";

// The emote wheel: every emote around a circle. Opened with the emote key (G
// unless rebound) or the Emote button on phones; pick with a click, a tap or
// the number keys (1–9, then 0). Everyone nearby sees the emote (the server
// shares it). Quick ones play once; held ones (Sit, Lie down, Push-ups,
// Sit-ups) last until the Legend moves.

const ICONS: Record<EmoteId, string> = {
  // A raised open hand.
  wave: "M9 21v-6l-3-3a1.5 1.5 0 0 1 2-2l2 2V5a1.5 1.5 0 0 1 3 0v5-6a1.5 1.5 0 0 1 3 0v6-4a1.5 1.5 0 0 1 3 0v8c0 4-2 7-6 7h-1M3 6l2-2M2 10h2",
  // Arms up, a burst above.
  cheer: "M12 13v8M8 21l4-8 4 8M6 5l6 8 6-8M12 2v2M8 3l1 2M16 3l-1 2",
  // A hand at the brow.
  salute: "M12 22v-7M9 22l3-7 3 7M12 15V9M12 11l-5-3 2-5M15 4a3 3 0 1 1-6 2",
  // Bent low.
  bow: "M6 21l3-8M13 21l-4-8M9 13l7-5M16 8a2.5 2.5 0 1 1 3 3M9 13l5 2",
  // A beckoning finger.
  beckon: "M7 21v-8a2 2 0 0 1 4 0V7a2 2 0 0 1 4 0v3M15 10a2 2 0 0 1 4 1v3c0 4-2 7-6 7M3 9h3M4 5l2 2",
  // Fists up, chin out.
  taunt: "M5 8h4v4H5zM15 8h4v4h-4zM9 10h6M12 14v7M9 21l3-7 3 7M10 4l2 2 2-2",
  // A raised fist and a shout.
  rally: "M10 21v-7M14 21l-4-7M10 14V8M7 8h6V4a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1zM16 6l3-2M16 9h4M16 12l3 2",
  // Sitting on the ground.
  sit: "M10 4a2 2 0 1 1 0 .01M10 8v6h6l2 6M10 14l-4 6M3 21h18",
  // Lying flat.
  lie: "M4 13a2 2 0 1 1 0 .01M7 14h12l2 3M3 18h18",
  // A push-up.
  pushUps: "M19 9a2 2 0 1 1 0 .01M17 11l-11 4M15 12v6M5 15l-2 3M2 19h20",
  // A sit-up.
  sitUps: "M8 7a2 2 0 1 1 0 .01M8 10l3 6h7M11 16l-6 1M10 11l4-2M3 19h18",
};

export function EmoteWheel({
  onPick,
  onClose,
  seated = false,
  note,
}: {
  onPick: (id: EmoteId) => void;
  onClose: () => void;
  /** On a bench: emotes need standing up first. */
  seated?: boolean;
  /** A line under the wheel (why an emote isn't possible right now). */
  note?: string | null;
}) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    first.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      const m = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
      if (m && !seated) {
        const n = Number(m[1]);
        const id = EMOTE_WHEEL[n === 0 ? 9 : n - 1];
        if (id) {
          e.preventDefault();
          e.stopPropagation();
          onPick(id);
        }
      }
    };
    // Capture: the number keys mean emotes while the wheel is open (not skills).
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onPick, onClose, seated]);

  const n = EMOTE_WHEEL.length;
  return (
    <div className="emote-wheel-layer" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="emote-wheel" role="menu" aria-label="Emotes">
        {EMOTE_WHEEL.map((id, i) => {
          const a = (i / n) * Math.PI * 2 - Math.PI / 2;
          const def = EMOTES[id];
          return (
            <button
              key={id}
              ref={i === 0 ? first : undefined}
              type="button"
              role="menuitem"
              className={`emote-wheel-item${def.kind === "hold" ? " is-hold" : ""}`}
              style={{ left: `calc(50% + ${Math.cos(a).toFixed(3)} * var(--wheel-r))`, top: `calc(50% + ${Math.sin(a).toFixed(3)} * var(--wheel-r))` }}
              disabled={seated}
              onClick={() => onPick(id)}
              title={`${def.name} (${i === 9 ? 0 : i + 1})`}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={ICONS[id]} />
              </svg>
              <span className="emote-wheel-name">{def.name}</span>
              <span className="emote-wheel-num" aria-hidden="true">
                {i === 9 ? 0 : i + 1}
              </span>
            </button>
          );
        })}
        <button type="button" className="emote-wheel-close" onClick={onClose} aria-label="Close the emote wheel">
          <span>Emotes</span>
          <small>
            <KeyLabel action="emoteWheel" /> or Esc
          </small>
        </button>
      </div>
      {(seated || note) && <p className="emote-wheel-note">{seated ? "Stand up from the bench to emote." : note}</p>}
    </div>
  );
}
