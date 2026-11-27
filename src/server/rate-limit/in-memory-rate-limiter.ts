import 'server-only';
import type { RateLimitDecision, RateLimiter } from './rate-limiter';

export type RateLimitStrategy = 'sliding' | 'fixed';

export interface InMemoryRateLimiterOptions {
  /** Injectable clock in milliseconds. */
  readonly now: () => number;
  readonly windowMs: number;
  readonly maxRequests: number;
  readonly maxKeys: number;
  /** Sliding log prevents boundary bursts; fixed windows are cheaper. */
  readonly strategy?: RateLimitStrategy;
}

interface FixedBucket {
  readonly kind: 'fixed';
  startMs: number;
  count: number;
}

interface SlidingBucket {
  readonly kind: 'sliding';
  hits: number[];
}

type Bucket = FixedBucket | SlidingBucket;

/** In-memory limiter with bounded key storage and an injectable clock. */
export class InMemoryRateLimiter implements RateLimiter {
  private readonly now: () => number;
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly maxKeys: number;
  private readonly strategy: RateLimitStrategy;
  private readonly buckets = new Map<string, Bucket>();

  constructor(options: InMemoryRateLimiterOptions) {
    this.now = options.now;
    this.windowMs = options.windowMs;
    this.maxRequests = options.maxRequests;
    this.maxKeys = options.maxKeys;
    this.strategy = options.strategy ?? 'sliding';
  }

  async consume(key: string): Promise<RateLimitDecision> {
    const nowMs = this.now();
    return this.strategy === 'sliding'
      ? this.consumeSliding(key, nowMs)
      : this.consumeFixed(key, nowMs);
  }

  private consumeSliding(key: string, nowMs: number): RateLimitDecision {
    const existing = this.buckets.get(key);
    const hits = existing?.kind === 'sliding' ? existing.hits : [];
    const cutoff = nowMs - this.windowMs;
    while (hits.length > 0 && (hits[0] ?? 0) <= cutoff) {
      hits.shift();
    }

    if (hits.length >= this.maxRequests) {
      const oldest = hits[0] ?? nowMs;
      return this.deniedDecision(oldest + this.windowMs - nowMs);
    }

    hits.push(nowMs);
    this.evictOldestIfFull(key);
    this.buckets.set(key, { kind: 'sliding', hits });
    return this.allowedDecision(hits.length);
  }

  private consumeFixed(key: string, nowMs: number): RateLimitDecision {
    const bucket = this.buckets.get(key);
    if (bucket?.kind !== 'fixed' || nowMs - bucket.startMs >= this.windowMs) {
      this.evictOldestIfFull(key);
      this.buckets.set(key, { kind: 'fixed', startMs: nowMs, count: 1 });
      return this.allowedDecision(1);
    }

    if (bucket.count >= this.maxRequests) {
      return this.deniedDecision(this.windowMs - (nowMs - bucket.startMs));
    }

    bucket.count += 1;
    return this.allowedDecision(bucket.count);
  }

  private allowedDecision(used: number): RateLimitDecision {
    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - used),
      retryAfterSeconds: 0,
    };
  }

  private deniedDecision(retryAfterMs: number): RateLimitDecision {
    return {
      allowed: false,
      limit: this.maxRequests,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
    };
  }

  private evictOldestIfFull(key: string): void {
    if (this.buckets.has(key) || this.buckets.size < this.maxKeys) {
      return;
    }
    const oldest = this.buckets.keys().next();
    if (!oldest.done) {
      this.buckets.delete(oldest.value);
    }
  }
}
