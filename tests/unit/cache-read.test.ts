import { describe, expect, it } from 'vitest';
import { readValidated } from '@/lib/cache-read';
import { isNonEmptyString, isScanResult } from '@/lib/type-guards';
import type { ScanResult } from '@/types';

const validResult: ScanResult = {
  analysisId: 'a'.repeat(64),
  verdict: 'clean',
  detections: 0,
  suspiciousCount: 0,
  totalEngines: 2,
  engines: [],
  details: { kind: 'url', url: 'https://example.com', finalUrl: null },
  permalink: 'https://example.com/report',
};

describe('readValidated', () => {
  it('returns a value that passes the guard', async () => {
    const cache = { get: async () => validResult };
    await expect(readValidated(cache, 'key', isScanResult)).resolves.toEqual(validResult);
  });

  it.each([
    ['wrong shape', { nope: true }],
    ['partial domain object', { ...validResult, verdict: 'unknown' }],
    ['null', null],
    ['primitive', 42],
  ])('rejects %s', async (_label, value) => {
    const cache = { get: async () => value };
    await expect(readValidated(cache, 'key', isScanResult)).resolves.toBeUndefined();
  });

  it('treats a missing entry as a miss', async () => {
    const cache = { get: async () => undefined };
    await expect(readValidated(cache, 'key', isNonEmptyString)).resolves.toBeUndefined();
  });
});
