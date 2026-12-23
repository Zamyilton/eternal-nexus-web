// Colours for the path and rank skills' effects (paths.ts, combat.ts), shared
// by the 3D scene (SpellFields) and the 2D view (Dungeon2D).

/** Lasting areas: Blade Storm, Mana Tempest, Contraband Cloud, Curse of Weakness. */
export const PATH_FIELDS: Record<string, { color: string; accent: string; additive: boolean; opacity: number }> = {
  blades: { color: "#E8C46A", accent: "#FFF3D6", additive: true, opacity: 0.3 },
  tempest: { color: "#A98BFF", accent: "#EDE6FF", additive: true, opacity: 0.38 },
  contraband: { color: "#5E6B4A", accent: "#B5C27A", additive: false, opacity: 0.5 },
  curse: { color: "#5A2A4A", accent: "#E5484D", additive: false, opacity: 0.45 },
  // The web edition's own elements (magic.ts): Maelstrom, Cyclone, Dawn Pillar, Nightfall.
  maelstrom: { color: "#3FA9F5", accent: "#CDEBFF", additive: true, opacity: 0.4 },
  cyclone: { color: "#9FE8C8", accent: "#F0FFF8", additive: true, opacity: 0.32 },
  dawn: { color: "#FFF1B0", accent: "#FFFFFF", additive: true, opacity: 0.42 },
  nightfall: { color: "#2A1B4A", accent: "#7A4FD6", additive: false, opacity: 0.55 },
};

/** Auras of a buff on a Legend (Berserker Rage, Elemental Surge, Blessing of Strength, Gold Rush, Patronage). */
export const BUFF_COLOR: Record<string, string> = {
  rage: "#E5484D",
  surge: "#A98BFF",
  blessing: "#E8C46A",
  gold: "#FFD76A",
  patron: "#7CF2B0",
  // Seraphina's Hawk Eye.
  hawk: "#9FE8C8",
};

/** The streak a dash leaves (Lunge, Shadowstep, Teleport). */
export const DASH_COLOR: Record<string, string> = {
  lunge: "#E8C46A",
  shadow: "#6A4FA0",
  blink: "#A98BFF",
  leap: "#FFE2A8",
};

/** A cut of force or a beam along a line (Sky-Splitter, Astral Beam). */
export const STRIKE_COLOR: Record<string, string> = {
  slash: "#FFF3D6",
  beam: "#A98BFF",
  thrust: "#FFF3D6",
};

/** Turrets: the Gadget Drone hovers; the Arc Turret crackles; the Grand Turret is bigger. */
export const TURRET_LOOK: Record<string, { head: string; hover: number; scale: number }> = {
  drone: { head: "#7FB6D8", hover: 1.1, scale: 0.8 },
  arc: { head: "#FFE27A", hover: 0, scale: 1 },
  battery: { head: "#E8C46A", hover: 0, scale: 1.35 },
};

/** Walls: Terraform's stone, the Forged Barricade's planks. */
export const WALL_COLOR = {
  stone: "#8C7458",
  wood: "#7A5230",
} as const;
