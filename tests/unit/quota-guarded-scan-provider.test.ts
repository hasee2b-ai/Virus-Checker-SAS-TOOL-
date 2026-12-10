import { describe, expect, it, vi } from 'vitest';
import { MemoryOutboundBudget, RedisOutboundBudget } from '@/server/rate-limit/outbound-budget';
import { QuotaGuardedScanProvider } from '@/server/clients/quota-guarded-scan-provider';
import { InMemoryCooldownStore } from '@/server/cooldown/in-memory-cooldown-store';
import { RedisClient } from '@/server/redis/redis-client';

describe('atomic outbound budget', () => {
  it('does not charge denied minute attempts to the rolling day', async () => {
    let now = 0;
    const budget = new MemoryOutboundBudget(() => now, 3, 4);
    const inner = {
      getFileReport: vi.fn(),
      submitUrl: vi.fn(),
      getAnalysis: vi.fn(),
      submitFile: vi.fn(),
    };
    const provider = new QuotaGuardedScanProvider({
      inner,
      budget,
      cooldown: new InMemoryCooldownStore(() => now),
    });
    for (let i = 0; i < 3; i++) await provider.getFileReport('a'.repeat(64));
    for (let i = 0; i < 5; i++)
      await expect(provider.getAnalysis('id')).rejects.toMatchObject({
        code: 'rate_limited',
        retryAfterSeconds: 60,
      });
    now = 60001;
    await provider.submitUrl('https://example.com');
    await expect(provider.getAnalysis('id')).rejects.toMatchObject({ code: 'quota_exceeded' });
    expect(inner.getFileReport).toHaveBeenCalledTimes(3);
    expect(inner.submitUrl).toHaveBeenCalledTimes(1);
    expect(inner.getAnalysis).not.toHaveBeenCalled();
    now = 86400001;
    await provider.getAnalysis('id');
  });
  it('counts failed outbound attempts and atomically competes for the last slot', async () => {
    const budget = new MemoryOutboundBudget(() => 0, 3, 1);
    const inner = {
      getFileReport: vi.fn().mockRejectedValue(new Error('timeout')),
      submitUrl: vi.fn(),
      getAnalysis: vi.fn(),
      submitFile: vi.fn(),
    };
    const make = () =>
      new QuotaGuardedScanProvider({ inner, budget, cooldown: new InMemoryCooldownStore(() => 0) });
    await Promise.allSettled([
      make().getFileReport('a'.repeat(64)),
      make().getFileReport('b'.repeat(64)),
    ]);
    expect(inner.getFileReport).toHaveBeenCalledTimes(1);
  });
  it('fails closed on unverifiable shared state', async () => {
    const client = new RedisClient({
      baseUrl: 'https://redis.invalid',
      token: 'dummy',
      fetch: () => Promise.reject(new Error()),
    });
    await expect(new RedisOutboundBudget(client, 'test').reserve()).rejects.toMatchObject({
      code: 'upstream_error',
      retryAfterSeconds: 60,
    });
  });
});
