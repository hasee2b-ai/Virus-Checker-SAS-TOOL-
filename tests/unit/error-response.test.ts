// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { toErrorResponse } from '@/app/api/_shared/respond';
import { QuotaExceededError, RateLimitedError, ScanProviderError } from '@/server/errors';

describe('shared budget responses', () => {
  it('distinguishes daily exhaustion from a minute wait', async () => {
    const minute = toErrorResponse(new RateLimitedError(27), 'test');
    const daily = toErrorResponse(new QuotaExceededError(3600), 'test');
    expect(minute.headers.get('retry-after')).toBe('27');
    expect(daily.headers.get('retry-after')).toBe('3600');
    expect((await minute.json()).error.code).toBe('rate_limited');
    expect((await daily.json()).error.code).toBe('provider_quota_exceeded');
  });

  it('makes unverifiable shared storage retryable', async () => {
    const response = toErrorResponse(
      new ScanProviderError('upstream_error', 'Shared scan storage is unavailable.', {
        retryAfterSeconds: 60,
      }),
      'test',
    );
    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('60');
    expect((await response.json()).error.code).toBe('provider_unavailable');
  });
});
