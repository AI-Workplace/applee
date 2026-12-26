'use strict';
// Sliding-window rate limiter: at most `limit` hits per key in the last `windowMs`.
class RateLimiter {
  constructor({ limit, windowMs = 60_000, now = Date.now }) { this.limit = limit; this.windowMs = windowMs; this.now = now; this.hits = new Map(); }
  hit(key) {
    const t = this.now(), recent = (this.hits.get(key) || []).filter(x => t - x < this.windowMs);
    recent.push(t); this.hits.set(key, recent);
    if (this.hits.size > 10_000) this.prune(t); // keep memory bounded
    const allowed = recent.length <= this.limit;
    return { allowed, remaining: Math.max(0, this.limit - recent.length), retryAfterSec: allowed ? 0 : Math.ceil((recent[0] + this.windowMs - t) / 1000) };
  }
  prune(t) { for (const [k, v] of this.hits) if (!v.some(x => t - x < this.windowMs)) this.hits.delete(k); }
}
module.exports = { RateLimiter };
