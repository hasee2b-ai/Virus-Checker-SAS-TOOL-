// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getServerEnv,
  isRedisConfigured,
  isServerConfigured,
  parseTrustProxy,
  resolveRedisEnv,
} from '@/server/config/env';

const originalKey = process.env.VT_API_KEY;
const originalTrustProxy = process.env.TRUST_PROXY;
const SECRET = 'test-key-value-that-must-never-leak';
const REDIS_NAMES = [
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
] as const;
const originalRedis = Object.fromEntries(REDIS_NAMES.map((name) => [name, process.env[name]]));

function clearRedis(): void {
  for (const name of REDIS_NAMES) {
    Reflect.deleteProperty(process.env, name);
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  if (originalKey === undefined) {
    delete process.env.VT_API_KEY;
  } else {
    process.env.VT_API_KEY = originalKey;
  }
  if (originalTrustProxy === undefined) {
    delete process.env.TRUST_PROXY;
  } else {
    process.env.TRUST_PROXY = originalTrustProxy;
  }
  clearRedis();
  for (const name of REDIS_NAMES) {
    const value = originalRedis[name];
    if (value !== undefined) {
      process.env[name] = value;
    }
  }
});

describe('server env', () => {
  it('defaults proxy trust to false and accepts only exact booleans', () => {
    expect(parseTrustProxy({})).toBe(false);
    expect(parseTrustProxy({ TRUST_PROXY: 'false' })).toBe(false);
    expect(parseTrustProxy({ TRUST_PROXY: 'true' })).toBe(true);
    for (const value of ['1', 'yes', 'TRUE', '']) {
      expect(() => parseTrustProxy({ TRUST_PROXY: value })).toThrow(
        'TRUST_PROXY must be exactly "true" or "false".',
      );
    }
  });

  it('returns typed proxy trust with the server configuration', () => {
    process.env.VT_API_KEY = SECRET;
    process.env.TRUST_PROXY = 'true';
    expect(getServerEnv().TRUST_PROXY).toBe(true);
    process.env.TRUST_PROXY = 'false';
    expect(getServerEnv().TRUST_PROXY).toBe(false);
  });
  it('reads a configured key without exposing it in errors', () => {
    process.env.VT_API_KEY = SECRET;
    expect(isServerConfigured()).toBe(true);
    expect(getServerEnv().VT_API_KEY).toBe(SECRET);
  });

  it('throws a generic error when the key is missing', () => {
    delete process.env.VT_API_KEY;
    expect(isServerConfigured()).toBe(false);
    expect(() => getServerEnv()).toThrow('VT_API_KEY is missing');
  });

  it('does not include the key value in the error message', () => {
    process.env.VT_API_KEY = SECRET;
    delete process.env.VT_API_KEY;
    try {
      getServerEnv();
      expect.unreachable('getServerEnv should throw');
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain(SECRET);
    }
  });
});

describe('optional Redis env', () => {
  const URL = 'https://example.upstash.io';
  const TOKEN = 'redis-token-value-abcdefghijklmnop';

  it('is absent when nothing is configured', () => {
    clearRedis();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(resolveRedisEnv()).toBeUndefined();
    expect(isRedisConfigured()).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it('accepts a completely empty injected environment without warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(resolveRedisEnv({})).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('treats blank variables as an empty environment', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(
      resolveRedisEnv({
        UPSTASH_REDIS_REST_URL: '',
        UPSTASH_REDIS_REST_TOKEN: '',
        KV_REST_API_URL: '',
        KV_REST_API_TOKEN: '',
      }),
    ).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
    process.env.VT_API_KEY = '';
    expect(isServerConfigured()).toBe(false);
    expect(() => getServerEnv()).toThrow('VT_API_KEY is missing');
  });

  it('uses the UPSTASH pair and prefers it over the KV fallback', () => {
    process.env.UPSTASH_REDIS_REST_URL = URL;
    process.env.UPSTASH_REDIS_REST_TOKEN = TOKEN;
    process.env.KV_REST_API_URL = 'https://other.invalid';
    process.env.KV_REST_API_TOKEN = 'other-token';
    expect(resolveRedisEnv()).toEqual({ url: URL, token: TOKEN });
    expect(isRedisConfigured()).toBe(true);
  });

  it('falls back to the Vercel Marketplace KV names', () => {
    process.env.KV_REST_API_URL = URL;
    process.env.KV_REST_API_TOKEN = TOKEN;
    expect(resolveRedisEnv()).toEqual({ url: URL, token: TOKEN });
  });

  it('treats a half-configured pair as absent and warns with names only', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    process.env.UPSTASH_REDIS_REST_URL = URL;
    expect(resolveRedisEnv()).toBeUndefined();
    expect(isRedisConfigured()).toBe(false);
    expect(warn).toHaveBeenCalledTimes(2);
    const text = warn.mock.calls.flat().join(' ');
    expect(text).toContain('UPSTASH_REDIS_REST_URL');
    expect(text).toContain('UPSTASH_REDIS_REST_TOKEN');
    expect(text).toContain('KV_REST_API_URL');
    expect(text).toContain('KV_REST_API_TOKEN');
    expect(text).not.toContain(URL);
    expect(text).not.toContain(TOKEN);
  });

  it('requires an https URL', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    process.env.UPSTASH_REDIS_REST_URL = 'http://example.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = TOKEN;
    expect(resolveRedisEnv()).toBeUndefined();
    expect(isRedisConfigured()).toBe(false);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls.flat().join(' ')).toContain('https');
  });
});
