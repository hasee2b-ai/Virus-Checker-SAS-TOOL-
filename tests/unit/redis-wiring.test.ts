import { describe, expect, it, vi } from 'vitest';
import { VT_QUOTA } from '@/lib/constants';
import { InMemoryCooldownStore } from '@/server/cooldown/in-memory-cooldown-store';
import { RedisCooldownStore } from '@/server/cooldown/redis-cooldown-store';
import { SharedCooldownStore } from '@/server/cooldown/shared-cooldown-store';
import { createServerInfrastructure, type InfrastructureEnv } from '@/server/container';
import { RateLimitedError } from '@/server/errors';
import { redisKey } from '@/server/redis/keys';
import { CircuitBreaker } from '@/server/redis/circuit-breaker';
import { RedisClient } from '@/server/redis/redis-client';
import { hashedIp } from '@/server/redis/upstash-rate-limiter';
import { createFetchStub, jsonResponse } from '../helpers/fetch';
import { fileReportFound, urlSubmitResponse } from '../fixtures/vt-responses';
import { FakeUpstash } from '../helpers/fake-upstash';

const TOKEN = 'wiring-token-abcdefghijklmnop';
const HOST = 'https://wiring.invalid';
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

function redisEnv(vercelEnv = 'preview'): InfrastructureEnv {
  return {
    VT_API_KEY: 'test-only-key',
    VERCEL_ENV: vercelEnv,
    UPSTASH_REDIS_REST_URL: HOST,
    UPSTASH_REDIS_REST_TOKEN: TOKEN,
  };
}

function pair(time: { ms: number }) {
  const fake = new FakeUpstash({ now: () => time.ms, token: TOKEN });
  const logsA: string[] = [];
  const logsB: string[] = [];
  const stubA = createFetchStub(Array.from({ length: 10 }, () => jsonResponse(fileReportFound)));
  const stubB = createFetchStub(Array.from({ length: 10 }, () => jsonResponse(fileReportFound)));
  const common = {
    env: redisEnv(),
    redisFetch: fake.fetch,
    now: () => time.ms,
    apiKey: 'test-only-key',
  };
  const a = createServerInfrastructure({
    ...common,
    fetchFn: stubA.fetchFn,
    logger: (l) => logsA.push(l),
  });
  const b = createServerInfrastructure({
    ...common,
    fetchFn: stubB.fetchFn,
    logger: (l) => logsB.push(l),
  });
  return { fake, logsA, logsB, stubA, stubB, a, b };
}

describe('two roots sharing Redis', () => {
  it('shares the global VirusTotal budget and denies B without calling its provider', async () => {
    const time = { ms: 0 };
    const { stubB, a, b } = pair(time);
    for (let index = 0; index < VT_QUOTA.requestsPerMinute; index += 1) {
      await a.scanProvider.getFileReport(HASH_A);
    }
    await expect(b.scanProvider.getFileReport(HASH_B)).rejects.toBeInstanceOf(RateLimitedError);
    expect(stubB.calls).toHaveLength(0);
  });

  it('admits only one of two instances competing for the last minute slot', async () => {
    const { a, b, stubA, stubB } = pair({ ms: 0 });
    await a.scanProvider.getFileReport(HASH_A);
    await a.scanProvider.getFileReport(HASH_A);
    const outcomes = await Promise.allSettled([
      a.scanProvider.getFileReport(HASH_A),
      b.scanProvider.getFileReport(HASH_B),
    ]);
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.status === 'rejected')).toHaveLength(1);
    expect(stubA.calls.length + stubB.calls.length).toBe(3);
  });

  it('shares the upstream cooldown and recovers after the clock advances', async () => {
    const time = { ms: 0 };
    const { fake, stubB, b } = pair(time);
    fake.mode = 'none';
    const throttled = createFetchStub([jsonResponse({ error: { code: 'Error' } }, 429)]);
    const rootA = createServerInfrastructure({
      env: redisEnv(),
      redisFetch: fake.fetch,
      now: () => time.ms,
      apiKey: 'test-only-key',
      fetchFn: throttled.fetchFn,
      logger: () => undefined,
    });
    await expect(rootA.scanProvider.getFileReport(HASH_A)).rejects.toBeInstanceOf(RateLimitedError);
    await expect(b.scanProvider.getFileReport(HASH_B)).rejects.toMatchObject({
      code: 'rate_limited',
      retryAfterSeconds: 60,
    });
    expect(stubB.calls).toHaveLength(0);
    time.ms += 60_001;
    await expect(b.scanProvider.getFileReport(HASH_A)).resolves.toMatchObject({
      verdict: expect.any(String),
    });
    expect(stubB.calls).toHaveLength(1);
  });

  it('serves a cached hash lookup from B with zero provider calls', async () => {
    const time = { ms: 0 };
    const { stubA, stubB, a, b } = pair(time);
    await a.scanService.lookupByHash(HASH_A);
    expect(stubA.calls.length).toBeGreaterThan(0);
    const before = stubB.calls.length;
    await expect(b.scanService.lookupByHash(HASH_A)).resolves.toMatchObject({ kind: 'found' });
    expect(stubB.calls).toHaveLength(before);
  });

  it('shares per-IP limits between instances', async () => {
    const time = { ms: 0 };
    const { a, b } = pair(time);
    const identity = a.clientIdentity('203.0.113.7');
    expect(identity).toBe(b.clientIdentity('203.0.113.7'));
    for (let index = 0; index < 3; index += 1) {
      expect((await a.ipLimiters.submit.consume(identity)).allowed).toBe(true);
    }
    expect((await b.ipLimiters.submit.consume(b.clientIdentity('203.0.113.7'))).allowed).toBe(
      false,
    );
  });

  it('keeps lookup and upload counters separate while sharing each operation', async () => {
    const { a, b } = pair({ ms: 0 });
    const ip = '203.0.113.8';
    expect((await a.ipLimiters.lookup.consume(ip)).allowed).toBe(true);
    expect((await b.ipLimiters.lookup.consume(ip)).allowed).toBe(true);
    expect((await b.ipLimiters.upload.consume(ip)).allowed).toBe(true);
    expect((await a.ipLimiters.upload.consume(ip)).allowed).toBe(true);
    expect((await b.ipLimiters.upload.consume(ip)).allowed).toBe(false);
  });

  it('reuses one pending URL submission across two instances', async () => {
    const time = { ms: 0 };
    const fake = new FakeUpstash({ now: () => time.ms, token: TOKEN });
    const first = createFetchStub([jsonResponse(urlSubmitResponse)]);
    const second = createFetchStub([jsonResponse(urlSubmitResponse)]);
    const common = {
      env: redisEnv(),
      redisFetch: fake.fetch,
      now: () => time.ms,
      apiKey: 'test-only-key',
      logger: () => undefined,
    };
    const a = createServerInfrastructure({ ...common, fetchFn: first.fetchFn });
    const b = createServerInfrastructure({ ...common, fetchFn: second.fetchFn });
    const [one, two] = await Promise.all([
      a.scanService.submitUrl('HTTPS://EXAMPLE.COM/page#fragment'),
      b.scanService.submitUrl('https://example.com/page'),
    ]);
    expect(one).toMatchObject({ kind: 'queued' });
    expect(two).toMatchObject({ kind: 'queued' });
    expect(first.calls.length + second.calls.length).toBe(1);
    await b.scanService.submitUrl('https://example.com/page');
    expect(first.calls.length + second.calls.length).toBe(1);
  });

  it('sends only hashed keys, with no env segment in budget and cooldown keys', async () => {
    const time = { ms: 0 };
    const { fake, a } = pair(time);
    const url = 'https://secret.example/path';
    await a.scanService.lookupByHash(HASH_A);
    await a.ipLimiters.submit.consume('203.0.113.7');
    try {
      await a.scanService.submitUrl(url);
    } catch {
      // The budget may already be spent; the commands were still recorded.
    }
    // Only key arguments matter here; cached report values legitimately hold URLs.
    const sentKeys = fake.commands.map((command) => command[1] ?? '').join(' ');
    expect(sentKeys).not.toContain('secret.example');
    expect(sentKeys).not.toContain('203.0.113.7');
    expect(sentKeys).not.toContain(HASH_A);
    expect(sentKeys).toMatch(/cs:v1:budget:[a-f0-9]{64}/);
    expect(sentKeys).not.toMatch(/cs:v1:(prod|preview|local):budget:/);
    expect(redisKey('cache', url, 'preview')).not.toContain('secret.example');
    expect(hashedIp('203.0.113.7', TOKEN)).not.toContain('203.0.113.7');
  });
});

describe('Redis failures', () => {
  it.each(['http500', 'timeout'] as const)('fails closed during %s', async (mode) => {
    const { fake, a, stubA } = pair({ ms: 0 });
    fake.mode = mode;
    await expect(a.scanService.lookupByHash(HASH_A)).rejects.toMatchObject({
      code: 'upstream_error',
    });
    await expect(a.scanService.submitUrl('https://example.com')).rejects.toMatchObject({
      code: 'upstream_error',
    });
    expect(stubA.calls).toHaveLength(0);
  });
});

describe('without Redis', () => {
  it('makes no Redis fetch calls and warns once in production only', () => {
    const redisFetch = vi.fn();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const stub = createFetchStub([jsonResponse(fileReportFound)]);
    const base = {
      env: { VT_API_KEY: 'test-only-key' },
      redisFetch,
      now: () => 0,
      apiKey: 'test-only-key',
      fetchFn: stub.fetchFn,
    };
    createServerInfrastructure({ ...base, env: { ...base.env, VERCEL_ENV: 'production' } });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      'Redis is not configured; rate limits and caches are per instance.',
    );
    createServerInfrastructure({ ...base, env: { ...base.env, VERCEL_ENV: 'preview' } });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(redisFetch).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith('storage: memory');
    vi.restoreAllMocks();
  });
});

describe('shared cooldown contract', () => {
  const make = () => {
    const time = { ms: 0 };
    const fake = new FakeUpstash({ now: () => time.ms, token: TOKEN });
    const client = new RedisClient({ baseUrl: HOST, token: TOKEN, fetch: fake.fetch });
    const local = new InMemoryCooldownStore(() => time.ms);
    const wrapper = new SharedCooldownStore(
      local,
      new RedisCooldownStore(client, () => time.ms),
      new CircuitBreaker({ now: () => time.ms }),
      () => undefined,
    );
    return { time, fake, local, wrapper, client };
  };

  it('starts, reads and expires through both stores', async () => {
    const { time, wrapper } = make();
    expect(await wrapper.remainingSeconds()).toBe(0);
    await wrapper.start(2);
    expect(await wrapper.remainingSeconds()).toBeGreaterThan(0);
    time.ms += 2500;
    expect(await wrapper.remainingSeconds()).toBe(0);
  });

  it('keeps the local cooldown when Redis fails after start', async () => {
    const { fake, wrapper } = make();
    await wrapper.start(5);
    fake.mode = 'http500';
    expect(await wrapper.remainingSeconds()).toBeGreaterThan(0);
    await wrapper.start(2);
    expect(await wrapper.remainingSeconds()).toBeGreaterThan(0);
  });

  it('returns the larger of the local and shared remaining times', async () => {
    const { wrapper, local, client } = make();
    await new RedisCooldownStore(client, () => 0).start(1);
    await local.start(5);
    expect(await wrapper.remainingSeconds()).toBe(5);
  });
});
