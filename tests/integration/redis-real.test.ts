// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { loadEnvConfig } from '@next/env';
import { beforeAll, describe, expect, it } from 'vitest';
import { InMemoryCooldownStore } from '@/server/cooldown/in-memory-cooldown-store';
import { RedisCooldownStore } from '@/server/cooldown/redis-cooldown-store';
import { SharedCooldownStore } from '@/server/cooldown/shared-cooldown-store';
import { CircuitBreaker } from '@/server/redis/circuit-breaker';
import { budgetKey, redisKey } from '@/server/redis/keys';
import { RedisClient, RedisError } from '@/server/redis/redis-client';
import { UpstashCacheStore } from '@/server/redis/upstash-cache-store';
import { hashedIp, UpstashRateLimiter } from '@/server/redis/upstash-rate-limiter';

const namespace = `check-${randomUUID()}`;
const createdKeys = new Set<string>([budgetKey('cooldown')]);
let url = '';
let token = '';
let client: RedisClient;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function checkCase(name: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error: unknown) {
    const kind = error instanceof RedisError ? error.kind : 'unknown';
    console.error(`redis check failed (${name}): ${kind}`);
    throw new Error(`redis check failed: ${name} (${kind})`);
  }
}

beforeAll(() => {
  if (process.env.REDIS_INTEGRATION !== '1') {
    throw new Error('Real Redis check must be run with: npm run test:redis');
  }
  loadEnvConfig(process.cwd());
  const candidateUrl = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const candidateToken = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
  if (!candidateUrl || !candidateToken || !candidateUrl.startsWith('https://')) {
    throw new Error(
      'Real Redis check needs UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL and KV_REST_API_TOKEN).',
    );
  }
  url = candidateUrl;
  token = candidateToken;
  client = new RedisClient({ baseUrl: url, token, fetch });
});

function makeClient(): RedisClient {
  return new RedisClient({ baseUrl: url, token, fetch });
}

function makeCache(instance: RedisClient): UpstashCacheStore {
  return new UpstashCacheStore({ client: instance, namespace, env: 'local' });
}

function makeLimiter(
  instance: RedisClient,
  strategy: 'sliding' | 'fixed',
  limit: number,
  windowMs = 3000,
): UpstashRateLimiter {
  return new UpstashRateLimiter({
    client: instance,
    token,
    namespace,
    env: 'local',
    now: () => Date.now(),
    windowMs,
    maxRequests: limit,
    strategy,
  });
}

function makeCooldown(instance: RedisClient): SharedCooldownStore {
  return new SharedCooldownStore(
    new InMemoryCooldownStore(() => Date.now()),
    new RedisCooldownStore(instance, () => Date.now()),
    new CircuitBreaker({ now: () => Date.now() }),
    () => undefined,
  );
}

function limiterKey(actor: string): string {
  const key = redisKey(namespace, hashedIp(actor, token), 'local');
  createdKeys.add(key);
  return key;
}

describe('real Upstash Redis smoke check', () => {
  it('PING works', async () => {
    await checkCase('ping', async () => {
      const samples: number[] = [];
      for (let index = 0; index < 5; index += 1) {
        const started = performance.now();
        expect(await client.command(['PING'])).toBe('PONG');
        samples.push(performance.now() - started);
      }
      samples.sort((a, b) => a - b);
      console.log(`median PING latency: ${String(Math.round(samples[2] ?? 0))} ms`);
    });
  });

  it('cache honours a real EX TTL and round-trips unicode JSON', async () => {
    createdKeys.add(redisKey(namespace, 'cache-a', 'local'));
    await checkCase('cache', async () => {
      const cache = makeCache(client);
      const value = { nested: { label: '✓ caretaker' }, list: [1, 2, 3] };
      await cache.set('cache-a', value, 2);
      expect(await cache.get('cache-a')).toEqual(value);
      await sleep(2500);
      expect(await cache.get('cache-a')).toBeUndefined();
    });
  });

  it('sliding limiter denies the fourth hit and recovers after the window', async () => {
    limiterKey('sliding-user');
    await checkCase('sliding', async () => {
      const limiter = makeLimiter(client, 'sliding', 3);
      for (let index = 0; index < 3; index += 1) {
        expect((await limiter.consume('sliding-user')).allowed).toBe(true);
      }
      const denied = await limiter.consume('sliding-user');
      expect(denied.allowed).toBe(false);
      expect(denied.retryAfterSeconds).toBeGreaterThanOrEqual(1);
      expect((await limiter.consume('sliding-user')).allowed).toBe(false);
      await sleep(3200);
      expect((await limiter.consume('sliding-user')).allowed).toBe(true);
    });
  });

  it('fixed limiter keeps a positive PTTL and recovers after the window', async () => {
    const key = limiterKey('fixed-user');
    await checkCase('fixed', async () => {
      const limiter = makeLimiter(client, 'fixed', 2);
      expect((await limiter.consume('fixed-user')).allowed).toBe(true);
      expect((await limiter.consume('fixed-user')).allowed).toBe(true);
      expect((await limiter.consume('fixed-user')).allowed).toBe(false);
      const ttl = await client.command(['PTTL', key]);
      expect(Number(ttl)).toBeGreaterThan(0);
      await sleep(3200);
      expect((await limiter.consume('fixed-user')).allowed).toBe(true);
    });
  });

  it('two instances share a budget and a cached value', async () => {
    limiterKey('shared-user');
    createdKeys.add(redisKey(namespace, 'shared-cache', 'local'));
    await checkCase('two instances', async () => {
      const aClient = makeClient();
      const bClient = makeClient();
      const a = makeLimiter(aClient, 'sliding', 3);
      const b = makeLimiter(bClient, 'sliding', 3);
      for (let index = 0; index < 3; index += 1) {
        expect((await a.consume('shared-user')).allowed).toBe(true);
      }
      expect((await b.consume('shared-user')).allowed).toBe(false);

      await makeCache(aClient).set('shared-cache', { shared: true }, 10);
      expect(await makeCache(bClient).get('shared-cache')).toEqual({ shared: true });
    });
  });

  it('a cooldown started on one instance is visible on another', async () => {
    await checkCase('cooldown', async () => {
      const a = makeCooldown(makeClient());
      const b = makeCooldown(makeClient());
      await a.start(2);
      expect(await b.remainingSeconds()).toBeGreaterThan(0);
      await sleep(2500);
      expect(await b.remainingSeconds()).toBe(0);
    });
  });

  it('cleans up every key it created', async () => {
    await checkCase('cleanup', async () => {
      for (const key of createdKeys) {
        await client.command(['DEL', key]);
      }
      for (const key of createdKeys) {
        expect(await client.command(['EXISTS', key])).toBe(0);
      }
    });
  });
});
