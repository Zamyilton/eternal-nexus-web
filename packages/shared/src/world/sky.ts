// The living sky: one game clock for everyone, the sun and moon it moves, and
// each zone's weather. The game server owns all of it (it sends its own time
// and each zone's weather); everything here is pure maths both sides share,
// so every player computes the same sky from the same numbers.
//
// Canon gives no calendar, day names, day length or weather: every number
// below is a placeholder (docs/decisions.md → "Sky, weather and the
// cinematic look").

/* ---------- The clock ---------- */

export type SkyPhase = "dawn" | "day" | "dusk" | "night";
export const SKY_PHASES: readonly SkyPhase[] = ["dawn", "day", "dusk", "night"];

export const SKY_TUNING = {
  /**
   * Real minutes in each part of a game day, in order. 100 in all, so a game
   * day doesn't divide a real one: the hour you play drifts through the cycle
   * from one real day to the next.
   */
  phases: [
    ["dawn", 10],
    ["day", 60],
    ["dusk", 10],
    ["night", 20],
  ] as ReadonlyArray<readonly [SkyPhase, number]>,
  /** Clock hours each part covers on the HUD clock (night runs past midnight to 05:00). */
  hours: { dawn: [5, 7], day: [7, 18], dusk: [18, 20], night: [20, 29] } as Record<SkyPhase, readonly [number, number]>,
  /** When game day 1 began, at the first light of dawn (real time, UTC). */
  epoch: Date.UTC(2026, 0, 1, 0, 0, 0),
  /** The moon's phases take this many game days (new → full → new). */
  lunarDays: 8,
  /** Highest the sun climbs (radians above the horizon). */
  sunPeak: (62 * Math.PI) / 180,
  /** Highest the moon climbs. */
  moonPeak: (48 * Math.PI) / 180,
} as const;

export const DAY_MS = SKY_TUNING.phases.reduce((sum, [, m]) => sum + m, 0) * 60_000;

export interface GameClock {
  /** Game days since the epoch, from 1. */
  day: number;
  /** How far through the game day (0 = start of dawn … 1). */
  cycle: number;
  phase: SkyPhase;
  /** How far through the current phase (0–1). */
  phaseT: number;
  /** Real milliseconds until the next phase begins. */
  phaseLeftMs: number;
  /** HUD clock: 0–23 and 0–59. */
  hour: number;
  minute: number;
  /** "07:42". */
  label: string;
}

/** The game clock at a real time (ms since 1970, the server's clock). */
export function gameClock(ms: number): GameClock {
  const since = ms - SKY_TUNING.epoch;
  const dayIndex = Math.floor(since / DAY_MS);
  const into = since - dayIndex * DAY_MS;
  let start = 0;
  for (const [phase, minutes] of SKY_TUNING.phases) {
    const len = minutes * 60_000;
    if (into < start + len || phase === "night") {
      const phaseT = Math.min(1, Math.max(0, (into - start) / len));
      const [h0, h1] = SKY_TUNING.hours[phase];
      const hours = h0 + (h1 - h0) * phaseT;
      const total = Math.floor(hours * 60) % (24 * 60);
      const hour = Math.floor(total / 60);
      const minute = total % 60;
      return {
        day: dayIndex + 1,
        cycle: into / DAY_MS,
        phase,
        phaseT,
        phaseLeftMs: Math.max(0, start + len - into),
        hour,
        minute,
        label: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
      };
    }
    start += len;
  }
  throw new Error("unreachable");
}

/** Real ms from `ms` until the next start of `phase` (0 if it's starting now). */
export function msUntilPhase(ms: number, phase: SkyPhase): number {
  let start = 0;
  for (const [p, minutes] of SKY_TUNING.phases) {
    if (p === phase) break;
    start += minutes * 60_000;
  }
  const into = (((ms - SKY_TUNING.epoch) % DAY_MS) + DAY_MS) % DAY_MS;
  return (start - into + DAY_MS) % DAY_MS;
}

/* ---------- Sun and moon ---------- */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SkyBodies {
  /** Towards the sun (unit vector, world space: +x east, +y up, +z south). Below the horizon when y < 0. */
  sun: Vec3;
  /** Towards the moon. */
  moon: Vec3;
  /** 0 new moon … 0.5 full … 1 new again. */
  moonPhase: number;
  /** How lit the moon's face is (0 new, 1 full). */
  moonLight: number;
  /** 0 at night … 1 in full daylight (smooth through dawn and dusk). */
  daylight: number;
  /** Golden-hour strength: 1 with the sun just over the horizon, 0 high up or well below. */
  golden: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The sun rises in the middle of dawn and sets in the middle of dusk, so dawn
 * and dusk each have a half of twilight and a half of low, golden sun. It
 * crosses the sky from east to west, a little to the south (shadows fall
 * north-west in the morning, north-east in the evening, short at noon).
 */
export function skyBodies(clock: GameClock): SkyBodies {
  const minutes = clock.cycle * (DAY_MS / 60_000);
  const [, dawn] = SKY_TUNING.phases[0]!;
  const [, day] = SKY_TUNING.phases[1]!;
  const [, dusk] = SKY_TUNING.phases[2]!;
  const rise = dawn / 2;
  const set = dawn + day + dusk / 2;
  const total = DAY_MS / 60_000;
  // The sun's angle along its circle: 0 at sunrise, π at sunset, 2π at the next sunrise.
  let a: number;
  if (minutes >= rise && minutes < set) a = (Math.PI * (minutes - rise)) / (set - rise);
  else {
    const night = total - (set - rise);
    const after = (minutes - set + total) % total;
    a = Math.PI + (Math.PI * after) / night;
  }
  const along = (angle: number, peak: number, south: number): Vec3 => {
    const up = Math.sin(angle) * Math.sin(peak);
    const x = Math.cos(angle);
    const z = south * Math.max(0.2, Math.cos(peak));
    const len = Math.hypot(x, up, z);
    return { x: x / len, y: up / len, z: z / len };
  };
  const sun = along(a, SKY_TUNING.sunPeak, 0.55);
  const moon = along(a + Math.PI, SKY_TUNING.moonPeak, 0.35);
  const moonPhase = (((clock.day - 1) % SKY_TUNING.lunarDays) + clock.cycle) / SKY_TUNING.lunarDays;
  return {
    sun,
    moon,
    moonPhase,
    moonLight: 0.5 - 0.5 * Math.cos(moonPhase * Math.PI * 2),
    daylight: smooth(-0.14, 0.22, sun.y),
    golden: smooth(-0.1, 0.04, sun.y) * (1 - smooth(0.22, 0.5, sun.y)),
  };
}

/* ---------- Weather ---------- */

export const WEATHERS = ["clear", "overcast", "rain", "storm", "fog", "haze"] as const;
export type Weather = (typeof WEATHERS)[number];

/** The places with their own sky. Terra's dungeon lies under Terra's weather. */
export type SkyZone = "aetheria" | "terra";
export const SKY_ZONES: readonly SkyZone[] = ["aetheria", "terra"];

export interface WeatherLook {
  /** Shown on the HUD. */
  name: string;
  /** Cloud cover, 0–1. */
  cloud: number;
  /** Rain, 0–1 (1: a downpour). */
  rain: number;
  /** How far a Legend can see, in metres (fog closes in to this). */
  visibility: number;
  /** Dust or mist in the air, 0–1 (thickens light shafts, softens the distance). */
  haze: number;
  /** Wind strength, 0–1. */
  wind: number;
  /** Lightning, 0–1. */
  storm: number;
}

export const WEATHER_LOOK: Record<Weather, WeatherLook> = {
  clear: { name: "Clear", cloud: 0.15, rain: 0, visibility: 150, haze: 0.08, wind: 0.25, storm: 0 },
  overcast: { name: "Overcast", cloud: 0.85, rain: 0, visibility: 130, haze: 0.18, wind: 0.4, storm: 0 },
  rain: { name: "Rain", cloud: 0.95, rain: 0.75, visibility: 75, haze: 0.3, wind: 0.55, storm: 0 },
  storm: { name: "Thunderstorm", cloud: 1, rain: 1, visibility: 48, haze: 0.4, wind: 0.95, storm: 1 },
  fog: { name: "Fog", cloud: 0.6, rain: 0, visibility: 34, haze: 0.85, wind: 0.08, storm: 0 },
  // The Harmattan: the dry, dusty wind of West Africa's dry season. Hazy, golden, dry.
  haze: { name: "Harmattan haze", cloud: 0.25, rain: 0, visibility: 55, haze: 0.75, wind: 0.5, storm: 0 },
};

/**
 * Terra's dungeon lies under Terra's weather: what happens above reaches
 * below as atmosphere instead.
 */
export const UNDERGROUND_LOOK: Record<Weather, { name: string; note: string; visibility: number; haze: number }> = {
  clear: { name: "Still air", note: "Dust hangs in the torchlight.", visibility: 60, haze: 0.2 },
  overcast: { name: "Cold draughts", note: "A chill moves through the halls; the torches lean.", visibility: 56, haze: 0.25 },
  rain: { name: "Dripping water", note: "Rain on the surface seeps through: water drips and mist gathers.", visibility: 44, haze: 0.45 },
  storm: { name: "Tremors", note: "A storm rages above: thunder shakes dust from the ceiling.", visibility: 40, haze: 0.5 },
  fog: { name: "Ground mist", note: "A low mist crawls across the floor.", visibility: 34, haze: 0.7 },
  haze: { name: "Dust haze", note: "Fine dust blows down from the surface.", visibility: 42, haze: 0.65 },
};

export interface ZoneWeather {
  zone: SkyZone;
  /** The weather it's changing from (the same as `to` once settled). */
  from: Weather;
  /** The weather it's changing to, or settled on. */
  to: Weather;
  /** Real ms (server clock) the change began. */
  since: number;
  /** How long the change takes, in ms (weather never snaps). */
  blend: number;
  /** When this spell of weather ends and the next change begins. */
  until: number;
}

/** How far the change has gone (0 still `from`, 1 fully `to`), eased. */
export function weatherProgress(w: ZoneWeather, ms: number): number {
  if (w.from === w.to || w.blend <= 0) return 1;
  return smooth(0, 1, (ms - w.since) / w.blend);
}

/** The weather's look right now, blended across a change. */
export function weatherLookAt(w: ZoneWeather, ms: number): WeatherLook & { k: number } {
  const k = weatherProgress(w, ms);
  const a = WEATHER_LOOK[w.from];
  const b = WEATHER_LOOK[w.to];
  const mix = (x: number, y: number) => x + (y - x) * k;
  return {
    name: k < 0.5 ? a.name : b.name,
    cloud: mix(a.cloud, b.cloud),
    rain: mix(a.rain, b.rain),
    visibility: mix(a.visibility, b.visibility),
    haze: mix(a.haze, b.haze),
    wind: mix(a.wind, b.wind),
    storm: mix(a.storm, b.storm),
    k,
  };
}

/** What a Legend in that weather sees of it: the weather they're heading into once it's half done. */
export function weatherNow(w: ZoneWeather, ms: number): Weather {
  return weatherProgress(w, ms) < 0.5 ? w.from : w.to;
}

/* ---------- How the weather changes (the server rolls it) ---------- */

export const WEATHER_TUNING = {
  /** A spell of weather lasts this long (real minutes), storms shorter. */
  spellMinutes: [14, 36] as const,
  stormMinutes: [6, 12] as const,
  /** A change takes this long (real seconds). */
  blendSeconds: [90, 180] as const,
  /** An owner's change (Admin → Sky) takes this long and holds this long (real seconds / minutes). */
  adminBlendSeconds: 20,
  adminHoldMinutes: 20,
  /**
   * What tends to follow what (weights). Storms come out of rain or heavy
   * cloud and clear back through rain; fog lifts to clear skies.
   */
  next: {
    clear: { clear: 3, overcast: 3.5, fog: 1.5, haze: 2 },
    overcast: { clear: 3.5, rain: 3.5, storm: 1, fog: 2 },
    rain: { overcast: 4.5, storm: 2, clear: 2, fog: 1.5 },
    storm: { rain: 6, overcast: 4 },
    fog: { clear: 5, overcast: 3.5, haze: 1.5 },
    haze: { clear: 6, overcast: 2.5, fog: 1.5 },
  } as Record<Weather, Partial<Record<Weather, number>>>,
  /**
   * The Harmattan season (real months, 0 = January): November to February,
   * the West African dry season. Haze is far likelier, rain and storms rarer.
   */
  harmattanMonths: [10, 11, 0, 1] as readonly number[],
  harmattan: { haze: 3, rain: 0.35, storm: 0.25 } as Partial<Record<Weather, number>>,
  /** Morning fog: a change during dawn makes fog likelier. */
  dawnFog: 2.2,
  /** Terra's own leanings (a harsher, drier world). */
  terra: { haze: 1.5, rain: 0.7, fog: 1.2 } as Partial<Record<Weather, number>>,
} as const;

/** The next weather for a zone after `from`, using `rand` (0–1). */
export function rollNextWeather(zone: SkyZone, from: Weather, ms: number, rand: () => number): Weather {
  const weights = { ...WEATHER_TUNING.next[from] };
  const month = new Date(ms).getUTCMonth();
  const scale = (table: Partial<Record<Weather, number>>) => {
    for (const [w, k] of Object.entries(table) as Array<[Weather, number]>) if (weights[w] !== undefined) weights[w] = weights[w]! * k;
  };
  if (WEATHER_TUNING.harmattanMonths.includes(month)) scale(WEATHER_TUNING.harmattan);
  if (zone === "terra") scale(WEATHER_TUNING.terra);
  if (gameClock(ms).phase === "dawn" && weights.fog !== undefined) weights.fog *= WEATHER_TUNING.dawnFog;
  const entries = Object.entries(weights) as Array<[Weather, number]>;
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [w, k] of entries) {
    r -= k;
    if (r <= 0) return w;
  }
  return entries[entries.length - 1]![0];
}

/** How long a spell of `weather` lasts (ms), using `rand`. */
export function rollSpellMs(weather: Weather, rand: () => number): number {
  const [lo, hi] = weather === "storm" ? WEATHER_TUNING.stormMinutes : WEATHER_TUNING.spellMinutes;
  return Math.round((lo + (hi - lo) * rand()) * 60_000);
}

/** The next change for a zone: from what it's settled on to a new roll. */
export function nextZoneWeather(current: ZoneWeather, ms: number, rand: () => number): ZoneWeather {
  const from = current.to;
  const to = rollNextWeather(current.zone, from, ms, rand);
  const [b0, b1] = WEATHER_TUNING.blendSeconds;
  const blend = to === from ? 0 : Math.round((b0 + (b1 - b0) * rand()) * 1000);
  return { zone: current.zone, from, to, since: ms, blend, until: ms + blend + rollSpellMs(to, rand) };
}

/* ---------- Light gameplay effects ---------- */

/**
 * Night in the wilds (Terra; Aetheria's capital has no monsters): monsters
 * hit harder and take more killing, and pay better. Applied when a floor
 * begins, so a fight never changes strength halfway through.
 */
export const NIGHT_BONUS = { monsterHp: 1.12, monsterDamage: 1.1, nexium: 1.25, xp: 1.15 } as const;

/** Whether the night bonus applies at this moment. */
export function isNightAt(ms: number): boolean {
  return gameClock(ms).phase === "night";
}

/**
 * How far a Legend can see in this weather (metres): fog, storms, rain and
 * haze close the distance in; underground, Terra's atmosphere does.
 */
export function visibilityAt(w: ZoneWeather, ms: number, underground = false): number {
  if (!underground) return weatherLookAt(w, ms).visibility;
  const k = weatherProgress(w, ms);
  const a = UNDERGROUND_LOOK[w.from].visibility;
  return a + (UNDERGROUND_LOOK[w.to].visibility - a) * k;
}

/* ---------- Messages ---------- */

export const SKY_MESSAGES = {
  /** Server → client: the server's clock and this zone's weather (on joining, and whenever it changes). */
  state: "sky:state",
} as const;

export interface SkyState {
  /** The server's clock (ms) when this was sent; the client keeps the offset. */
  serverNow: number;
  /** An owner's shift of the game clock (Admin → Sky), in ms; part of the clock everyone shares. */
  clockShift: number;
  weather: ZoneWeather;
}

/** The game time for everyone: real server time plus the owner's shift. */
export function skyTime(serverMs: number, clockShift: number): number {
  return serverMs + clockShift;
}
