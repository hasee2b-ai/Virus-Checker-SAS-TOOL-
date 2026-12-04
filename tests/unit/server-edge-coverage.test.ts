// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { InMemoryCacheStore } from '@/server/cache/in-memory-cache-store';
import { InMemoryCooldownStore } from '@/server/cooldown/in-memory-cooldown-store';
import { RedisCooldownStore } from '@/server/cooldown/redis-cooldown-store';
import { SharedCooldownStore } from '@/server/cooldown/shared-cooldown-store';
import { createServerInfrastructure, getServerInfrastructure } from '@/server/container';
import { CircuitBreaker } from '@/server/redis/circuit-breaker';
import { budgetKey } from '@/server/redis/keys';
import { RedisClient } from '@/server/redis/redis-client';
import { ResilientCacheStore } from '@/server/redis/resilient-cache-store';
import { ResilientRateLimiter } from '@/server/redis/resilient-rate-limiter';
import { UpstashCacheStore } from '@/server/redis/upstash-cache-store';
import { UpstashRateLimiter } from '@/server/redis/upstash-rate-limiter';
import { sha256Hex } from '@/lib/hash';
import { FakeUpstash } from '../helpers/fake-upstash';

const TOKEN = 'edge-token-abcdefghijklmnop';
const HOST = 'https://edge.invalid';

function canned(body: unknown, status = 200): () => Promise<Response> {
  return () =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    );
}

describe('RedisClient edge responses', () => {
  it('pipelines commands and preserves their order', async () => {
    const client = new RedisClient({
      baseUrl: HOST,
      token: TOKEN,
      fetch: canned([{ result: 1 }, { result: 2 }]),
    });
    await expect(
      client.pipeline([
        ['INCR', 'a'],
        ['INCR', 'b'],
      ]),
    ).resolves.toEqual([1, 2]);
  });

  it.each([
    [{ result: 'x' }, 'malformed'],
    [[{ result: 1 }], 'malformed'],
    [[{ error: 'ERR bad' }, { result: 1 }], 'command'],
  ] as const)('rejects a bad pipeline body with the right kind', async (body, kind) => {
    const client = new RedisClient({ baseUrl: HOST, token: TOKEN, fetch: canned(body) });
    await expect(
      client.pipeline([
        ['GET', 'a'],
        ['GET', 'b'],
      ]),
    ).rejects.toMatchObject({ kind });
  });

  it('rejects a single command body with no result field', async () => {
    const client = new RedisClient({ baseUrl: HOST, token: TOKEN, fetch: canned({ value: 1 }) });
    await expect(client.command(['GET', 'a'])).rejects.toMatchObject({ kind: 'malformed' });
  });

  it('maps a non-json body to malformed and a thrown network error to network', async () => {
    const badJson = new RedisClient({
      baseUrl: HOST,
      token: TOKEN,
      fetch: () => Promise.resolve(new Response('nope', { status: 200 })),
    });
    await expect(badJson.command(['GET', 'a'])).rejects.toMatchObject({ kind: 'malformed' });
    const network = new RedisClient({
      baseUrl: HOST,
      token: TOKEN,
      fetch: () => Promise.reject(new Error('socket closed')),
    });
    await expect(network.command(['GET', 'a'])).rejects.toMatchObject({ kind: 'network' });
  });
});

describe('Redis cache and limiter edge behavior', () => {
  it('treats a non-string stored value as a miss and logs oversized values', async () => {
    const time = { ms: 0 };
    const fake = new FakeUpstash({ now: () => time.ms, token: TOKEN });
    const client = new RedisClient({ baseUrl: HOST, token: TOKEN, fetch: fake.fetch });
    const log = vi.fn();
    await client.command(['SET', 'cs:v1:local:ns:test', '42']);
    const store = new UpstashCacheStore({ client, namespace: 'ns', env: 'local', log });
    await expect(store.get('test')).resolves.toBeUndefined();
    await store.set('k', 'x'.repeat(300 * 1024), 10);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('runs a fixed-window limiter and uses env-free keys for shared budgets', async () => {
    const time = { ms: 0 };
    const fake = new FakeUpstash({ now: () => time.ms, token: TOKEN });
    const client = new RedisClient({ baseUrl: HOST, token: TOKEN, fetch: fake.fetch });
    const limiter = new UpstashRateLimiter({
      client,
      token: TOKEN,
      namespace: 'ip',
      env: 'local',
      now: () => time.ms,
      windowMs: 1000,
      maxRequests: 1,
      strategy: 'fixed',
    });
    expect((await limiter.consume('user')).allowed).toBe(true);
    expect((await limiter.consume('user')).allowed).toBe(false);
    time.ms += 1001;
    expect((await limiter.consume('user')).allowed).toBe(true);

    fake.commands.length = 0;
    const budget = new UpstashRateLimiter({
      client,
      token: TOKEN,
      namespace: 'ignored',
      env: 'local',
      now: () => time.ms,
      windowMs: 1000,
      maxRequests: 3,
      shared: true,
    });
    await budget.consume('vt:minute');
    expect(fake.commands[0]?.[1]).toMatch(/^cs:v1:budget:/);
  });

  it('rethrows non-Redis errors from the resilient wrappers', async () => {
    const breaker = new CircuitBreaker({ now: () => 0 });
    const primary = {
      get: () => Promise.reject(new Error('programming bug')),
      set: () => Promise.resolve(),
      delete: () => Promise.resolve(),
    };
    const cache = new ResilientCacheStore(
      primary,
      new InMemoryCacheStore({ now: () => 0, maxEntries: 5 }),
      { breaker, log: () => undefined },
    );
    await expect(cache.get('k')).rejects.toThrow('programming bug');

    const limiter = new ResilientRateLimiter(
      { consume: () => Promise.reject(new Error('programming bug')) },
      {
        consume: () =>
          Promise.resolve({ allowed: true, limit: 1, remaining: 1, retryAfterSeconds: 0 }),
      },
      { breaker: new CircuitBreaker({ now: () => 0 }), log: () => undefined },
    );
    await expect(limiter.consume('k')).rejects.toThrow('programming bug');
  });

  it('reopens the breaker when a half-open trial fails', () => {
    const time = { ms: 0 };
    const logs: string[] = [];
    const breaker = new CircuitBreaker({ now: () => time.ms });
    breaker.setLogger((line) => logs.push(line));
    breaker.onFailure('timeout');
    breaker.onFailure('timeout');
    breaker.onFailure('timeout');
    expect(breaker.status).toBe('open');
    time.ms += 30_000;
    expect(breaker.status).toBe('half-open');
    breaker.onFailure('http');
    expect(breaker.status).toBe('open');
    expect(logs).toEqual([
      'Redis circuit breaker opened (timeout).',
      'Redis circuit breaker opened (http).',
    ]);
  });
});

describe('cooldown edge behavior', () => {
  it('returns zero for corrupt or invalid Redis records and clamps negative durations', async () => {
    const time = { ms: 0 };
    const fake = new FakeUpstash({ now: () => time.ms, token: TOKEN });
    const client = new RedisClient({ baseUrl: HOST, token: TOKEN, fetch: fake.fetch });
    const store = new RedisCooldownStore(client, () => time.ms);
    await client.command(['SET', budgetKey('cooldown'), '{bad json', 'EX', '5']);
    await expect(store.remainingSeconds()).resolves.toBe(0);
    await client.command(['SET', budgetKey('cooldown'), '{"until":"bad"}', 'EX', '5']);
    await expect(store.remainingSeconds()).resolves.toBe(0);
    await expect(new InMemoryCooldownStore(() => 0).start(-5)).resolves.toBeUndefined();
    await expect(new InMemoryCooldownStore(() => 0).remainingSeconds()).resolves.toBe(0);
  });

  it('rethrows non-Redis failures in the shared wrapper', async () => {
    const shared = {
      remainingSeconds: () => Promise.reject(new Error('bug')),
      start: () => Promise.reject(new Error('bug')),
    };
    const wrapper = new SharedCooldownStore(
      new InMemoryCooldownStore(() => 0),
      shared,
      new CircuitBreaker({ now: () => 0 }),
      () => undefined,
    );
    await expect(wrapper.remainingSeconds()).rejects.toThrow('bug');
    await expect(wrapper.start(1)).rejects.toThrow('bug');
  });
});

describe('composition root accessors', () => {
  it('reuses the singleton and rejects an unconfigured root', () => {
    const original = process.env.VT_API_KEY;
    process.env.VT_API_KEY = 'test-only-key';
    try {
      expect(getServerInfrastructure()).toBe(getServerInfrastructure());
      Reflect.deleteProperty(process.env, 'VT_API_KEY');
      expect(() =>
        createServerInfrastructure({ env: {}, apiKey: undefined, now: () => 0 }),
      ).toThrow('VT_API_KEY is missing');
    } finally {
      if (original === undefined) {
        Reflect.deleteProperty(process.env, 'VT_API_KEY');
      } else {
        process.env.VT_API_KEY = original;
      }
    }
  });
});

describe('sha256 helper', () => {
  it('hashes a known value', async () => {
    await expect(sha256Hex('abc')).resolves.toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
