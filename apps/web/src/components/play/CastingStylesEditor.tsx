"use client";

import { useState } from "react";
import { GEAR, SKILLS, type ProgressDoc } from "@eternal-nexus/shared";
import { CASTING_STYLES, getCastingStyle, setCastingStyle, type CastingStyle } from "@/lib/castingStyles";

export function CastingStylesEditor({ progress }: { progress: ProgressDoc }) {
  const [changes, update] = useState(0);
  const weapon = progress.gear.find((item) => item.id === progress.equipped.weapon);
  const grimoire = weapon && GEAR[weapon.base]?.look.kind === "weapon" && GEAR[weapon.base].look.model === "grimoire";
  const spells = progress.skills.filter((id) => SKILLS[id] && SKILLS[id]!.classId === "mage" && !SKILLS[id]!.retired);
  return <section className="cast-styles">
    <h3 className="hub-sub">Spell casting styles</h3>
    <p className="muted small">Choose a gesture for each learned spell. These preferences affect your local spell visuals, not damage or chant time. Grimoire swipes require your grimoire equipped.</p>
    {spells.map((id) => <label className="cast-style-row" key={id}>
      <span>{SKILLS[id]!.name}</span>
      <select value={getCastingStyle(id)} onChange={(e) => { setCastingStyle(id, e.target.value as CastingStyle); update(changes + 1); }}>
        {CASTING_STYLES.map((style) => <option key={style.id} value={style.id} disabled={style.id === "grimoire-swipe" && !grimoire}>{style.label}</option>)}
      </select>
    </label>)}
  </section>;
}
