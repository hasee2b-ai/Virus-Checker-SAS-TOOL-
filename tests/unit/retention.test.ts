import { describe, expect, it } from 'vitest';
import {
  CACHE_TTL_SECONDS,
  MAX_RETENTION_SECONDS,
  UPLOAD_DEDUPE_TTL_SECONDS,
  VT_UPSTREAM_COOLDOWN_SECONDS,
} from '@/lib/constants';

describe('retention ceiling', () => {
  it('equals the maximum of every TTL we keep', () => {
    expect(MAX_RETENTION_SECONDS).toBe(
      Math.max(
        ...Object.values(CACHE_TTL_SECONDS),
        UPLOAD_DEDUPE_TTL_SECONDS,
        VT_UPSTREAM_COOLDOWN_SECONDS,
      ),
    );
    expect(MAX_RETENTION_SECONDS).toBeGreaterThanOrEqual(CACHE_TTL_SECONDS.analysisResult);
  });
});
