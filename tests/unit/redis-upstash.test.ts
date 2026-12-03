import { afterEach, describe, expect, it, vi } from 'vitest';
import { CACHE_MAX_VALUE_BYTES } from '@/lib/constants';
import type { CacheStore } from '@/server/cache/cache-store';
import { InMemoryCacheStore } from '@/server/cache/in-memory-cache-store';
import type { RateLimitDecision, RateLimiter } from '@/server/rate-limit/rate-limiter';
import { CircuitBreaker } from '@/server/redis/circuit-breaker';
import { budgetKey, redisEnvironment, redisKey } from '@/server/redis/keys';
import { RedisClient, RedisError } from '@/server/redis/redis-client';
import { ResilientCacheStore } from '@/server/redis/resilient-cache-store';
import { ResilientRateLimiter } from '@/server/redis/resilient-rate-limiter';
import { UpstashCacheStore } from '@/server/redis/upstash-cache-store';
import { hashedIp, UpstashRateLimiter } from '@/server/redis/upstash-rate-limiter';
import { FakeUpstash } from '../helpers/fake-upstash';

const TOKEN = 'unit-test-token-abcdefghijklmnop';
const HOST = 'https://redis-test.invalid';

function setup() {
  const time = { ms: 0 };
  const fake = new FakeUpstash({ now: () => time.ms, token: TOKEN });
  const client = new RedisClient({ baseUrl: HOST, token: TOKEN, fetch: fake.fetch });
  return { time, fake, client };
}

function cache(
  client: RedisClient,
  namespace = 'ns',
  log: (line: string) => void = () => undefined,
): CacheStore {
  return new UpstashCacheStore({ client, namespace, env: 'local', log });
}

function limiter(client: RedisClient, time: { ms: number }): RateLimiter {
  return new UpstashRateLimiter({
    client,
    token: TOKEN,
    namespace: 'rate',
    env: 'local',
    now: () => time.ms,
    windowMs: 1000,
    maxRequests: 2,
    strategy: 'sliding',
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('shared Redis state', () => {
  it('two caches sharing one fake read the same values', async () => {
    const { client } = setup();
    const a = cache(client, 'shared');
    const b = cache(client, 'shared');
    await a.set('key', { shared: true }, 10);
    expect(await b.get('key')).toEqual({ shared: true });
  });

  it('two limiters sharing one fake share the budget', async () => {
    const { client, time } = setup();
    const a = limiter(client, time);
    const b = limiter(client, time);
    expect((await a.consume('visitor')).allowed).toBe(true);
    expect((await a.consume('visitor')).allowed).toBe(true);
    expect((await b.consume('visitor')).allowed).toBe(false);
  });

  it('never sends raw URLs, IPs or file names in commands', async () => {
    const { client, time, fake } = setup();
    await cache(client).set('https://secret.example/path?token=abc', 'value', 10);
    await limiter(client, time).consume('203.0.113.7');
    await cache(client).set('malware-report.exe', 'x', 10);
    const sent = fake.commands.flat().join(' ');
    expect(sent).not.toContain('secret.example');
    expect(sent).not.toContain('203.0.113.7');
    expect(sent).not.toContain('malware-report.exe');
    expect(sent).toContain('cs:v1:');
  });
});

describe('key builder', () => {
  it('derives the env segment from the injected value only', () => {
    expect(redisEnvironment('production')).toBe('prod');
    expect(redisEnvironment('preview')).toBe('preview');
    expect(redisEnvironment(undefined)).toBe('local');
  });

  it('hashes logical keys and keeps budget keys env-free', () => {
    const key = redisKey('cache', 'https://example.com/a', 'preview');
    expect(key).toMatch(/^cs:v1:preview:cache:[a-f0-9]{64}$/);
    expect(key).not.toContain('example.com');
    expect(key).not.toBe(redisKey('cache', 'https://example.com/b', 'preview'));
    expect(key).not.toBe(redisKey('cache', 'https://example.com/a', 'prod'));
    expect(budgetKey('minute')).toMatch(/^cs:v1:budget:[a-f0-9]{64}$/);
    expect(budgetKey('minute')).not.toContain(':prod:');
    expect(budgetKey('minute')).not.toContain(':preview:');
    expect(budgetKey('minute')).not.toContain(':local:');
    expect(budgetKey('cooldown')).not.toBe(budgetKey('minute'));
  });

  it('HMACs IPs with a stable, token-dependent digest', () => {
    const value = hashedIp('203.0.113.7', TOKEN);
    expect(value).toMatch(/^[a-f0-9]{32}$/);
    expect(value).not.toContain('203.0.113.7');
    expect(value).toBe(hashedIp('203.0.113.7', TOKEN));
    expect(value).not.toBe(hashedIp('203.0.113.7', 'another-token'));
  });
});

describe('Upstash cache specifics', () => {
  it('skips oversized values with a namespace-only log line', async () => {
    const { client, fake } = setup();
    const log = vi.fn();
    await cache(client, 'reports', log).set('big', 'x'.repeat(CACHE_MAX_VALUE_BYTES + 1), 10);
    expect(fake.commands).toEqual([]);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('Cache value skipped for namespace reports.');
  });

  it('reads a corrupt stored value as a miss', async () => {
    const { client } = setup();
    await client.command(['SET', redisKey('ns', 'k', 'local'), '{not json', 'EX', '10']);
    expect(await cache(client).get('k')).toBeUndefined();
  });
});

describe('error mapping and secrecy', () => {
  it('maps every failure mode to the right RedisError kind', async () => {
    const { client, fake } = setup();
    fake.mode = 'timeout';
    await expect(client.command(['GET', 'cs:v1:local:ns:test'])).rejects.toMatchObject({
      kind: 'timeout',
    });
    fake.mode = 'http500';
    await expect(client.command(['GET', 'cs:v1:local:ns:test'])).rejects.toMatchObject({
      kind: 'http',
    });
    fake.mode = 'malformed';
    await expect(client.command(['GET', 'cs:v1:local:ns:test'])).rejects.toMatchObject({
      kind: 'malformed',
    });
    fake.mode = 'command-error';
    await expect(client.command(['GET', 'cs:v1:local:ns:test'])).rejects.toMatchObject({
      kind: 'command',
    });
  });

  it('maps a discarded /multi-exec transaction to a fixed, safe command error', async () => {
    const cannedFetch = (): Promise<Response> =>
      Promise.resolve(
        new Response(JSON.stringify({ error: `ERR discarded for ${TOKEN} at ${HOST}` }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    const client = new RedisClient({ baseUrl: HOST, token: TOKEN, fetch: cannedFetch });
    try {
      await client.transaction([
        ['SET', `${HOST}/${TOKEN}`, 'value'],
        ['GET', `${HOST}/${TOKEN}`],
      ]);
      expect.unreachable('a discarded transaction must reject');
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(RedisError);
      expect(error).toMatchObject({ kind: 'command' });
      expect((error as RedisError).message).toBe('Redis command failed.');
      const text = `${(error as RedisError).message} ${JSON.stringify(error)}`;
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain(HOST);
      expect(text).not.toContain('Bearer');
    }
  });

  it('never leaks the token, host, headers or key names in errors or logs', async () => {
    const { client, fake } = setup();
    const logs: string[] = [];
    const log = (line: string): void => {
      logs.push(line);
    };
    const store = cache(client, 'ns', log);
    const breaker = new CircuitBreaker({ now: () => 0 });
    const resilient = new ResilientCacheStore(
      store,
      new InMemoryCacheStore({ now: () => 0, maxEntries: 10 }),
      {
        breaker,
        log,
      },
    );
    fake.mode = 'command-error';
    await resilient.get('https://secret.example/path');

    const output = [...logs, JSON.stringify(new RedisError('http'))].join(' ');
    expect(output).not.toContain(TOKEN);
    expect(output).not.toContain(HOST);
    expect(output).not.toContain('secret.example');
    expect(output).not.toContain('Bearer');
    expect(new RedisError('command').message).not.toContain('cs:v1:');
  });
});

describe('resilient wrappers and breaker', () => {
  const decision: RateLimitDecision = {
    allowed: true,
    limit: 2,
    remaining: 2,
    retryAfterSeconds: 0,
  };

  it('falls back without throwing on a Redis failure', async () => {
    const { client, fake } = setup();
    fake.mode = 'timeout';
    const breaker = new CircuitBreaker({ now: () => 0 });
    const fallback = new InMemoryCacheStore({ now: () => 0, maxEntries: 10 });
    const resilient = new ResilientCacheStore(cache(client), fallback, {
      breaker,
      log: () => undefined,
    });
    await resilient.set('k', { fromFallback: true }, 10);
    expect(await resilient.get('k')).toEqual({ fromFallback: true });

    const resilientLimiter = new ResilientRateLimiter(
      limiter(client, { ms: 0 }),
      { consume: () => Promise.resolve(decision) },
      { breaker: new CircuitBreaker({ now: () => 0 }), log: () => undefined },
    );
    expect(await resilientLimiter.consume('visitor')).toEqual(decision);
  });

  it('opens after three failures, skips the primary while open and half-opens after 30s', async () => {
    const time = { ms: 0 };
    let primaryCalls = 0;
    const logs: string[] = [];
    const primary: RateLimiter = {
      consume: () => {
        primaryCalls += 1;
        return Promise.reject(new RedisError('timeout'));
      },
    };
    const breaker = new CircuitBreaker({ now: () => time.ms });
    const resilient = new ResilientRateLimiter(
      primary,
      { consume: () => Promise.resolve(decision) },
      {
        breaker,
        log: (line) => logs.push(line),
      },
    );

    await resilient.consume('a');
    await resilient.consume('a');
    expect(logs).toEqual([]);
    await resilient.consume('a');
    expect(primaryCalls).toBe(3);
    expect(logs).toEqual(['Redis circuit breaker opened (timeout).']);

    await resilient.consume('a');
    expect(primaryCalls).toBe(3);

    time.ms += 30_000;
    expect(breaker.status).toBe('half-open');
    await resilient.consume('a');
    expect(primaryCalls).toBe(4);
    expect(logs).toEqual([
      'Redis circuit breaker opened (timeout).',
      'Redis circuit breaker opened (timeout).',
    ]);
  });

  it('closes after a successful half-open trial with one log line', async () => {
    const time = { ms: 0 };
    let fail = true;
    const logs: string[] = [];
    const breaker = new CircuitBreaker({ now: () => time.ms });
    const primary: RateLimiter = {
      consume: () => (fail ? Promise.reject(new RedisError('network')) : Promise.resolve(decision)),
    };
    const resilient = new ResilientRateLimiter(
      primary,
      { consume: () => Promise.resolve(decision) },
      {
        breaker,
        log: (line) => logs.push(line),
      },
    );
    for (let index = 0; index < 3; index += 1) {
      await resilient.consume('a');
    }
    expect(logs).toHaveLength(1);
    time.ms += 30_000;
    fail = false;
    await resilient.consume('a');
    expect(breaker.status).toBe('closed');
    expect(logs).toEqual([
      'Redis circuit breaker opened (network).',
      'Redis circuit breaker closed.',
    ]);
  });
});
