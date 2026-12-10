import 'server-only';
import { randomUUID } from 'node:crypto';
import { VT_QUOTA } from '@/lib/constants';
import { QuotaExceededError, RateLimitedError, ScanProviderError } from '@/server/errors';
import type { RedisClient } from '@/server/redis/redis-client';

export interface OutboundBudget {
  reserve(): Promise<void>;
}

export class MemoryOutboundBudget implements OutboundBudget {
  private attempts: number[] = [];
  constructor(
    private readonly now = Date.now,
    private readonly minuteLimit: number = VT_QUOTA.requestsPerMinute,
    private readonly dayLimit: number = VT_QUOTA.requestsPerDay,
  ) {}
  async reserve(): Promise<void> {
    const now = this.now();
    await Promise.resolve();
    this.attempts = this.attempts.filter((t) => t > now - VT_QUOTA.dayWindowMs);
    if (this.attempts.length >= this.dayLimit)
      throw new QuotaExceededError(
        Math.ceil(((this.attempts[0] ?? now) + VT_QUOTA.dayWindowMs - now) / 1000),
      );
    const minute = this.attempts.filter((t) => t > now - VT_QUOTA.minuteWindowMs);
    if (minute.length >= this.minuteLimit)
      throw new RateLimitedError(
        Math.ceil(((minute[0] ?? now) + VT_QUOTA.minuteWindowMs - now) / 1000),
      );
    this.attempts.push(now);
  }
}

// One sorted set records actual reservations. Redis time avoids host clock skew.
export const RESERVE_BUDGET = `
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local day = tonumber(ARGV[1])
local minute = tonumber(ARGV[2])
local daily = redis.call('ZCOUNT', KEYS[1], '(' .. (now-day), '+inf')
local recent = redis.call('ZCOUNT', KEYS[1], '(' .. (now-minute), '+inf')
if daily >= tonumber(ARGV[3]) then
 local first = redis.call('ZRANGEBYSCORE', KEYS[1], '(' .. (now-day), '+inf', 'WITHSCORES', 'LIMIT', 0, 1)
 return {2, math.ceil((tonumber(first[2])+day-now)/1000)}
end
if recent >= tonumber(ARGV[4]) then
 local first = redis.call('ZRANGEBYSCORE', KEYS[1], '(' .. (now-minute), '+inf', 'WITHSCORES', 'LIMIT', 0, 1)
 return {1, math.ceil((tonumber(first[2])+minute-now)/1000)}
end
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now-day)
redis.call('ZADD', KEYS[1], now, ARGV[5])
redis.call('PEXPIRE', KEYS[1], day)
return {0, 0}
`;
export class RedisOutboundBudget implements OutboundBudget {
  constructor(
    private readonly client: RedisClient,
    private readonly key: string,
  ) {}
  async reserve(): Promise<void> {
    let result: unknown;
    try {
      result = await this.client.command([
        'EVAL',
        RESERVE_BUDGET,
        '1',
        this.key,
        String(VT_QUOTA.dayWindowMs),
        String(VT_QUOTA.minuteWindowMs),
        String(VT_QUOTA.requestsPerDay),
        String(VT_QUOTA.requestsPerMinute),
        randomUUID(),
      ]);
      if (
        !Array.isArray(result) ||
        result.length !== 2 ||
        ![0, 1, 2].includes(result[0]) ||
        !Number.isFinite(result[1])
      )
        throw new Error();
    } catch {
      throw new ScanProviderError(
        'upstream_error',
        'The shared scan balance cannot be verified. Please retry shortly.',
        { retryAfterSeconds: 60 },
      );
    }
    if (result[0] === 2) throw new QuotaExceededError(result[1]);
    if (result[0] === 1) throw new RateLimitedError(result[1]);
  }
}
export const unavailableBudget: OutboundBudget = {
  reserve() {
    return Promise.reject(
      new ScanProviderError(
        'upstream_error',
        'Shared scan storage is unavailable. Please retry later.',
        { retryAfterSeconds: 60 },
      ),
    );
    /* throw new ScanProviderError(
      'upstream_error',
      'Shared scan storage is unavailable. Please retry later.',
      { retryAfterSeconds: 60 },
    ); */
  },
};
