// XP Multiplier Events (canon "Leveling System → XP Multiplier Events").
//
// Canon: "Periodically, the Nexus enters states that amplify XP gain across
// the board. These events are time-limited and announced in advance."
//  - Nexus Surge: "a galaxy-wide x2 XP multiplier lasting 24 real-time hours.
//    Rare and unpredictable."
//  - Festival Bonus: "during holiday events on Planet Aetheria, all training
//    ground and quest XP is boosted by x1.5."
// The schedule is worked out from the calendar with a fixed seed, so every
// server and every client agrees without storing anything, and the client
// can announce a Surge a day before it starts. How often, which days and the
// festival dates are placeholders (docs/decisions.md, "XP events").

const DAY = 86_400_000;
const WAT = 3_600_000; // Nigeria (WAT) is UTC+1: days run midnight to midnight there.

export interface XpEvent {
  kind: "surge" | "festival";
  name: string;
  /** Multiplies XP from fights (surge) or from quests and training (festival). */
  multiplier: number;
  /** What it boosts. */
  applies: "all" | "quests";
  startsAt: number;
  endsAt: number;
}

/** A Surge in roughly one week in four, on a seeded day of that week, starting at midnight WAT. */
const SURGE = { everyWeeks: 4, multiplier: 2, hours: 24, announceHours: 24 } as const;

function hash(n: number): number {
  let x = (n ^ 0x2c1b3c6d) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x297a2d39) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x9e3779b1) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

/** Monday-start week index (WAT) for a time. */
const weekOf = (t: number) => Math.floor((t + WAT + 3 * DAY) / (7 * DAY));
const weekStart = (w: number) => w * 7 * DAY - 3 * DAY - WAT;

/** The Surge scheduled in week `w`, if any. */
function surgeInWeek(w: number): XpEvent | null {
  const h = hash(w);
  if (h % SURGE.everyWeeks !== 0) return null;
  const day = (h >>> 8) % 7;
  const startsAt = weekStart(w) + day * DAY;
  return { kind: "surge", name: "Nexus Surge", multiplier: SURGE.multiplier, applies: "all", startsAt, endsAt: startsAt + SURGE.hours * 3_600_000 };
}

/** Aetheria's festivals (month 1–12, days, inclusive), the same every year. */
export const FESTIVALS: ReadonlyArray<{ name: string; month: number; from: number; to: number }> = [
  { name: "Festival of the New Year", month: 1, from: 1, to: 2 },
  { name: "Festival of Summoning", month: 6, from: 20, to: 22 },
  { name: "Festival of Lights", month: 12, from: 24, to: 26 },
];

function festivalAt(now: number): XpEvent | null {
  const d = new Date(now + WAT);
  const y = d.getUTCFullYear();
  for (const f of FESTIVALS) {
    const startsAt = Date.UTC(y, f.month - 1, f.from) - WAT;
    const endsAt = Date.UTC(y, f.month - 1, f.to + 1) - WAT;
    if (now >= startsAt && now < endsAt) return { kind: "festival", name: f.name, multiplier: 1.5, applies: "quests", startsAt, endsAt };
  }
  return null;
}

/** Events running at `now`. */
export function xpEventsAt(now: number): XpEvent[] {
  const out: XpEvent[] = [];
  const w = weekOf(now);
  for (const s of [surgeInWeek(w - 1), surgeInWeek(w)]) if (s && now >= s.startsAt && now < s.endsAt) out.push(s);
  const f = festivalAt(now);
  if (f) out.push(f);
  return out;
}

/** The next Surge that hasn't ended, if it's announced yet (within a day of starting) or running. */
export function announcedSurge(now: number): XpEvent | null {
  const w = weekOf(now);
  for (const s of [surgeInWeek(w - 1), surgeInWeek(w), surgeInWeek(w + 1)]) {
    if (s && now < s.endsAt && s.startsAt - now <= SURGE.announceHours * 3_600_000) return s;
  }
  return null;
}

/** XP multiplier for fights (Terra, the wilds) at `now`. */
export function combatXpMultiplier(now: number): number {
  return xpEventsAt(now).reduce((m, e) => (e.applies === "all" ? m * e.multiplier : m), 1);
}
/** XP multiplier for quests and missions at `now` (a Surge counts too). */
export function questXpMultiplier(now: number): number {
  return xpEventsAt(now).reduce((m, e) => m * e.multiplier, 1);
}
