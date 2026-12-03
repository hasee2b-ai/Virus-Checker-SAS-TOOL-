import { describe, expect, it, vi } from 'vitest';
import { VT_QUOTA } from '@/lib/constants';
import type { AnalysisState, ScanResult } from '@/types';
import { InMemoryCooldownStore } from '@/server/cooldown/in-memory-cooldown-store';
import { RateLimitedError } from '@/server/errors';
import { InMemoryRateLimiter } from '@/server/rate-limit/in-memory-rate-limiter';
import type { RateLimiter } from '@/server/rate-limit/rate-limiter';
import type { ScanProvider } from '@/server/clients/scan-provider';
import { QuotaGuardedScanProvider } from '@/server/clients/quota-guarded-scan-provider';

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
const state: AnalysisState = { id: 'analysis-1', status: 'queued', result: null };
function makeInnerMocks() {
  return {
    getFileReport: vi.fn().mockResolvedValue(result),
    submitUrl: vi.fn().mockResolvedValue(state),
    getAnalysis: vi.fn().mockResolvedValue(state),
    submitFile: vi.fn().mockResolvedValue({ analysisId: 'analysis-1' }),
  };
}

function makeInner(mocks: ReturnType<typeof makeInnerMocks>): ScanProvider {
  return {
    getFileReport: mocks.getFileReport,
    submitUrl: mocks.submitUrl,
    getAnalysis: mocks.getAnalysis,
    submitFile: mocks.submitFile,
  };
}

function makeLimiter(maxRequests: number): RateLimiter {
  return new InMemoryRateLimiter({
    now: () => 0,
    windowMs: VT_QUOTA.minuteWindowMs,
    maxRequests,
    maxKeys: 10,
  });
}

describe('QuotaGuardedScanProvider', () => {
  it('consumes the fixed global keys and forwards calls', async () => {
    const mocks = makeInnerMocks();
    const minute = {
      consume: vi.fn().mockResolvedValue({
        allowed: true,
        limit: 3,
        remaining: 2,
        retryAfterSeconds: 0,
      }),
    };
    const day = {
      consume: vi.fn().mockResolvedValue({
        allowed: true,
        limit: 450,
        remaining: 449,
        retryAfterSeconds: 0,
      }),
    };
    const provider = new QuotaGuardedScanProvider({
      inner: makeInner(mocks),
      minuteLimiter: minute,
      dayLimiter: day,
      cooldown: new InMemoryCooldownStore(() => 0),
    });

    await expect(provider.getFileReport(hash)).resolves.toEqual(result);
    expect(day.consume).toHaveBeenCalledWith(VT_QUOTA.keys.day);
    expect(minute.consume).toHaveBeenCalledWith(VT_QUOTA.keys.minute);
    expect(mocks.getFileReport).toHaveBeenCalledWith(hash);

    await provider.getAnalysis('analysis-1', 'https://example.com');
    expect(mocks.getAnalysis).toHaveBeenCalledWith('analysis-1', 'https://example.com');
  });

  it('blocks at the minute budget without calling the inner provider', async () => {
    const mocks = makeInnerMocks();
    const provider = new QuotaGuardedScanProvider({
      inner: makeInner(mocks),
      minuteLimiter: makeLimiter(1),
      dayLimiter: makeLimiter(5),
      cooldown: new InMemoryCooldownStore(() => 0),
    });

    await provider.getFileReport(hash);
    await expect(
      provider.submitFile({ fileName: 'file.txt', bytes: new Uint8Array([1]) }),
    ).rejects.toBeInstanceOf(RateLimitedError);
    expect(mocks.submitFile).not.toHaveBeenCalled();
  });

  it('counts a file upload as one guarded upstream request', async () => {
    const mocks = makeInnerMocks();
    const minute = {
      consume: vi.fn().mockResolvedValue({
        allowed: true,
        limit: 3,
        remaining: 2,
        retryAfterSeconds: 0,
      }),
    };
    const day = {
      consume: vi.fn().mockResolvedValue({
        allowed: true,
        limit: 450,
        remaining: 449,
        retryAfterSeconds: 0,
      }),
    };
    const provider = new QuotaGuardedScanProvider({
      inner: makeInner(mocks),
      minuteLimiter: minute,
      dayLimiter: day,
      cooldown: new InMemoryCooldownStore(() => 0),
    });

    await expect(
      provider.submitFile({ fileName: 'file.txt', bytes: new Uint8Array([1]) }),
    ).resolves.toEqual({ analysisId: 'analysis-1' });
    expect(minute.consume).toHaveBeenCalledTimes(1);
    expect(day.consume).toHaveBeenCalledTimes(1);
  });

  it('blocks at the daily budget without calling the inner provider', async () => {
    const mocks = makeInnerMocks();
    const provider = new QuotaGuardedScanProvider({
      inner: makeInner(mocks),
      minuteLimiter: makeLimiter(5),
      dayLimiter: makeLimiter(1),
      cooldown: new InMemoryCooldownStore(() => 0),
    });

    await provider.submitUrl('https://example.com');
    await expect(provider.submitUrl('https://example.org')).rejects.toMatchObject({
      name: 'RateLimitedError',
      code: 'rate_limited',
    });
    expect(mocks.submitUrl).toHaveBeenCalledTimes(1);
  });
});
