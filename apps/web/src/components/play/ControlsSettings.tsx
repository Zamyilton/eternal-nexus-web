"use client";

import { useEffect, useState } from "react";
import {
  ACTIONS,
  ACTION_BY_ID,
  conflictsFor,
  keyLabel,
  reservedReason,
  type ActionDef,
  type ActionId,
  type HoldMode,
} from "@eternal-nexus/shared";
import { updateControlPrefs, useBindings, useControlPrefs, useSaveState } from "@/lib/controlPrefs";
import { inputState, mouseCode } from "@/lib/input";

// Settings → Controls: every action with its keys. Click a key, press a new
// one (or an extra mouse button) and it's rebound. A key another action
// already uses can be swapped; keys the browser keeps for itself can't be
// used. Sprint and crouch can be held or toggled. The controls are saved to
// the player's account (and this browser), so they follow them anywhere.

const GROUPS: Array<ActionDef["group"]> = ["Movement", "Actions", "Camera", "Combat"];

const CAPS_NOTE =
  "Caps Lock works as a toggle: press it once to start and again to stop. Browsers on a Mac don't report Caps Lock being held down, so it can't work as a hold.";

type Capture = { action: ActionId; slot: 0 | 1 };
type Pending = { action: ActionId; slot: 0 | 1; code: string; clash: ActionId[] };

export function ControlsSettings({ combat = false, touch = false }: { combat?: boolean; touch?: boolean }) {
  const bindings = useBindings();
  const prefs = useControlPrefs();
  const save = useSaveState();
  const [capture, setCapture] = useState<Capture | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [note, setNote] = useState<string | null>(null);

  /** Puts `code` on the action's slot, keeping everything else as it is. */
  const apply = (action: ActionId, slot: 0 | 1, code: string | null, swap?: { with: ActionId[] }) => {
    const next = { ...bindings };
    const old = bindings[action][slot];
    next[action] = [...next[action]] as [string | null, string | null];
    next[action][slot] = code;
    // The other slot can't hold the same key.
    if (next[action][slot === 0 ? 1 : 0] === code) next[action][slot === 0 ? 1 : 0] = null;
    for (const other of swap?.with ?? []) {
      const pair = [...next[other]] as [string | null, string | null];
      const i = pair.indexOf(code);
      if (i >= 0) pair[i] = old && !pair.includes(old) ? old : null;
      next[other] = pair;
    }
    updateControlPrefs({ bindings: next });
    // Sprint and crouch say it next to their hold/toggle choice.
    setNote(code === "CapsLock" && action !== "sprint" && action !== "crouch" ? CAPS_NOTE : null);
  };

  // Listening for the new key: everything else in the game ignores input meanwhile.
  useEffect(() => {
    if (!capture) return;
    inputState.suspended = true;
    const take = (code: string, mods: { ctrl?: boolean; meta?: boolean }) => {
      const why = reservedReason(code, mods);
      if (why) {
        setProblem(why);
        return;
      }
      setProblem(null);
      setCapture(null);
      const clash = conflictsFor(bindings, capture.action, code);
      if (clash.length) setPending({ ...capture, code, clash });
      else apply(capture.action, capture.slot, code);
    };
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === "Escape") {
        setCapture(null);
        setProblem(null);
        return;
      }
      // A lone modifier press while holding Ctrl or Cmd is just the start of a shortcut: wait for the key.
      if ((e.ctrlKey || e.metaKey) && /^(Control|Meta|OS)/.test(e.code)) {
        setProblem(reservedReason(e.code));
        return;
      }
      take(e.code, { ctrl: e.ctrlKey, meta: e.metaKey });
    };
    const onMouse = (e: MouseEvent) => {
      const code = mouseCode(e.button);
      if (!code) return;
      e.preventDefault();
      e.stopPropagation();
      take(code, {});
    };
    const noNav = (e: MouseEvent) => mouseCode(e.button) && e.preventDefault();
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mousedown", onMouse, true);
    window.addEventListener("mouseup", noNav, true);
    window.addEventListener("auxclick", noNav, true);
    window.addEventListener("contextmenu", noNav, true);
    return () => {
      inputState.suspended = false;
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mousedown", onMouse, true);
      window.removeEventListener("mouseup", noNav, true);
      window.removeEventListener("auxclick", noNav, true);
      window.removeEventListener("contextmenu", noNav, true);
    };
  }, [capture, bindings]);

  const setMode = (which: "sprintMode" | "crouchMode", mode: HoldMode) => updateControlPrefs({ [which]: mode });
  const capsOn = (id: ActionId) => bindings[id].includes("CapsLock");

  return (
    <div className="controls-settings">
      {touch && <TouchList combat={combat} />}

      <div className="controls-modes">
        <ModeChoice label="Sprint" value={prefs.sprintMode} onChange={(m) => setMode("sprintMode", m)} capsLock={capsOn("sprint")} />
        <ModeChoice label="Crouch" value={prefs.crouchMode} onChange={(m) => setMode("crouchMode", m)} capsLock={capsOn("crouch")} />
      </div>

      {pending && (
        <div className="controls-conflict" role="alertdialog" aria-label="Key already in use">
          <p>
            <kbd>{keyLabel(pending.code)}</kbd> is already{" "}
            {pending.clash.map((c, i) => (
              <span key={c}>
                {i > 0 && " and "}
                <strong>{ACTION_BY_ID[c].label}</strong>
              </span>
            ))}
            .{" "}
            {bindings[pending.action][pending.slot]
              ? `Swap, and ${ACTION_BY_ID[pending.clash[0]!].label} gets ${keyLabel(bindings[pending.action][pending.slot])}?`
              : `Move it to ${ACTION_BY_ID[pending.action].label}? ${ACTION_BY_ID[pending.clash[0]!].label} would lose it.`}
          </p>
          <div className="controls-conflict-actions">
            <button
              type="button"
              className="btn btn-gold btn-small"
              onClick={() => {
                apply(pending.action, pending.slot, pending.code, { with: pending.clash });
                setPending(null);
              }}
            >
              {bindings[pending.action][pending.slot] ? "Swap" : "Move it"}
            </button>
            <button type="button" className="btn btn-small" onClick={() => setPending(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {note && (
        <p className="controls-note" role="status">
          {note}
        </p>
      )}

      {GROUPS.map((group) => {
        const rows = ACTIONS.filter((a) => a.group === group);
        return (
          <table key={group} className="controls-table">
            <caption>{group === "Combat" ? "Combat (Terra)" : group}</caption>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <th scope="row">
                    {a.label}
                    {a.context === "town" && <span className="controls-where"> · Aetheria</span>}
                    {capsOn(a.id) && <span className="controls-caps"> · toggles</span>}
                  </th>
                  {([0, 1] as const).map((slot) => {
                    const code = bindings[a.id][slot];
                    const listening = capture?.action === a.id && capture.slot === slot;
                    return (
                      <td key={slot}>
                        <button
                          type="button"
                          className={`controls-key${listening ? " is-listening" : ""}${code ? "" : " is-empty"}`}
                          aria-label={`${a.label}, ${slot === 0 ? "main" : "second"} key: ${code ? keyLabel(code) : "none"}. Change`}
                          onClick={() => {
                            setPending(null);
                            setProblem(null);
                            setCapture(listening ? null : { action: a.id, slot });
                          }}
                        >
                          {listening ? "Press a key…" : code ? keyLabel(code) : slot === 0 ? "Not set" : "+"}
                        </button>
                        {listening && code && (
                          <button
                            type="button"
                            className="controls-clear"
                            onClick={() => {
                              setCapture(null);
                              apply(a.id, slot, null);
                            }}
                          >
                            Clear
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        );
      })}
      {capture && (
        <p className={`controls-listening${problem ? " is-problem" : ""}`} role="status">
          {problem ?? `Press the new key for ${ACTION_BY_ID[capture.action].label} (including left, right and middle mouse buttons). Escape cancels.`}
        </p>
      )}

      <table className="controls-table">
        <caption>Mouse and fixed keys</caption>
        <tbody>
          <FixedRow label={combat ? "Attack, aimed there" : "Walk there"} keys="Left click" />
          <FixedRow label="Turn and tilt the camera" keys="Mouse-look crosshair · Ctrl for traditional right-drag · two-finger swipe" />
          <FixedRow label="Zoom" keys="Wheel · pinch" />
          <FixedRow label="Close menus" keys="Escape" />
          <FixedRow label="While the emote wheel is open" keys="1–9, 0 pick" />
          <FixedRow
            label="Chat commands"
            keys={
              <>
                <code>/w Name</code> whisper · <code>/r</code> reply · <code>/p</code> party · <code>/invite Name</code>
              </>
            }
          />
        </tbody>
      </table>

      <div className="controls-footer">
        <button
          type="button"
          className="btn btn-small"
          onClick={() => {
            setCapture(null);
            setPending(null);
            setNote(null);
            updateControlPrefs({ bindings: {}, sprintMode: "hold", crouchMode: "toggle" });
          }}
        >
          Reset to defaults
        </button>
        <span className={`controls-saved is-${save.state}`} role="status">
          {save.state === "account"
            ? "Saved to your account"
            : save.state === "saving"
              ? "Saving…"
              : save.state === "error"
                ? `Saved in this browser only. ${save.error}`
                : "Saved in this browser (it goes to your account once connected)"}
        </span>
      </div>
    </div>
  );
}

function ModeChoice({
  label,
  value,
  onChange,
  capsLock,
}: {
  label: string;
  value: HoldMode;
  onChange: (m: HoldMode) => void;
  capsLock: boolean;
}) {
  return (
    <div className="controls-mode" role="radiogroup" aria-label={`${label}: hold or toggle`}>
      <span className="controls-mode-label">{label}</span>
      {(["hold", "toggle"] as const).map((m) => (
        <label key={m} className={`settings-mode${value === m ? " is-on" : ""}`}>
          <input type="radio" name={`mode-${label}`} value={m} checked={value === m} onChange={() => onChange(m)} />
          <span className="settings-mode-name">{m === "hold" ? "Hold" : "Toggle"}</span>
          <span className="settings-mode-note">{m === "hold" ? "While the key is down" : "Press to start, again to stop"}</span>
        </label>
      ))}
      {capsLock && <p className="controls-note">{CAPS_NOTE}</p>}
    </div>
  );
}

function FixedRow({ label, keys }: { label: string; keys: React.ReactNode }) {
  return (
    <tr className="controls-fixed">
      <th scope="row">{label}</th>
      <td colSpan={2}>{keys}</td>
    </tr>
  );
}

/** Phones and tablets: what the on-screen controls do. */
function TouchList({ combat }: { combat: boolean }) {
  return (
    <dl className="controls-help">
      <dt>Left thumb</dt>
      <dd>The stick moves your Legend</dd>
      <dt>Drag the scene</dt>
      <dd>Turn and tilt the camera (pinch to zoom)</dd>
      <dt>Sprint · Jump</dt>
      <dd>Sprint stays on until you tap it again</dd>
      <dt>Emote</dt>
      <dd>Opens the emote wheel: wave, cheer, salute, sit, lie down and more (everyone sees them)</dd>
      {combat ? (
        <>
          <dt>Attack · Roll</dt>
          <dd>Hold Attack to keep attacking; Roll dodges the way you're heading, untouchable for a moment</dd>
        </>
      ) : (
        <>
          <dt>Tap the ground</dt>
          <dd>Walk there; the Talk button appears next to a Denizen or the gate, Sit next to a bench</dd>
        </>
      )}
      <dt className="controls-help-split">With a keyboard</dt>
      <dd className="controls-help-split">Set your keys below</dd>
    </dl>
  );
}
