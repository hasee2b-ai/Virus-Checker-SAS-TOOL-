import { describe, expect, it } from 'vitest';
import { InMemoryRateLimiter } from '@/server/rate-limit/in-memory-rate-limiter';

function makeLimiter(now: () => number) {
  return new InMemoryRateLimiter({
    now,
    windowMs: 1_000,
    maxRequests: 2,
    maxKeys: 2,
  });
}

describe('InMemoryRateLimiter', () => {
  it('counts requests and reports the remaining budget', async () => {
    const limiter = makeLimiter(() => 0);
    await expect(limiter.consume('ip')).resolves.toMatchObject({
      allowed: true,
      limit: 2,
      remaining: 1,
      retryAfterSeconds: 0,
    });
    await expect(limiter.consume('ip')).resolves.toMatchObject({
      allowed: true,
      remaining: 0,
    });
  });

  it('denies over-budget requests with retry-after', async () => {
    const limiter = makeLimiter(() => 0);
    await limiter.consume('ip');
    await limiter.consume('ip');
    await expect(limiter.consume('ip')).resolves.toMatchObject({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 1,
    });
  });

  it('resets the window once it has elapsed', async () => {
    let now = 0;
    const limiter = makeLimiter(() => now);
    await limiter.consume('ip');
    await limiter.consume('ip');
    expect((await limiter.consume('ip')).allowed).toBe(false);

    now = 1_000;
    await expect(limiter.consume('ip')).resolves.toMatchObject({ allowed: true, remaining: 1 });
  });

  it('keeps keys isolated and evicts the oldest when full', async () => {
    const limiter = makeLimiter(() => 0);
    await limiter.consume('a');
    await limiter.consume('b');
    expect((await limiter.consume('b')).allowed).toBe(true);

    await limiter.consume('c');
    await expect(limiter.consume('a')).resolves.toMatchObject({ allowed: true, remaining: 1 });
  });
});
