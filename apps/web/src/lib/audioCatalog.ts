// Names are the verified, uploaded assets under tools/audio/source/Pixabay.
// Served lazily by Next's static route. No music or SFX is bundled in JavaScript.
const base = "/audio/pixabay/";
const sfx = "/audio/sfx/";
export const audioAssets = {
  /** The main theme: an original orchestral piece (site, menus, creator, and first in the capital). */
  theme: "/audio/music/main-theme.mp3",
  /** "Legends Unbound", the second theme, a song (tools/audio/theme-lyrics.txt). */
  legendsUnbound: "/audio/music/legends-unbound-v2.mp3",
  /** Orchestral themes for the other planets: Arcadia, and Terra between the fights. */
  arcadiaTheme: "/audio/music/arcadia-theme.mp3",
  terraTheme: "/audio/music/terra-theme.mp3",
  /** The earlier Pixabay theme, now the wilds' score. */
  classicTheme: base + "eternal-nexus-main-theme.mp3",
  /** Original scores generated for the game (tools/audio/source/Higgsfield/music). */
  capitalScore: "/audio/music/capital-theme.mp3",
  battleScore: "/audio/music/dungeon-battle.mp3",
  /* Generated for the game (Mirelo SFX via Higgsfield; tools/audio/sfx-plan.json). */
  rainLoop: sfx + "rain-loop.mp3",
  thunderClose: sfx + "thunder-close.mp3",
  thunderFar: sfx + "thunder-far.mp3",
  lightningStrike: sfx + "lightning-strike.mp3",
  windGust: sfx + "wind-gust.mp3",
  fireCast: sfx + "fire-cast.mp3",
  fireImpact: sfx + "fire-impact.mp3",
  iceCast: sfx + "ice-cast.mp3",
  iceImpact: sfx + "ice-impact.mp3",
  lightningCast: sfx + "lightning-cast.mp3",
  lightningImpact: sfx + "lightning-impact.mp3",
  earthCast: sfx + "earth-cast.mp3",
  earthImpact: sfx + "earth-impact.mp3",
  waterCast: sfx + "water-cast.mp3",
  waterImpact: sfx + "water-impact.mp3",
  windCast: sfx + "wind-cast.mp3",
  windImpact: sfx + "wind-impact.mp3",
  lightCast: sfx + "light-cast.mp3",
  lightImpact: sfx + "light-impact.mp3",
  darkCast: sfx + "dark-cast.mp3",
  darkImpact: sfx + "dark-impact.mp3",
  heal: sfx + "heal.mp3",
  arcaneBolt: sfx + "arcane-bolt.mp3",
  wardUp: sfx + "ward-up.mp3",
  swordClash: sfx + "sword-clash.mp3",
  swordSwing: sfx + "sword-swing.mp3",
  bladeHit: sfx + "blade-hit.mp3",
  heavyImpact: sfx + "heavy-impact.mp3",
  trapGadget: sfx + "trap-gadget.mp3",
  boltShot: sfx + "bolt-shot.mp3",
  powerGlass: sfx + "power-glass.mp3",
  powerMagma: sfx + "power-magma.mp3",
  powerCrystal: sfx + "power-crystal.mp3",
  powerShadow: sfx + "power-shadow.mp3",
  powerStorm: sfx + "power-storm.mp3",
  powerAether: sfx + "power-aether.mp3",
  powerNature: sfx + "power-nature.mp3",
  powerSoul: sfx + "power-soul.mp3",
  powerIllusion: sfx + "power-illusion.mp3",
  powerCelestial: sfx + "power-celestial.mp3",
  village: base + "medieval_village_atmosphere.mp3",
  forest: base + "forest-ambiance-3mins32s.mp3",
  night: base + "night-atmosphere-with-crickets.mp3",
  wind: base + "soft-wind.mp3",
  cave: base + "cave-dripping.mp3",
  rain: sfx + "rain-loop.mp3",
  rainOld: base + "calm-rain-1min48s.mp3",
  fire: base + "fire-crackling-17s.mp3",
  dragonRoar: base + "dragon-roar.mp3",
  dragonRoarLong: base + "dragon-roar-long.mp3",
  dragonWing: base + "dragon-wings-flapping.mp3",
  dragonFire: base + "big-fire-blast-whoosh.mp3",
  explosion: base + "big-explosion.mp3",
  impact: base + "cinematic-impact-boom.mp3",
  levelUp: base + "level-up.mp3",
  sparkle: base + "magic-sparkle.mp3",
  magic: base + "magic%20spell.mp3",
  warp: base + "warp-magic.mp3",
  fireSpell: base + "short-fireball-whoosh.mp3",
  fireLong: base + "long-fireball-whoosh.mp3",
  iceSpell: base + "ice-spell-impact.mp3",
  lightningSpell: base + "lightning-spell.mp3",
  lightning: base + "lightning%20strike.mp3",
  earthSpell: base + "earth-spell.mp3",
  holySpell: base + "holy-healing-spell-type1.mp3",
  holySpell2: base + "holy-healing-spell-type2.mp3",
  thunder: base + "thunder-clap1.mp3",
  thunderLong: base + "thunder2.mp3",
  wolf: base + "wolf-howl-distant-1.mp3",
  wolfClose: base + "wolf-howl-close.mp3",
  skeleton: base + "skeleton1.mp3",
  zombie: base + "zombie-groan.mp3",
  monster: base + "monster-growl-short.mp3",
  monsterLong: base + "monster-growl-long.mp3",
  slime: base + "slime-jump.mp3",
} as const;

/** Pause the main score between each full play, keeping ambience uninterrupted. */
export const scoreSilenceMs = (random = Math.random()) =>
  20_000 + Math.max(0, Math.min(1, random)) * 70_000;

export type SampleName = keyof typeof audioAssets;

export function creatureVoice(kind: string): SampleName {
  if (/dragon|emberwing/.test(kind)) return "dragonRoar";
  if (/wolf|dire|hound|fox/.test(kind)) return "wolfClose";
  if (/skeleton|bone|wraith|shade/.test(kind)) return "skeleton";
  if (/zombie|undead|rott|ghoul/.test(kind)) return "zombie";
  if (/slime|blob|moss|spore/.test(kind)) return "slime";
  return "monsterLong";
}
export type AudioZone = "site" | "menu" | "creator" | "capital" | "forest" | "plains" | "arcadia" | "dungeon" | "duel";

/**
 * Each place's playlist: one track, a pause (scoreSilenceMs), then the next.
 * The main theme plays on the site and menus and opens the capital, so every
 * Legend hears it on arrival; "Legends Unbound" (the second theme) comes round
 * in Aetheria and Arcadia. The other planets open with their own orchestral
 * themes: Arcadia's, and Terra's, which takes turns with the battle score
 * (boss floors play the battle score only). The old Pixabay theme is kept on
 * disk (credits) but no longer played.
 */
export function scorePlaylist(zone: AudioZone, _night: boolean, _tier: number, boss: boolean): readonly string[] {
  switch (zone) {
    case "capital":
      return [audioAssets.theme, audioAssets.capitalScore, audioAssets.legendsUnbound];
    case "forest":
    case "plains":
      return [audioAssets.capitalScore, audioAssets.legendsUnbound, audioAssets.theme];
    case "arcadia":
      return [audioAssets.arcadiaTheme, audioAssets.legendsUnbound];
    case "dungeon":
      return boss ? [audioAssets.battleScore] : [audioAssets.terraTheme, audioAssets.battleScore];
    case "duel":
      return [audioAssets.battleScore];
    default:
      return [audioAssets.theme];
  }
}
/** The track for a place on turn `turn` of its playlist. */
export function scoreFor(zone: AudioZone, night: boolean, tier: number, boss: boolean, turn = 0): string {
  const list = scorePlaylist(zone, night, tier, boss);
  return list[Math.abs(turn) % list.length]!;
}
export function ambienceFor(zone: AudioZone, night: boolean): string | null {
  switch (zone) {
    case "capital": return night ? audioAssets.night : audioAssets.village;
    case "forest": return night ? audioAssets.night : audioAssets.forest;
    case "arcadia": return night ? audioAssets.night : audioAssets.forest;
    case "plains": return night ? audioAssets.night : audioAssets.wind;
    case "dungeon": return audioAssets.cave;
    default: return null;
  }
}

/** The cast and the landing sound of each element's spells (generated SFX). */
export const ELEMENT_SOUNDS: Record<string, { cast: SampleName; impact: SampleName }> = {
  fire: { cast: "fireCast", impact: "fireImpact" },
  ice: { cast: "iceCast", impact: "iceImpact" },
  lightning: { cast: "lightningCast", impact: "lightningImpact" },
  earth: { cast: "earthCast", impact: "earthImpact" },
  water: { cast: "waterCast", impact: "waterImpact" },
  wind: { cast: "windCast", impact: "windImpact" },
  light: { cast: "lightCast", impact: "lightImpact" },
  holy: { cast: "lightCast", impact: "heal" },
  dark: { cast: "darkCast", impact: "darkImpact" },
};
