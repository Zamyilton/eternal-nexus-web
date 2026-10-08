"use client";

import { useEffect, useRef, useState } from "react";
import type { Controls } from "./controls";

// On-screen controls for phones and tablets:
//  - a joystick that appears wherever the left thumb lands (left side of the screen);
//  - Jump and Sprint (a toggle) for the right thumb, with Talk, Chat and Emote
//    above them (in a fight, Roll sits with the combat buttons: TerraHud).
// Dragging anywhere else on the scene turns the camera, and pinching zooms
// (FollowCamera handles those touches on the canvas).

const STICK_RADIUS = 52; // px the knob can travel

export function TouchControls({
  controls,
  talkLabel,
  onTalk,
  onChat,
  onEmote,
  chatUnread = false,
  combat = false,
  light,
}: {
  controls: Controls;
  /** Shown when standing next to a Denizen or the Portal Gate, e.g. "Talk to Kaelan". */
  talkLabel: string | null;
  onTalk: () => void;
  /** Opens the chat (no chat button without it). */
  onChat?: () => void;
  /** Opens the emote wheel (no Emote button without it). */
  onEmote?: () => void;
  chatUnread?: boolean;
  /** In a fight: Jump and Sprint move aside for the combat buttons. */
  combat?: boolean;
  /** The Light Orb, once learned (outside a fight; in one it's on the action bar). */
  light?: { on: boolean; toggle: () => void };
}) {
  const zone = useRef<HTMLDivElement>(null);
  const [stick, setStick] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const [sprint, setSprint] = useState(controls.sprintToggle);

  useEffect(() => {
    const el = zone.current;
    if (!el) return;
    let id: number | null = null;
    let origin = { x: 0, y: 0 };
    const down = (e: PointerEvent) => {
      if (id !== null) return;
      id = e.pointerId;
      el.setPointerCapture(e.pointerId);
      origin = { x: e.clientX, y: e.clientY };
      setStick({ ...origin, dx: 0, dy: 0 });
      e.preventDefault();
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      let dx = e.clientX - origin.x;
      let dy = e.clientY - origin.y;
      const len = Math.hypot(dx, dy);
      if (len > STICK_RADIUS) {
        dx = (dx / len) * STICK_RADIUS;
        dy = (dy / len) * STICK_RADIUS;
      }
      controls.stick.x = dx / STICK_RADIUS;
      controls.stick.y = -dy / STICK_RADIUS; // up the screen = forward
      setStick({ ...origin, dx, dy });
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      controls.stick.x = 0;
      controls.stick.y = 0;
      setStick(null);
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      controls.stick.x = 0;
      controls.stick.y = 0;
    };
  }, [controls]);

  return (
    <div className={`touch-controls${combat ? " is-combat" : ""}`}>
      <div ref={zone} className="touch-stick-zone" aria-label="Movement joystick" role="application">
        {stick ? (
          <div className="touch-stick" style={{ left: stick.x, top: stick.y }}>
            <div className="touch-stick-knob" style={{ transform: `translate(${stick.dx}px, ${stick.dy}px)` }} />
          </div>
        ) : (
          <div className="touch-stick touch-stick-idle" aria-hidden="true">
            <div className="touch-stick-knob" />
          </div>
        )}
      </div>

      <div className="touch-buttons">
        {talkLabel && (
          <button type="button" className="btn btn-gold touch-talk" onClick={onTalk}>
            {talkLabel}
          </button>
        )}
        {onChat && (
          <button type="button" className="touch-btn touch-chat" onClick={onChat} aria-label="Chat">
            Chat
            {chatUnread && <span className="touch-dot" aria-hidden="true" />}
          </button>
        )}
        {onEmote && (
          <button type="button" className="touch-btn touch-emote" onClick={onEmote} aria-label="Emotes">
            Emote
          </button>
        )}
        {light && (
          <button type="button" className={`touch-btn touch-light${light.on ? " is-on" : ""}`} aria-pressed={light.on} onClick={light.toggle}>
            Light
          </button>
        )}
        <button
          type="button"
          className={`touch-btn touch-sprint${sprint ? " is-on" : ""}`}
          aria-pressed={sprint}
          onClick={() => {
            controls.sprintToggle = !controls.sprintToggle;
            setSprint(controls.sprintToggle);
          }}
        >
          Sprint
        </button>
        <button
          type="button"
          className="touch-btn touch-jump"
          onPointerDown={(e) => {
            e.preventDefault();
            controls.jumpQueuedAt = performance.now();
          }}
        >
          Jump
        </button>
      </div>
    </div>
  );
}
