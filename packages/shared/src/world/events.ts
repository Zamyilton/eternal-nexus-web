// World events: the dragon. Every so often a dragon flies across the sky over
// the capital, the Old Forest and the Open Plains, in every copy of every zone
// at once; very rarely it lands in the plains as a world boss. The game
// server decides when (and whether it lands) and sends each flight to every
// room; everything here is pure maths both sides share, so every player sees
// the dragon in the same place at the same moment.
//
// Canon: Dragons are "powerful and majestic creatures" of remote places
// (Types of Monsters); World Boss Events see "colossal world bosses" fought by
// Legends together, with epic loot (Events). Canon gives no Aetheria dragon,
// schedule, chance or path: all placeholders (docs/decisions.md).

import { wildsLayout, type WildsZoneId } from "../wilds/zones";

export type EventZone = "aetheria" | WildsZoneId;

export interface DragonFlight {
  id: string;
  /** "flyover" crosses plains → forest → capital; "landing" crosses capital → forest → plains and lands there. */
  kind: "flyover" | "landing";
  /** Server ms when it appears over the first zone. */
  startAt: number;
  /** Seeds where it breathes fire and how its path sways. */
  seed: number;
}

export const DRAGON_TUNING = {
  /** Real minutes between flights (a random time in this range; placeholders). */
  everyMinutes: [20, 35] as const,
  /** Chance a flight ends in a landing… */
  landingChance: 0.08,
  /** …but never twice within this many minutes. */
  landingCooldownMinutes: 120,
  /** A landed dragon that isn't slain flies off after this many minutes. */
  stayMinutes: 15,
  /** Height of its flight (metres) and of its hover once landed. */
  altitude: 34,
  hover: 4.5,
  /** Flame bursts per wilds zone on a flyover, and their size (metres). */
  breathsPerZone: 2,
  breathRadius: 6,
} as const;

/** When the dragon is over each zone, seconds after `startAt`: [enter, leave]. */
export const FLIGHT_WINDOWS: Record<DragonFlight["kind"], Record<EventZone, readonly [number, number]>> = {
  flyover: { plains: [0, 26], forest: [24, 44], aetheria: [42, 54], arcadia: [-1, -1] },
  landing: { aetheria: [0, 12], forest: [10, 30], plains: [28, 52], arcadia: [-1, -1] },
};
/** On a landing, the fight begins this many seconds after `startAt` (the dragon has touched down). */
export const LANDING_AT = 52;
/** The whole flight is over after this many seconds. */
export const FLIGHT_SECONDS = 56;

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Direction from the capital's centre towards its gate to the Old Forest (south-east). */
const CAPITAL_DIR = (() => {
  const x = 0.5;
  const z = Math.sqrt(3) / 2;
  return { x, z };
})();

export interface DragonPose {
  x: number;
  y: number;
  z: number;
  /** Heading (radians, 0 = +z). */
  yaw: number;
  /** Over this zone right now. */
  visible: boolean;
  /** 0–1 through this zone's window. */
  k: number;
  /** Diving to land (plains, landing flight). */
  landing: boolean;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Where the dragon is over `zone`, `t` seconds after the flight began. */
export function dragonPose(zone: EventZone, f: DragonFlight, t: number): DragonPose {
  const [a, b] = FLIGHT_WINDOWS[f.kind][zone];
  const k = Math.max(0, Math.min(1, (t - a) / (b - a)));
  const visible = t >= a && t <= b + (f.kind === "landing" && zone === "plains" ? 4 : 0);
  const sway = Math.sin(k * Math.PI * 2 + (f.seed % 100)) * 8;
  const alt = DRAGON_TUNING.altitude;
  if (zone === "aetheria") {
    // Over the capital: from the forest side (south-east) to the north-west on a flyover, the other way to land.
    const span = 130;
    const s = f.kind === "flyover" ? 1 - 2 * k : -1 + 2 * k;
    const x = CAPITAL_DIR.x * span * s + CAPITAL_DIR.z * sway;
    const z = CAPITAL_DIR.z * span * s - CAPITAL_DIR.x * sway;
    const dir = f.kind === "flyover" ? -1 : 1;
    return { x, y: alt + 6, z, yaw: Math.atan2(CAPITAL_DIR.x * dir, CAPITAL_DIR.z * dir), visible, k, landing: false };
  }
  const L = wildsLayout(zone);
  const reach = L.halfW + 60;
  if (f.kind === "landing" && zone === "plains" && L.landing) {
    // From the west edge to the Scorched Rise, dropping to a hover.
    const x0 = -reach;
    const x = x0 + (L.landing.x - x0) * smooth(k);
    const z = L.landing.z + sway * (1 - k);
    const y = alt + (DRAGON_TUNING.hover - alt) * smooth(Math.max(0, (k - 0.55) / 0.45));
    return { x, y, z, yaw: Math.PI / 2, visible, k, landing: k > 0.55 };
  }
  const westward = f.kind === "flyover";
  const x = westward ? reach - 2 * reach * k : -reach + 2 * reach * k;
  return { x, y: alt, z: sway, yaw: westward ? -Math.PI / 2 : Math.PI / 2, visible, k, landing: false };
}

export interface DragonBreath {
  /** Seconds after `startAt`. */
  t: number;
  /** Where the flames land (zone coordinates). */
  x: number;
  z: number;
}

/** Where a flyover breathes fire in a wilds zone (none over the capital: a Safe Zone; none on a landing approach). */
export function dragonBreaths(zone: EventZone, f: DragonFlight): DragonBreath[] {
  if (zone === "aetheria" || f.kind !== "flyover") return [];
  const rand = rng(f.seed ^ (zone === "forest" ? 0x5f3 : 0xa71));
  const [a, b] = FLIGHT_WINDOWS.flyover[zone];
  const L = wildsLayout(zone);
  const out: DragonBreath[] = [];
  for (let i = 0; i < DRAGON_TUNING.breathsPerZone; i++) {
    const t = a + (b - a) * (0.25 + 0.5 * ((i + rand()) / DRAGON_TUNING.breathsPerZone));
    const p = dragonPose(zone, f, t);
    // The flames land a little ahead of the dragon, inside the walkable ground.
    const x = Math.max(-L.halfW + 8, Math.min(L.halfW - 8, p.x - 10));
    const z = Math.max(-L.halfD + 8, Math.min(L.halfD - 8, p.z + (rand() - 0.5) * 30));
    out.push({ t, x, z });
  }
  return out;
}

/** Server → every client in every zone: a world event. */
export type WorldEvent =
  | { kind: "dragon"; flight: DragonFlight }
  /** The landed dragon was slain (by `by`) or flew away. */
  | { kind: "dragonEnd"; id: string; slain: boolean; by?: string };

export const WORLD_MESSAGES = {
  /** Server → client: a world event (WorldEvent). */
  event: "world:event",
  /** Server → client on joining: what's happening now (WorldEvent[]), with the server's clock. */
  now: "world:now",
} as const;

export interface WorldNow {
  serverTime: number;
  events: WorldEvent[];
}
