// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { getClientIp } from '@/server/client-ip';
import { limitRequest } from '@/app/api/_shared/respond';
import type { RateLimiter } from '@/server/rate-limit/rate-limiter';
import { hashedIp } from '@/server/redis/upstash-rate-limiter';
import { redisKey } from '@/server/redis/keys';

function header(value: string | null): Pick<Headers, 'get'> {
  return { get: () => value };
}

describe('trusted client IP', () => {
  it('ignores every forwarding value without proxy trust', () => {
    for (const name of [
      'x-forwarded-for',
      'x-real-ip',
      'forwarded',
      'cf-connecting-ip',
      'true-client-ip',
    ]) {
      expect(getClientIp(new Headers({ [name]: '203.0.113.7' }), false)).toBeNull();
    }
  });

  it('accepts and trims one IPv4 address only when trusted', () => {
    expect(getClientIp(header(' 203.0.113.7 '), true)).toBe('203.0.113.7');
    expect(getClientIp(new Headers({ 'x-real-ip': '203.0.113.7' }), true)).toBeNull();
  });

  it('normalizes equivalent IPv6 forms and selects the leftmost chain address', () => {
    expect(getClientIp(header(' 2001:0db8:0000:0:0:0:0:1 '), true)).toBe('2001:db8::1');
    expect(getClientIp(header('2001:db8::1'), true)).toBe('2001:db8::1');
    expect(getClientIp(header(' 203.0.113.7 , 2001:db8::1 '), true)).toBe('203.0.113.7');
  });

  it.each([
    null,
    '',
    '   ',
    '256.1.2.3',
    '1.2.3',
    '2001:db8:::1',
    '203.0.113.7:8080',
    '[2001:db8::1]:8080',
    'example.com',
    'https://203.0.113.7',
    '/203.0.113.7',
    '203.0.113.7\n',
    '203.0.113.7\u0000',
    '203.0.113.7,'.padEnd(513, ' '),
    '203.0.113.7,not-an-ip',
    ',203.0.113.7',
  ])('rejects malformed or oversized forwarding value %s', (value) => {
    expect(getClientIp(header(value), true)).toBeNull();
  });
});

describe('rate-limit identity', () => {
  const request = (value: string) =>
    new Request('https://clearscan.test/api/urls', {
      headers: { 'x-forwarded-for': value },
    });
  const decision = { allowed: false, limit: 3, remaining: 0, retryAfterSeconds: 60 };

  it('uses one deterministic anonymous bucket for untrusted or malformed headers', async () => {
    const consume = vi.fn().mockResolvedValue(decision);
    const limiter: RateLimiter = { consume };
    await limitRequest(limiter, request('203.0.113.7'), false);
    await limitRequest(limiter, request('198.51.100.4'), false);
    await limitRequest(limiter, request('not-an-ip'), true);
    expect(consume.mock.calls.map(([key]) => key)).toEqual([
      'ip:anonymous',
      'ip:anonymous',
      'ip:anonymous',
    ]);
  });

  it('hashes the normalized IP before local and Redis limiter keys', async () => {
    const consume = vi.fn().mockResolvedValue(decision);
    const limiter: RateLimiter = { consume };
    const response = await limitRequest(limiter, request(' 203.0.113.7 '), true);
    const key = consume.mock.calls[0]?.[0] as string;
    expect(key).toMatch(/^ip:[a-f0-9]{64}$/);
    expect(key).not.toContain('203.0.113.7');
    const redis = redisKey('ip-submit', hashedIp(key, 'test-token'), 'local');
    expect(redis).not.toContain('203.0.113.7');
    expect(JSON.stringify(await response?.json())).not.toContain('203.0.113.7');
  });
});
