"use client";

import { useEffect, useRef } from "react";
import { DEFAULT_AUDIO_PREFS, normalizeAudioPrefs, type AudioPrefs } from "@eternal-nexus/shared";
import { updateControlPrefs, useControlPrefs } from "@/lib/controlPrefs";
import { refreshAudioMix } from "@/lib/audio";
import { SENSITIVITY_RANGE, setSettings, useDetectedPointer, useSettings, type ControlMode, type GraphicsQuality, type NoticeLevel } from "@/lib/settings";

const NOTICE_CHOICES: Array<{ id: NoticeLevel; label: string; note: string }> = [
  { id: "all", label: "All", note: "Everything: finds, arrivals, level-ups, news" },
  { id: "important", label: "Important only", note: "Level-ups, floors cleared, raids, invites" },
  { id: "minimal", label: "Minimal", note: "Only what needs you: invites, answers, falling" },
];
import { Panel } from "./HubUi";
import { ControlsSettings } from "./ControlsSettings";
import { KeyLabel } from "./KeyLabel";

// Settings: how the camera is controlled, graphics quality and sound (kept in
// this browser), and the controls: every key, rebindable, saved to the
// player's account (ControlsSettings). Shared by Aetheria and the Terra dungeon.

const MODES: Array<{ id: ControlMode; label: string; note: string }> = [
  { id: "auto", label: "Auto", note: "Guess from how you scroll" },
  { id: "mouse", label: "Mouse", note: "Wheel zooms" },
  { id: "trackpad", label: "Trackpad", note: "Two-finger swipe turns, pinch zooms" },
];

const QUALITIES: Array<{ id: GraphicsQuality; label: string; note: string }> = [
  { id: "low", label: "Low", note: "Fewest effects, no glow, for older phones" },
  { id: "medium", label: "Medium", note: "Full magic and a softer glow, lighter particles" },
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
  const accountPrefs = useControlPrefs();
  const audio = normalizeAudioPrefs(accountPrefs.audio ?? DEFAULT_AUDIO_PREFS);
  const setAudio = (key: keyof AudioPrefs, value: number | boolean) => {
    updateControlPrefs({ audio: { ...audio, [key]: value } });
    refreshAudioMix();
  };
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
        <legend>Notifications</legend>
        <div className="settings-modes" role="radiogroup" aria-label="Notifications">
          {NOTICE_CHOICES.map((n) => (
            <label key={n.id} className={`settings-mode${s.notices === n.id ? " is-on" : ""}`}>
              <input type="radio" name="notice-level" value={n.id} checked={s.notices === n.id} onChange={() => setSettings({ notices: n.id })} />
              <span className="settings-mode-name">{n.label}</span>
              <span className="settings-mode-note">{n.note}</span>
            </label>
          ))}
        </div>
        <p className="muted small">Notices show one at a time at the top of the screen and fade on their own.</p>
      </fieldset>

      <fieldset className="settings-group">
        <legend>Audio</legend>
        <label className="settings-row settings-check">
          <input type="checkbox" checked={!audio.muted && s.sound} onChange={(e) => {
            setSettings({ sound: e.target.checked });
            setAudio("muted", !e.target.checked);
          }} />
          <span>Enable game audio</span>
        </label>
        {([
          ["master", "Master"],
          ["music", "Music"],
          ["effects", "Effects"],
          ["ambience", "Ambience"],
          ["ui", "Interface"],
        ] as const).map(([key, label]) => <label className="settings-row" key={key}>
          <span>{label}</span>
          <input type="range" min={0} max={100} step={1}
            value={Math.round(audio[key] * 100)}
            onChange={(e) => setAudio(key, Number(e.target.value) / 100)}
            aria-label={label + " volume"} />
          <output>{Math.round(audio[key] * 100)}%</output>
        </label>)}
        <p className="muted small">Mix follows your account on other devices. Music starts after your first click or tap.</p>
      </fieldset>

      <fieldset className="settings-group">
        <legend>Combat</legend>
        <label className="settings-row settings-check">
          <input type="checkbox" checked={s.autoAim} onChange={(e) => setSettings({ autoAim: e.target.checked })} />
          <span>Mage auto-aim (spells lock onto monsters; a lighter assist against Legends)</span>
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
        <ControlsSettings combat={combat} touch={touch} />
      </div>
    </Panel>
  );
}

/**
 * A brand-new Legend's first look at the controls: the essentials only, shown
 * once on their first visit to Aetheria, with the player's own keys. "Got it"
 * closes it for good (the server remembers); the full list (and rebinding)
 * stays in Settings (Menu → Controls, or the controls key).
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
          <dt>Talk · Emote</dt>
          <dd>Talk appears next to a Denizen or the Portal Gate; Emote opens the emote wheel</dd>
        </dl>
      ) : (
        <dl className="controls-help">
          <dt>
            <KeyLabel action="forward" />
            <KeyLabel action="left" />
            <KeyLabel action="back" />
            <KeyLabel action="right" />
          </dt>
          <dd>Move (or click the ground)</dd>
          <dt>
            <KeyLabel action="sprint" /> · <KeyLabel action="jump" />
          </dt>
          <dd>Sprint · jump</dd>
          <dt>
            <KeyLabel action="crouch" /> · <KeyLabel action="dodge" />
          </dt>
          <dd>Crouch · dodge roll</dd>
          <dt>Right-drag · wheel</dt>
          <dd>Look around · zoom</dd>
          <dt>
            <KeyLabel action="talk" /> · <KeyLabel action="chat" />
          </dt>
          <dd>Talk to a Denizen or sit on a bench · chat</dd>
          <dt>
            <KeyLabel action="emoteWheel" />
          </dt>
          <dd>Emotes: wave, cheer, sit and more</dd>
        </dl>
      )}
      <p className="muted small">
        {touch ? (
          "Find them again any time in Menu → Settings."
        ) : (
          <>
            Change any key in Settings. Find them again any time: press <KeyLabel action="controls" />, or Menu → Settings.
          </>
        )}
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
