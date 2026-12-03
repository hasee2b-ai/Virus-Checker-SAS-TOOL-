import { describe, expect, it, vi } from 'vitest';
import type { ScanResult } from '@/types';
import { InMemoryCooldownStore } from '@/server/cooldown/in-memory-cooldown-store';
import { QuotaGuardedScanProvider } from '@/server/clients/quota-guarded-scan-provider';
import { QuotaExceededError, RateLimitedError } from '@/server/errors';
import type { RateLimiter } from '@/server/rate-limit/rate-limiter';
import type { ScanProvider } from '@/server/clients/scan-provider';

const hash = 'a'.repeat(64);
const result: ScanResult = {
  analysisId: hash,
  verdict: 'clean',
  detections: 0,
  suspiciousCount: 0,
  totalEngines: 1,
  engines: [],
  details: { kind: 'url', url: 'https://example.com', finalUrl: null },
  permalink: 'https://example.com/report',
};

const unlimited: RateLimiter = {
  consume: vi.fn().mockResolvedValue({
    allowed: true,
    limit: 100,
    remaining: 99,
    retryAfterSeconds: 0,
  }),
};

function makeProvider(error: Error): ScanProvider {
  return {
    getFileReport: vi.fn().mockRejectedValueOnce(error).mockResolvedValue(result),
    submitUrl: vi.fn(),
    getAnalysis: vi.fn(),
    submitFile: vi.fn(),
  };
}

describe('QuotaGuardedScanProvider upstream cooldown', () => {
  it('cooldowns for the reported retry-after and does not call VT again', async () => {
    let now = 0;
    const inner = makeProvider(new RateLimitedError(2));
    const provider = new QuotaGuardedScanProvider({
      inner,
      minuteLimiter: unlimited,
      dayLimiter: unlimited,
      cooldown: new InMemoryCooldownStore(() => now),
    });

    await expect(provider.getFileReport(hash)).rejects.toBeInstanceOf(RateLimitedError);
    await expect(provider.getFileReport(hash)).rejects.toMatchObject({
      code: 'rate_limited',
      retryAfterSeconds: 2,
    });
    expect(inner.getFileReport).toHaveBeenCalledTimes(1);

    now = 2_000;
    await expect(provider.getFileReport(hash)).resolves.toEqual(result);
    expect(inner.getFileReport).toHaveBeenCalledTimes(2);
  });

  it('uses the default cooldown for quota errors and blocks without consuming budget', async () => {
    let now = 0;
    const consume = vi.fn().mockResolvedValue({
      allowed: true,
      limit: 100,
      remaining: 99,
      retryAfterSeconds: 0,
    });
    const limiter: RateLimiter = { consume };
    const inner = makeProvider(new QuotaExceededError());
    const provider = new QuotaGuardedScanProvider({
      inner,
      minuteLimiter: limiter,
      dayLimiter: limiter,
      cooldown: new InMemoryCooldownStore(() => now),
    });

    await expect(provider.getFileReport(hash)).rejects.toBeInstanceOf(QuotaExceededError);
    const consumedBefore = consume.mock.calls.length;
    await expect(provider.getFileReport(hash)).rejects.toMatchObject({
      code: 'rate_limited',
      retryAfterSeconds: 60,
    });
    expect(consume).toHaveBeenCalledTimes(consumedBefore);
    expect(inner.getFileReport).toHaveBeenCalledTimes(1);

    now = 60_001;
    await expect(provider.getFileReport(hash)).resolves.toEqual(result);
  });
});
