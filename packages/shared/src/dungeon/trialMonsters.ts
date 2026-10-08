// The constructs and echoes the trainers raise for rank trials (trials.ts).
// Canon type: Constructs ("artificial beings created through arcane rituals…
// or magical craftsmanship"). Names, looks and numbers are placeholders. An
// echo is drawn as a glowing, see-through copy of its trainer.

import type { MonsterDef, MonsterLook } from "./monsters";

const look = (body: MonsterLook["body"], gear: MonsterLook["gear"], scale: number, tint: string, glow: string, opacity = 1, echo?: string): MonsterLook => ({
  body,
  gear,
  scale,
  tint,
  glow,
  opacity,
  ...(echo ? { echo } : {}),
});

const m = (d: Omit<MonsterDef, "placeholder">): MonsterDef => ({ ...d, placeholder: true });

export const TRIAL_MONSTERS: MonsterDef[] = [
  /* Zodiac Paragon Kaelan's ring */
  m({ kind: "blade-construct", name: "Blade Construct", canonType: "Constructs", ai: "chaser", hp: 40, speed: 3, radius: 0.45, damage: 9, nexium: 0,
    look: look("warrior", ["blade"], 1, "#B8C2D0", "#E8C46A") }),
  m({ kind: "bulwark-construct", name: "Bulwark Construct", canonType: "Constructs", ai: "heavy", hp: 90, speed: 1.9, radius: 0.6, damage: 15, nexium: 0,
    look: look("warrior", ["axe", "shield_large_a"], 1.25, "#9AA4B4", "#E8C46A") }),
  m({ kind: "echo-kaelan", name: "Echo of Kaelan", canonType: "Constructs", ai: "heavy", hp: 380, speed: 2.4, radius: 0.55, damage: 18, nexium: 0,
    look: look("echo", [], 1.1, "#FFF3D6", "#E8C46A", 0.82, "kaelan") }),
  /* Astral Transmuter Thalorin's ring */
  m({ kind: "arcane-construct", name: "Arcane Construct", canonType: "Constructs", ai: "caster", hp: 36, speed: 2, radius: 0.45, damage: 11, nexium: 0, cooldown: 2.8, blast: 1.6,
    look: look("mage", ["staff"], 1, "#B9A8E8", "#A98BFF") }),
  m({ kind: "mana-wisp", name: "Mana Wisp", canonType: "Constructs", ai: "ranged", hp: 28, speed: 2.6, radius: 0.4, damage: 9, nexium: 0, cooldown: 2.2,
    look: look("minion", [], 0.8, "#C9B8FF", "#A98BFF", 0.85) }),
  m({ kind: "echo-thalorin", name: "Echo of Thalorin", canonType: "Constructs", ai: "caster", hp: 320, speed: 2, radius: 0.55, damage: 17, nexium: 0, cooldown: 2.1, blast: 2.2,
    look: look("echo", [], 1.1, "#EDE6FF", "#A98BFF", 0.82, "thalorin") }),
  /* Commander Rorik's ring */
  m({ kind: "drill-construct", name: "Drill Construct", canonType: "Constructs", ai: "chaser", hp: 34, speed: 3.4, radius: 0.42, damage: 8, nexium: 0,
    look: look("rogue", [], 1, "#C8B898", "#FF8A3D") }),
  m({ kind: "bolt-construct", name: "Bolt Construct", canonType: "Constructs", ai: "archer", hp: 34, speed: 2.4, radius: 0.45, damage: 8, nexium: 0, cooldown: 2.4, shots: 3, spread: 0.3,
    look: look("rogue", ["crossbow"], 1, "#B8A888", "#FF8A3D") }),
  m({ kind: "echo-rorik", name: "Echo of Rorik", canonType: "Constructs", ai: "chaser", hp: 340, speed: 3.2, radius: 0.55, damage: 15, nexium: 0,
    look: look("echo", [], 1.1, "#FFE2C8", "#FF8A3D", 0.82, "rorik") }),
];

