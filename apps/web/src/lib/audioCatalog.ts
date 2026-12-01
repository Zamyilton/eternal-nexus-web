// Names are the verified, uploaded assets under tools/audio/source/Pixabay.
// Served lazily by Next's static route. No music or SFX is bundled in JavaScript.
const base = "/audio/pixabay/";
export const audioAssets = {
  /** "Legends Unbound", the game's own theme song (tools/audio/theme-lyrics.txt). */
  theme: "/audio/music/legends-unbound.mp3",
  /** The earlier Pixabay theme, now the wilds' score. */
  classicTheme: base + "eternal-nexus-main-theme.mp3",
  /** Original scores generated for the game (tools/audio/source/Higgsfield/music). */
  capitalScore: "/audio/music/capital-theme.mp3",
  battleScore: "/audio/music/dungeon-battle.mp3",
  village: base + "medieval_village_atmosphere.mp3",
  forest: base + "forest-ambiance-3mins32s.mp3",
  night: base + "night-atmosphere-with-crickets.mp3",
  wind: base + "soft-wind.mp3",
  cave: base + "cave-dripping.mp3",
  rain: base + "calm-rain-1min48s.mp3",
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

// The theme song for the site and menus; the earlier theme for the wilds; the capital its own calm score;
// Terra and duels the driving battle score. Add new scores here as supplied.
export function scoreFor(zone: AudioZone, _night: boolean, _tier: number, _boss: boolean): string {
  switch (zone) {
    case "capital":
    case "arcadia":
      return audioAssets.capitalScore;
    case "dungeon":
    case "duel":
      return audioAssets.battleScore;
    case "forest":
    case "plains":
      return audioAssets.classicTheme;
    default:
      return audioAssets.theme;
  }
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
