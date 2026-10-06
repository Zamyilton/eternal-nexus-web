"use client";

import { useEffect, useRef } from "react";
import { SENSITIVITY_RANGE, setSettings, useDetectedPointer, useSettings, type ControlMode, type GraphicsQuality } from "@/lib/settings";
import { Panel } from "./HubUi";

// Settings (kept in this browser): how the camera is controlled, graphics
// quality, plus the controls help. Shared by Aetheria and the Terra dungeon.

const MODES: Array<{ id: ControlMode; label: string; note: string }> = [
  { id: "auto", label: "Auto", note: "Guess from how you scroll" },
  { id: "mouse", label: "Mouse", note: "Wheel zooms" },
  { id: "trackpad", label: "Trackpad", note: "Two-finger swipe turns, pinch zooms" },
];

const QUALITIES: Array<{ id: GraphicsQuality; label: string; note: string }> = [
  { id: "low", label: "Low", note: "Fewest effects, for older phones" },
  { id: "medium", label: "Medium", note: "Full magic, lighter particles" },
  { id: "high", label: "High", note: "Every glow and spark" },
];

export function SettingsPanel({
  onClose,
  combat = false,
  touch = false,
  focus,
}: {
  onClose: () => void;
  combat?: boolean;
  /** A touch screen: the touch controls come first in the list. */
  touch?: boolean;
  /** Open scrolled to a section (the Controls entry and the H key open "controls"). */
  focus?: "controls";
}) {
  const s = useSettings();
  const detected = useDetectedPointer();
  const controlsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus === "controls") controlsRef.current?.scrollIntoView({ block: "start" });
  }, [focus]);
  return (
    <Panel title="Settings" kicker="Controls & graphics" onClose={onClose}>
      <fieldset className="settings-group">
        <legend>Camera control</legend>
        <div className="settings-modes" role="radiogroup" aria-label="Camera control">
          {MODES.map((m) => (
            <label key={m.id} className={`settings-mode${s.controlMode === m.id ? " is-on" : ""}`}>
              <input
                type="radio"
                name="control-mode"
                value={m.id}
                checked={s.controlMode === m.id}
                onChange={() => setSettings({ controlMode: m.id })}
              />
              <span className="settings-mode-name">{m.label}</span>
              <span className="settings-mode-note">{m.note}</span>
            </label>
          ))}
        </div>
        {s.controlMode === "auto" && (
          <p className="muted small">
            {detected
              ? `Detected: ${detected === "trackpad" ? "a trackpad" : "a mouse wheel"}.`
              : "Scroll once on the scene and it will tell."}{" "}
            Pick one above if it guesses wrong.
          </p>
        )}
      </fieldset>

      <fieldset className="settings-group">
        <legend>Graphics</legend>
        <div className="settings-modes" role="radiogroup" aria-label="Graphics quality">
          {QUALITIES.map((q) => (
            <label key={q.id} className={`settings-mode${s.quality === q.id ? " is-on" : ""}`}>
              <input
                type="radio"
                name="graphics-quality"
                value={q.id}
                checked={s.quality === q.id}
                onChange={() => setSettings({ quality: q.id })}
              />
              <span className="settings-mode-name">{q.label}</span>
              <span className="settings-mode-note">{q.note}</span>
            </label>
          ))}
        </div>
        <p className="muted small">Lower it if the game stutters or your phone gets warm.</p>
      </fieldset>

      <fieldset className="settings-group">
        <legend>Sound</legend>
        <label className="settings-row settings-check">
          <input type="checkbox" checked={s.sound} onChange={(e) => setSettings({ sound: e.target.checked })} />
          <span>Game sounds (the level-up chime, rare finds, rain and thunder)</span>
        </label>
      </fieldset>

      <fieldset className="settings-group">
        <legend>Camera</legend>
        <label className="settings-row">
          <span>Sensitivity</span>
          <input
            type="range"
            min={SENSITIVITY_RANGE.min}
            max={SENSITIVITY_RANGE.max}
            step={SENSITIVITY_RANGE.step}
            value={s.sensitivity}
            onChange={(e) => setSettings({ sensitivity: Number(e.target.value) })}
            aria-valuetext={`${s.sensitivity.toFixed(2)}×`}
          />
          <output>{s.sensitivity.toFixed(2)}×</output>
        </label>
        <label className="settings-row settings-check">
          <input type="checkbox" checked={s.invertY} onChange={(e) => setSettings({ invertY: e.target.checked })} />
          <span>Invert vertical (up tilts the camera down)</span>
        </label>
      </fieldset>

      <div className={`settings-group${focus === "controls" ? " is-focused" : ""}`} ref={controlsRef} id="settings-controls">
        <h3>Controls</h3>
        <ControlsHelp combat={combat} touch={touch} />
      </div>
    </Panel>
  );
}

/**
 * A brand-new Legend's first look at the controls: the essentials only, shown
 * once on their first visit to Aetheria. "Got it" closes it for good (the
 * server remembers); the full list stays in Settings (Menu → Controls, or H).
 */
export function ControlsCard({ touch, onClose }: { touch: boolean; onClose: (showAll: boolean) => void }) {
  return (
    <div className="controls-card" role="dialog" aria-label="Controls">
      <div className="kicker">YOUR FIRST STEPS</div>
      <h2>Controls</h2>
      {touch ? (
        <dl className="controls-help">
          <dt>Left thumb</dt>
          <dd>The stick moves you</dd>
          <dt>Drag · pinch</dt>
          <dd>Look around · zoom</dd>
          <dt>Sprint · Jump</dt>
          <dd>Buttons on the right</dd>
          <dt>Talk</dt>
          <dd>Appears next to a Denizen or the Portal Gate</dd>
        </dl>
      ) : (
        <dl className="controls-help">
          <dt>
            <kbd>W</kbd>
            <kbd>A</kbd>
            <kbd>S</kbd>
            <kbd>D</kbd>
          </dt>
          <dd>Move (or click the ground)</dd>
          <dt>
            <kbd>Shift</kbd> · <kbd>Space</kbd>
          </dt>
          <dd>Sprint · jump</dd>
          <dt>Right-drag · wheel</dt>
          <dd>Look around · zoom (arrow keys and + − too)</dd>
          <dt>
            <kbd>E</kbd> · <kbd>Enter</kbd>
          </dt>
          <dd>Talk to a Denizen · chat</dd>
        </dl>
      )}
      <p className="muted small">
        {touch ? "Find them again any time in Menu → Controls." : "Find them again any time: press H, or Menu → Controls."}
      </p>
      <div className="controls-card-actions">
        <button type="button" className="btn btn-gold btn-small" onClick={() => onClose(false)}>
          Got it
        </button>
        <button type="button" className="btn btn-small" onClick={() => onClose(true)}>
          All controls
        </button>
      </div>
    </div>
  );
}

/** The full controls list (in the Settings panel; Menu → Controls or H opens it there). */
export function ControlsHelp({ combat = false, touch = false }: { combat?: boolean; touch?: boolean }) {
  return (
    <dl className="controls-help">
      {touch && (
        <>
          <dt>Left thumb</dt>
          <dd>The stick moves your Legend</dd>
          <dt>Drag the scene</dt>
          <dd>Turn and tilt the camera (pinch to zoom)</dd>
          <dt>Sprint · Jump</dt>
          <dd>Sprint stays on until you tap it again{combat ? "; a running jump is a dodge roll" : ""}</dd>
          {combat ? (
            <>
              <dt>Attack</dt>
              <dd>Hold to keep attacking; the skill and potion buttons sit around it</dd>
            </>
          ) : (
            <>
              <dt>Tap the ground</dt>
              <dd>Walk there; the Talk button appears next to a Denizen or the gate</dd>
            </>
          )}
          <dt className="controls-help-split">With a keyboard</dt>
          <dd className="controls-help-split" />
        </>
      )}
      <dt>
        <kbd>W</kbd>
        <kbd>A</kbd>
        <kbd>S</kbd>
        <kbd>D</kbd>
      </dt>
      <dd>Move (relative to the camera)</dd>
      <dt>
        <kbd>Shift</kbd>
      </dt>
      <dd>Sprint while held</dd>
      <dt>
        <kbd>Space</kbd>
      </dt>
      <dd>Jump</dd>
      <dt>
        <kbd>←</kbd>
        <kbd>→</kbd>
      </dt>
      <dd>Turn the camera</dd>
      <dt>
        <kbd>↑</kbd>
        <kbd>↓</kbd>
      </dt>
      <dd>Tilt the camera</dd>
      <dt>
        <kbd>+</kbd>
        <kbd>−</kbd> or <kbd>PgUp</kbd>
        <kbd>PgDn</kbd>
      </dt>
      <dd>Zoom in and out</dd>
      <dt>Right-drag</dt>
      <dd>Turn and tilt the camera (mouse)</dd>
      <dt>Wheel</dt>
      <dd>Zoom (mouse)</dd>
      <dt>Two-finger swipe</dt>
      <dd>Turn and tilt the camera (trackpad)</dd>
      <dt>Pinch</dt>
      <dd>Zoom (trackpad and touch screens)</dd>
      {combat ? (
        <>
          <dt>
            Click, <kbd>J</kbd> or <kbd>F</kbd>
          </dt>
          <dd>Attack (hold to keep attacking)</dd>
          <dt>
            <kbd>1</kbd>–<kbd>4</kbd>
          </dt>
          <dd>Skills and potions</dd>
        </>
      ) : (
        <>
          <dt>Click the ground</dt>
          <dd>Walk there</dd>
          <dt>
            <kbd>E</kbd>
          </dt>
          <dd>Talk to the Denizen or use the gate you're next to</dd>
        </>
      )}
      <dt>{combat ? "Click a Legend's name tag" : "Click a Legend"}</dt>
      <dd>Whisper, invite to your party, mute or block (or click their name in chat or the party panel)</dd>
      <dt>
        <kbd>H</kbd>
      </dt>
      <dd>Show these controls</dd>
      <dt>
        <kbd>Enter</kbd> or <kbd>/</kbd>
      </dt>
      <dd>
        Chat. <code>/w Name message</code> whispers, <code>/r</code> replies, <code>/p</code> talks to your party, <code>/invite Name</code>{" "}
        invites
      </dd>
    </dl>
  );
}
