// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { InMemoryCacheStore } from '@/server/cache/in-memory-cache-store';
import { QuotaGuardedScanProvider } from '@/server/clients/quota-guarded-scan-provider';
import { createServerInfrastructure } from '@/server/container';
import { createFetchStub, jsonResponse } from '../helpers/fetch';
import { fileReportFound } from '../fixtures/vt-responses';

const originalKey = process.env.VT_API_KEY;

afterEach(() => {
  if (originalKey === undefined) {
    Reflect.deleteProperty(process.env, 'VT_API_KEY');
  } else {
    process.env.VT_API_KEY = originalKey;
  }
});

describe('createServerInfrastructure', () => {
  it('validates the ambient key instead of passing a blank value upstream', () => {
    process.env.VT_API_KEY = '   ';
    expect(() => createServerInfrastructure({ now: () => 0 })).toThrow('VT_API_KEY is missing');
  });

  it('wires the concrete cache, limiter, client and quota decorator', async () => {
    const { fetchFn, calls } = createFetchStub([jsonResponse(fileReportFound)]);
    const infrastructure = createServerInfrastructure({
      apiKey: 'test-only-key',
      fetchFn,
      now: () => 0,
    });

    expect(infrastructure.cache).toBeInstanceOf(InMemoryCacheStore);
    expect(infrastructure.scanProvider).toBeInstanceOf(QuotaGuardedScanProvider);

    const result = await infrastructure.scanProvider.getFileReport('a'.repeat(64));
    expect(result.verdict).toBe('suspicious');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.init.headers['x-apikey']).toBe('test-only-key');
  });
});
