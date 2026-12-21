import { AppError } from './errors.js';

/**
 * Fixed-window in-memory limiter. Adequate for a single API instance; a multi-instance
 * deployment must move this to a shared store (docs/adr/0003-identidade-seguranca.md).
 * Account and device lockouts are persisted in Postgres independently of this limiter.
 */
export class RateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();
  hit(key: string, limit: number, windowMs: number, now = Date.now()): void {
    if (this.buckets.size > 50_000) for (const [k, b] of this.buckets) if (b.resetAt <= now) this.buckets.delete(k);
    let b = this.buckets.get(key);
    if (!b || b.resetAt <= now) { b = { count: 0, resetAt: now + windowMs }; this.buckets.set(key, b); }
    b.count++;
    if (b.count > limit) throw new AppError('RATE_LIMITED', 429);
  }
  reset() { this.buckets.clear(); }
}
