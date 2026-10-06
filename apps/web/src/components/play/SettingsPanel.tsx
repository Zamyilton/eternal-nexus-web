"use client";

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

export function SettingsPanel({ onClose, combat = false }: { onClose: () => void; combat?: boolean }) {
  const s = useSettings();
  const detected = useDetectedPointer();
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
          <span>Game sounds (the level-up chime and rare finds)</span>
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

      <div className="settings-group">
        <h3>Controls</h3>
        <ControlsHelp combat={combat} />
      </div>
    </Panel>
  );
}

/** The full controls list (also in the Settings panel). */
export function ControlsHelp({ combat = false }: { combat?: boolean }) {
  return (
    <dl className="controls-help">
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
        <kbd>Enter</kbd> or <kbd>/</kbd>
      </dt>
      <dd>
        Chat. <code>/w Name message</code> whispers, <code>/r</code> replies, <code>/p</code> talks to your party, <code>/invite Name</code>{" "}
        invites
      </dd>
    </dl>
  );
}

/** The one-line hint at the bottom of the screen, matching the chosen control mode. */
export function WalkHint({ combat = false }: { combat?: boolean }) {
  const s = useSettings();
  const detected = useDetectedPointer();
  const trackpad = s.controlMode === "trackpad" || (s.controlMode === "auto" && detected === "trackpad");
  return (
    <div className={`walk-hint${combat ? " terra-hint" : ""}`}>
      <kbd>WASD</kbd> move · <kbd>Shift</kbd> sprint · <kbd>Space</kbd> jump · <kbd>←</kbd>
      <kbd>→</kbd>
      <kbd>↑</kbd>
      <kbd>↓</kbd> camera · <kbd>+</kbd>
      <kbd>−</kbd> zoom · {trackpad ? "two-finger swipe to look · pinch to zoom" : "right-drag to look · scroll to zoom"}
      {combat ? (
        <>
          {" "}
          · <kbd>Click</kbd>/<kbd>J</kbd> attack · <kbd>1</kbd>–<kbd>4</kbd> skills &amp; potions
        </>
      ) : (
        " · click to walk"
      )}
    </div>
  );
}
