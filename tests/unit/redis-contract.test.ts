import { describe, expect, it } from 'vitest';
import type { CacheStore } from '@/server/cache/cache-store';
import { InMemoryCacheStore } from '@/server/cache/in-memory-cache-store';
import type { RateLimiter } from '@/server/rate-limit/rate-limiter';
import { InMemoryRateLimiter } from '@/server/rate-limit/in-memory-rate-limiter';
import { FakeUpstash } from '../helpers/fake-upstash';
import { RedisClient } from '@/server/redis/redis-client';
import { UpstashCacheStore } from '@/server/redis/upstash-cache-store';
import { UpstashRateLimiter } from '@/server/redis/upstash-rate-limiter';

type Strategy = 'sliding' | 'fixed';

function makeClock() {
  const state = { ms: 0 };
  return { state, now: () => state.ms };
}

const cacheFactories = {
  'in-memory': () => {
    const clock = makeClock();
    return { store: new InMemoryCacheStore({ now: clock.now, maxEntries: 100 }), clock };
  },
  upstash: () => {
    const clock = makeClock();
    const fake = new FakeUpstash({ now: clock.now, token: 'contract-token' });
    const client = new RedisClient({
      baseUrl: 'https://example.invalid',
      token: 'contract-token',
      fetch: fake.fetch,
    });
    return {
      store: new UpstashCacheStore({ client, namespace: 'contract', env: 'local' }),
      clock,
      fake,
    };
  },
} as const;

const limiterFactories = {
  'in-memory': (strategy: Strategy) => {
    const clock = makeClock();
    return {
      limiter: new InMemoryRateLimiter({
        now: clock.now,
        windowMs: 1000,
        maxRequests: 2,
        maxKeys: 100,
        strategy,
      }),
      clock,
    };
  },
  upstash: (strategy: Strategy) => {
    const clock = makeClock();
    const fake = new FakeUpstash({ now: clock.now, token: 'contract-token' });
    const client = new RedisClient({
      baseUrl: 'https://example.invalid',
      token: 'contract-token',
      fetch: fake.fetch,
    });
    return {
      limiter: new UpstashRateLimiter({
        client,
        token: 'contract-token',
        namespace: 'contract',
        env: 'local',
        now: clock.now,
        windowMs: 1000,
        maxRequests: 2,
        strategy,
      }),
      clock,
      fake,
    };
  },
} as const;

describe.each(Object.keys(cacheFactories) as (keyof typeof cacheFactories)[])(
  'CacheStore contract: %s',
  (name) => {
    const make = (): { store: CacheStore; clock: ReturnType<typeof makeClock> } =>
      cacheFactories[name]();

    it('sets, gets and overwrites', async () => {
      const { store } = make();
      await store.set('k', { a: 1 }, 10);
      expect(await store.get('k')).toEqual({ a: 1 });
      await store.set('k', { a: 2 }, 10);
      expect(await store.get('k')).toEqual({ a: 2 });
    });

    it('expires a value after its TTL', async () => {
      const { store, clock } = make();
      await store.set('k', 'v', 1);
      expect(await store.get('k')).toBe('v');
      clock.state.ms += 1001;
      expect(await store.get('k')).toBeUndefined();
    });

    it('returns undefined for a missing key', async () => {
      const { store } = make();
      expect(await store.get('missing')).toBeUndefined();
    });

    it('round-trips JSON values', async () => {
      const { store } = make();
      const value = { nested: [1, 'two', { three: true }] };
      await store.set('json', value, 5);
      expect(await store.get('json')).toEqual(value);
    });

    it('deletes a value', async () => {
      const { store } = make();
      await store.set('k', 'v', 10);
      await store.delete('k');
      expect(await store.get('k')).toBeUndefined();
    });
  },
);

describe.each(Object.keys(limiterFactories) as (keyof typeof limiterFactories)[])(
  'RateLimiter contract: %s',
  (name) => {
    for (const strategy of ['sliding', 'fixed'] as const) {
      describe(strategy, () => {
        const make = (): { limiter: RateLimiter; clock: ReturnType<typeof makeClock> } =>
          limiterFactories[name](strategy);

        it('allows up to the limit then denies with a correct retry delay', async () => {
          const { limiter } = make();
          expect(await limiter.consume('actor')).toEqual({
            allowed: true,
            limit: 2,
            remaining: 1,
            retryAfterSeconds: 0,
          });
          expect(await limiter.consume('actor')).toMatchObject({ allowed: true, remaining: 0 });
          expect(await limiter.consume('actor')).toEqual({
            allowed: false,
            limit: 2,
            remaining: 0,
            retryAfterSeconds: 1,
          });
        });

        it('recovers after the window', async () => {
          const { limiter, clock } = make();
          await limiter.consume('actor');
          await limiter.consume('actor');
          expect((await limiter.consume('actor')).allowed).toBe(false);
          clock.state.ms += 1001;
          expect((await limiter.consume('actor')).allowed).toBe(true);
        });

        it('does not count a denied request', async () => {
          const { limiter, clock } = make();
          await limiter.consume('actor');
          clock.state.ms += 500;
          await limiter.consume('actor');
          clock.state.ms += 100;
          expect((await limiter.consume('actor')).allowed).toBe(false);
          clock.state.ms += 401;
          // Only the hit at t=500 is still in the window, so this must be allowed.
          expect((await limiter.consume('actor')).allowed).toBe(true);
        });

        it('keeps keys independent', async () => {
          const { limiter } = make();
          expect((await limiter.consume('a')).allowed).toBe(true);
          expect((await limiter.consume('a')).allowed).toBe(true);
          expect((await limiter.consume('b')).allowed).toBe(true);
          expect((await limiter.consume('a')).allowed).toBe(false);
        });

        if (strategy === 'sliding') {
          it('has no boundary burst in any rolling window', async () => {
            const { limiter, clock } = make();
            expect((await limiter.consume('actor')).allowed).toBe(true);
            expect((await limiter.consume('actor')).allowed).toBe(true);
            clock.state.ms += 999;
            expect((await limiter.consume('actor')).allowed).toBe(false);
            clock.state.ms += 1;
            expect((await limiter.consume('actor')).allowed).toBe(true);
            expect((await limiter.consume('actor')).allowed).toBe(true);
            expect((await limiter.consume('actor')).allowed).toBe(false);
          });
        }
      });
    }
  },
);

/** Kept here so the contract factory types stay honest about what they expose. */
describe('contract helpers', () => {
  it('produces distinct cache instances', async () => {
    const a = cacheFactories.upstash();
    const b = cacheFactories.upstash();
    await a.store.set('k', 'a', 10);
    expect(await a.store.get('k')).toBe('a');
    expect(await b.store.get('k')).toBeUndefined();
    expect(a.fake).not.toBe(b.fake);
  });
});
