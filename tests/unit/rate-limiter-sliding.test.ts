import { describe, expect, it } from 'vitest';
import { InMemoryRateLimiter } from '@/server/rate-limit/in-memory-rate-limiter';

describe('InMemoryRateLimiter sliding window', () => {
  it('never allows more than the budget in any rolling 60-second span', async () => {
    let now = 1;
    const limiter = new InMemoryRateLimiter({
      now: () => now,
      windowMs: 60_000,
      maxRequests: 3,
      maxKeys: 10,
      strategy: 'sliding',
    });

    const allowedAt: number[] = [];
    for (const time of [1, 2, 3, 30_000, 59_999, 60_000, 60_001, 61_000]) {
      now = time;
      const decision = await limiter.consume('vt:global:minute');
      if (decision.allowed) {
        allowedAt.push(time);
      }
      for (const at of allowedAt) {
        const inWindow = allowedAt.filter((other) => other > at - 60_000 && other <= at);
        expect(inWindow.length).toBeLessThanOrEqual(3);
      }
    }

    expect(allowedAt).toEqual([1, 2, 3, 60_001, 61_000]);
  });

  it('denies a boundary burst with a retry-after instead of resetting the budget', async () => {
    let now = 1;
    const limiter = new InMemoryRateLimiter({
      now: () => now,
      windowMs: 60_000,
      maxRequests: 3,
      maxKeys: 10,
      strategy: 'sliding',
    });

    await limiter.consume('key');
    await limiter.consume('key');
    now = 59_999;
    await limiter.consume('key');
    now = 60_000;
    await expect(limiter.consume('key')).resolves.toMatchObject({
      allowed: false,
      retryAfterSeconds: 1,
    });
    now = 60_001;
    await expect(limiter.consume('key')).resolves.toMatchObject({ allowed: true, remaining: 1 });
  });
});
