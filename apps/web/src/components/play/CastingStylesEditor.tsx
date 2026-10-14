"use client";

import { useState } from "react";
import { GEAR, SKILLS, type ProgressDoc } from "@eternal-nexus/shared";
import { CASTING_STYLES, getCastingStyle, setCastingStyle, type CastingStyle } from "@/lib/castingStyles";

export function CastingStylesEditor({ progress, setFocusForm }: { progress: ProgressDoc; setFocusForm?: (mode: "staff" | "wand") => Promise<{ ok: boolean; error?: string }> }) {
  const [changes, update] = useState(0);
  const weapon = progress.gear.find((item) => item.id === progress.equipped.weapon);
  const weaponLook = weapon ? GEAR[weapon.base]?.look : undefined;
  const grimoire = weaponLook?.kind === "weapon" && weaponLook.model === "grimoire";
  const [focusMessage, setFocusMessage] = useState("");
  const spells = progress.skills.filter((id) => SKILLS[id] && SKILLS[id]!.classId === "mage" && !SKILLS[id]!.retired);
  return <section className="cast-styles">
    <h3 className="hub-sub">Focus form</h3>
    <p className="muted small">Your staff can compact to a wand without changing its power or upgrades. Grimoire is a separate, bound weapon.</p>
    <div className="hub-actions">
      <button type="button" className="btn btn-small" disabled={!setFocusForm || !progress.focusForm}
        onClick={() => void setFocusForm?.("staff").then((r) => setFocusMessage(r.ok ? "Staff restored." : r.error ?? "Could not transform."))}>Long staff</button>
      <button type="button" className="btn btn-small btn-gold" disabled={!setFocusForm || progress.focusForm === "wand"}
        onClick={() => void setFocusForm?.("wand").then((r) => setFocusMessage(r.ok ? "Staff compacted into wand." : r.error ?? "Could not transform."))}>Compact wand</button>
    </div>
    {focusMessage && <p role="status" className="hub-note">{focusMessage}</p>}
    <h3 className="hub-sub">Spell casting styles</h3>
    <p className="muted small">Choose a gesture for each learned spell. Casting gestures are visual only; ordinary spells fire immediately. Disintegration alone needs a chant. Grimoire swipes require your grimoire equipped.</p>
    {spells.map((id) => <label className="cast-style-row" key={id}>
      <span>{SKILLS[id]!.name}</span>
      <select value={getCastingStyle(id)} onChange={(e) => { setCastingStyle(id, e.target.value as CastingStyle); update(changes + 1); }}>
        {CASTING_STYLES.map((style) => <option key={style.id} value={style.id} disabled={style.id === "grimoire-swipe" && !grimoire}>{style.label}</option>)}
      </select>
    </label>)}
  </section>;
}
