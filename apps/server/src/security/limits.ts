/** Sliding account limits survive reconnections. Storage expires and is bounded. */
export class KeyedRateLimiter {
  private entries = new Map<string, { times: number[]; expires: number }>();
  private sweepAt = 0;

  constructor(private limit: number, private windowMs: number, private maxKeys = 10_000) {}

  allow(key: string, now = Date.now()): boolean {
    if (now >= this.sweepAt) {
      for (const [id, value] of this.entries) if (value.expires <= now) this.entries.delete(id);
      this.sweepAt = now + this.windowMs;
    }
    const previous = this.entries.get(key);
    if (!previous && this.entries.size >= this.maxKeys) return false;
    const times = (previous?.times ?? []).filter((t) => now - t < this.windowMs);
    if (times.length >= this.limit) return false;
    times.push(now);
    this.entries.set(key, { times, expires: now + this.windowMs });
    return true;
  }
}

const economy = new KeyedRateLimiter(40, 10_000);
const reads = new KeyedRateLimiter(30, 10_000);
const admins = new KeyedRateLimiter(20, 10_000);
const social = new KeyedRateLimiter(40, 10_000);
export const publicChat = new KeyedRateLimiter(5, 10_000);
export const ABUSE_ERROR = "Too many requests. Wait a moment.";
export const allowEconomy = (uid: string) => economy.allow(uid);
export const allowRead = (uid: string) => reads.allow(uid);
export const allowAdmin = (uid: string) => admins.allow(uid);
export const allowSocial = (uid: string) => social.allow(uid);
