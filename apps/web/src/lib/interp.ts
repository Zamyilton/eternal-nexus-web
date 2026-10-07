// Smooth movement for things the server moves (other Legends, monsters):
// snapshot interpolation. Each update is kept with the time it arrived, and
// the scene draws them a little in the past, sliding between the two updates
// either side of that moment. A short gap in updates (a mobile-data hiccup)
// is covered by carrying on briefly in the same direction, then holding, so
// nobody teleports; a real teleport (a jump of metres) snaps.
//
// The delay adapts to how often updates actually arrive: about 1.5 gaps,
// i.e. ~150 ms for Legends near you (10 a second) and ~800 ms for the coarse
// positions of those further away (2 a second).

export interface Pose {
  x: number;
  z: number;
  rot: number;
}

interface Sample extends Pose {
  t: number;
}

const MAX_SAMPLES = 12;
/** How long to keep moving on past the last update before holding still, ms. */
const EXTRAPOLATE_MS = 220;

const lerpAngle = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

export class Track {
  private samples: Sample[] = [];
  /** Typical time between updates, ms (smoothed). */
  private gap: number;
  /** Jumps longer than this (metres) are teleports: no sliding across town. */
  private snap: number;

  constructor(expectedGapMs = 100, snapMetres = 5) {
    this.gap = expectedGapMs;
    this.snap = snapMetres;
  }

  /** Adds an update that arrived at `t` (performance.now()). Repeats of the last one are ignored. */
  push(t: number, x: number, z: number, rot: number) {
    const s = this.samples;
    const last = s[s.length - 1];
    if (last) {
      if (x === last.x && z === last.z && rot === last.rot) return;
      const dt = t - last.t;
      if (Math.hypot(x - last.x, z - last.z) > this.snap) {
        s.length = 0;
      } else if (dt > this.gap * 2.5) {
        // Starting off after standing still: move from where they stood, over one usual gap,
        // rather than drifting there across the whole time they stood.
        s.push({ t: t - this.gap, x: last.x, z: last.z, rot: last.rot });
      } else if (dt > 0) {
        this.gap += (Math.min(dt, 1500) - this.gap) * 0.15;
      }
    }
    s.push({ t, x, z, rot });
    if (s.length > MAX_SAMPLES) s.splice(0, s.length - MAX_SAMPLES);
  }

  /** How far behind real time the track is drawn, ms. */
  delay(): number {
    return Math.min(900, Math.max(70, this.gap * 1.5 + 25));
  }

  /** Has it had at least one update? */
  get ready(): boolean {
    return this.samples.length > 0;
  }

  /** Where to draw it at `now` (written into `out`, which is returned). */
  sample(now: number, out: Pose): Pose {
    const s = this.samples;
    if (!s.length) return out;
    const rt = now - this.delay();
    const first = s[0]!;
    const last = s[s.length - 1]!;
    if (s.length === 1 || rt <= first.t) {
      const p = rt <= first.t ? first : last;
      out.x = p.x;
      out.z = p.z;
      out.rot = p.rot;
      return out;
    }
    if (rt >= last.t) {
      // Past the newest update: keep going the same way for a moment, then hold.
      const prev = s[s.length - 2]!;
      const span = last.t - prev.t;
      const ahead = Math.min(rt - last.t, EXTRAPOLATE_MS);
      const k = span > 0 ? ahead / span : 0;
      out.x = last.x + (last.x - prev.x) * k;
      out.z = last.z + (last.z - prev.z) * k;
      out.rot = last.rot;
      return out;
    }
    for (let i = s.length - 1; i > 0; i--) {
      const a = s[i - 1]!;
      const b = s[i]!;
      if (rt >= a.t) {
        const k = b.t > a.t ? (rt - a.t) / (b.t - a.t) : 1;
        out.x = a.x + (b.x - a.x) * k;
        out.z = a.z + (b.z - a.z) * k;
        out.rot = lerpAngle(a.rot, b.rot, k);
        return out;
      }
    }
    return out;
  }
}

/**
 * Tracks for many things read straight from the room state each frame
 * (Terra's monsters and party Legends): a new value is noticed when it
 * changes, and timed then.
 */
export class TrackSet {
  private tracks = new Map<string, { track: Track; seen: number }>();
  private calls = 0;
  constructor(private expectedGapMs: number) {}

  observe(id: string, now: number, x: number, z: number, rot: number): Track {
    let t = this.tracks.get(id);
    if (!t) this.tracks.set(id, (t = { track: new Track(this.expectedGapMs), seen: now }));
    t.seen = now;
    t.track.push(now, x, z, rot);
    // Now and then, forget the ones that are gone (killed monsters, Legends who left).
    if (++this.calls % 500 === 0) for (const [k, v] of this.tracks) if (now - v.seen > 5000) this.tracks.delete(k);
    return t.track;
  }
}
