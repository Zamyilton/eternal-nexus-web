// Chat and report rate limits, enforced per Legend by the server.
export const CHAT_LIMITS = {
  /** At most `burst` messages in any `windowMs`… */
  burst: 5,
  windowMs: 10_000,
  /** …and never two within this gap. */
  minGapMs: 700,
  /** The same message again within this time is refused. */
  repeatWindowMs: 15_000,
  /** Reports per Legend per window. */
  reportsPerWindow: 5,
  reportWindowMs: 10 * 60_000,
} as const;

/** Allows at most `limit` events in any sliding window of `windowMs`. */
export class RateLimiter {
  private times: number[] = [];
  constructor(
    private limit: number,
    private windowMs: number,
  ) {}

  allow(now: number): boolean {
    this.times = this.times.filter((t) => now - t < this.windowMs);
    if (this.times.length >= this.limit) return false;
    this.times.push(now);
    return true;
  }
}
