import 'server-only';
import { randomUUID } from 'node:crypto';
import { hmacIpIdentity } from '../client-ip';
import type { RateLimitDecision, RateLimiter } from '@/server/rate-limit/rate-limiter';
import { budgetKey, redisKey, type RedisEnvironment } from './keys';
import type { RedisClient } from './redis-client';

/** Raw IPs never reach Redis; the HMAC key is the server-side Redis token. */
export function hashedIp(ip: string, token: string): string {
  return hmacIpIdentity(ip, token).slice(0, 32);
}

export interface UpstashRateLimiterOptions {
  readonly client: RedisClient;
  readonly token: string;
  readonly namespace: string;
  readonly env: RedisEnvironment;
  readonly now: () => number;
  readonly windowMs: number;
  readonly maxRequests: number;
  readonly strategy?: 'sliding' | 'fixed';
  /** Shared budget keys protect one upstream key and omit the env segment. */
  readonly shared?: boolean;
}

function countOf(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Distributed limiter with the same decisions and shape as the in-memory one. */
export class UpstashRateLimiter implements RateLimiter {
  private readonly client: RedisClient;
  private readonly token: string;
  private readonly namespace: string;
  private readonly env: RedisEnvironment;
  private readonly now: () => number;
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly strategy: 'sliding' | 'fixed';
  private readonly shared: boolean;

  constructor(options: UpstashRateLimiterOptions) {
    this.client = options.client;
    this.token = options.token;
    this.namespace = options.namespace;
    this.env = options.env;
    this.now = options.now;
    this.windowMs = options.windowMs;
    this.maxRequests = options.maxRequests;
    this.strategy = options.strategy ?? 'sliding';
    this.shared = options.shared ?? false;
  }

  async consume(key: string): Promise<RateLimitDecision> {
    const alias = hashedIp(key, this.token);
    const redisKeyName = this.shared ? budgetKey(alias) : redisKey(this.namespace, alias, this.env);
    return this.strategy === 'sliding'
      ? this.consumeSliding(redisKeyName)
      : this.consumeFixed(redisKeyName);
  }

  private async consumeSliding(key: string): Promise<RateLimitDecision> {
    const nowMs = this.now();
    const member = `${String(nowMs)}-${randomUUID()}`;
    const results = await this.client.transaction([
      ['ZREMRANGEBYSCORE', key, '0', String(nowMs - this.windowMs)],
      ['ZADD', key, String(nowMs), member],
      ['ZCARD', key],
      ['ZRANGE', key, '0', '0', 'WITHSCORES'],
      ['PEXPIRE', key, String(this.windowMs)],
    ]);
    const used = countOf(results[2]);
    const oldest = Array.isArray(results[3]) ? countOf(results[3][1]) : nowMs;

    if (used > this.maxRequests) {
      // Undo the denied hit. Concurrent callers may be denied conservatively
      // before this ZREM lands, but the stored count can never exceed the limit.
      await this.client.command(['ZREM', key, member]);
      return this.denied(oldest + this.windowMs - nowMs);
    }
    return this.allowed(used);
  }

  private async consumeFixed(key: string): Promise<RateLimitDecision> {
    const results = await this.client.transaction([
      ['INCR', key],
      ['EXPIRE', key, String(Math.max(1, Math.ceil(this.windowMs / 1000))), 'NX'],
      ['PTTL', key],
    ]);
    const used = countOf(results[0]);
    if (used > this.maxRequests) {
      await this.client.command(['DECR', key]);
      const ttl = countOf(results[2]);
      return this.denied(ttl > 0 ? ttl : this.windowMs);
    }
    return this.allowed(used);
  }

  private allowed(used: number): RateLimitDecision {
    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - used),
      retryAfterSeconds: 0,
    };
  }

  private denied(retryAfterMs: number): RateLimitDecision {
    return {
      allowed: false,
      limit: this.maxRequests,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
    };
  }
}
