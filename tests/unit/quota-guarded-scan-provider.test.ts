import { describe, expect, it, vi } from 'vitest';
import { VT_QUOTA } from '@/lib/constants';
import type { AnalysisState, ScanResult, UploadTicket } from '@/types';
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
const ticket: UploadTicket = { uploadUrl: 'https://example.com/upload' };

function makeInnerMocks() {
  return {
    getFileReport: vi.fn().mockResolvedValue(result),
    submitUrl: vi.fn().mockResolvedValue(state),
    getAnalysis: vi.fn().mockResolvedValue(state),
    getUploadUrl: vi.fn().mockResolvedValue(ticket),
  };
}

function makeInner(mocks: ReturnType<typeof makeInnerMocks>): ScanProvider {
  return {
    getFileReport: mocks.getFileReport,
    submitUrl: mocks.submitUrl,
    getAnalysis: mocks.getAnalysis,
    getUploadUrl: mocks.getUploadUrl,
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
    });

    await provider.getFileReport(hash);
    await expect(provider.getUploadUrl()).rejects.toBeInstanceOf(RateLimitedError);
    expect(mocks.getUploadUrl).not.toHaveBeenCalled();
  });

  it('blocks at the daily budget without calling the inner provider', async () => {
    const mocks = makeInnerMocks();
    const provider = new QuotaGuardedScanProvider({
      inner: makeInner(mocks),
      minuteLimiter: makeLimiter(5),
      dayLimiter: makeLimiter(1),
    });

    await provider.submitUrl('https://example.com');
    await expect(provider.submitUrl('https://example.org')).rejects.toMatchObject({
      name: 'RateLimitedError',
      code: 'rate_limited',
    });
    expect(mocks.submitUrl).toHaveBeenCalledTimes(1);
  });
});
