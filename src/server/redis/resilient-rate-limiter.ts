import 'server-only';
import type { RateLimitDecision, RateLimiter } from '@/server/rate-limit/rate-limiter';
import type { CircuitBreaker } from './circuit-breaker';
import { RedisError } from './redis-client';
import type { ResilientOptions } from './resilient-cache-store';

/**
 * Same fallback rule as the cache wrapper: per-instance best effort, never an
 * error surfaced to the visitor because Redis is unavailable.
 */
export class ResilientRateLimiter implements RateLimiter {
  private readonly primary: RateLimiter;
  private readonly fallback: RateLimiter;
  private readonly breaker: CircuitBreaker;

  constructor(primary: RateLimiter, fallback: RateLimiter, options: ResilientOptions) {
    this.primary = primary;
    this.fallback = fallback;
    this.breaker = options.breaker;
    options.breaker.setLogger(options.log);
  }

  async consume(key: string): Promise<RateLimitDecision> {
    if (this.breaker.isOpen()) {
      return this.fallback.consume(key);
    }
    try {
      const decision = await this.primary.consume(key);
      this.breaker.onSuccess();
      return decision;
    } catch (error: unknown) {
      if (!(error instanceof RedisError)) {
        throw error;
      }
      this.breaker.onFailure(error.kind);
      return this.fallback.consume(key);
    }
  }
}
