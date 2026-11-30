import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createCoalescer } from '@/lib/coalesce';
import { InMemoryCacheStore } from '@/server/cache/in-memory-cache-store';
import { VirusTotalClient } from '@/server/clients/virus-total-client';
import { NotFoundError } from '@/server/errors';
import { ScanService } from '@/server/services/scan-service';
import { createFetchStub, jsonResponse } from '../helpers/fetch';

const HASH = 'a'.repeat(64);
const ID = 'file-analysis-1';

const emptyFileReport = {
  data: {
    id: HASH,
    type: 'file',
    attributes: {
      meaningful_name: 'empty.txt',
      size: 1,
      last_analysis_stats: {
        harmless: 0,
        malicious: 0,
        suspicious: 0,
        undetected: 0,
        timeout: 0,
        failure: 0,
        'confirmed-timeout': 0,
        'type-unsupported': 0,
      },
      last_analysis_results: {},
    },
  },
};

const emptyAnalysis = {
  data: {
    id: ID,
    type: 'analysis',
    attributes: {
      status: 'completed',
      stats: { harmless: 0, malicious: 0, suspicious: 0, undetected: 0, timeout: 0 },
      results: {},
    },
  },
};

function makeClient(responses: Parameters<typeof createFetchStub>[0]) {
  const { fetchFn } = createFetchStub(responses);
  return new VirusTotalClient({
    baseUrl: 'https://vt.test/api/v3',
    apiKey: 'test-only-key',
    fetchFn,
    timeoutMs: 1_000,
    hashFn: async () => 'urlhash',
  });
}

describe('zero-engine safety', () => {
  it('maps a file report with zero engines to NotFoundError, never a clean verdict', async () => {
    const client = makeClient([jsonResponse(emptyFileReport)]);
    await expect(client.getFileReport(HASH)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('lookupByHash treats a zero-engine report as not_found and caches it briefly', async () => {
    let now = 0;
    const cache = new InMemoryCacheStore({ now: () => now, maxEntries: 100 });
    const provider = {
      getFileReport: vi.fn().mockRejectedValue(new NotFoundError()),
      submitUrl: vi.fn(),
      getAnalysis: vi.fn(),
      submitFile: vi.fn(),
    };
    const service = new ScanService({
      provider,
      cache,
      clock: { nowMs: () => now },
      coalescer: createCoalescer(),
      hashFn: async () => HASH,
    });

    await expect(service.lookupByHash(HASH)).resolves.toEqual({ kind: 'not_found' });
    await expect(service.lookupByHash(HASH)).resolves.toEqual({ kind: 'not_found' });
    expect(provider.getFileReport).toHaveBeenCalledTimes(1);

    now = 31_000;
    await expect(service.lookupByHash(HASH)).resolves.toEqual({ kind: 'not_found' });
    expect(provider.getFileReport).toHaveBeenCalledTimes(2);
  });

  it('maps a completed analysis with zero engines to pending, not a verdict', async () => {
    const client = makeClient([jsonResponse(emptyAnalysis)]);
    const state = await client.getAnalysis(ID);
    expect(state.status).toBe('in-progress');
    expect(state.result).toBeNull();
  });

  it('keeps polling a zero-engine analysis until the client timeout', async () => {
    let now = 0;
    const cache = new InMemoryCacheStore({ now: () => now, maxEntries: 100 });
    const client = makeClient([jsonResponse(emptyAnalysis)]);
    const service = new ScanService({
      provider: client,
      cache,
      clock: { nowMs: () => now },
      coalescer: createCoalescer(),
      hashFn: async () => createHash('sha256').update('x').digest('hex'),
    });

    await expect(service.getAnalysis(ID)).resolves.toMatchObject({
      kind: 'pending',
      status: 'in-progress',
    });
    now = 16_000;
    await expect(service.getAnalysis(ID)).resolves.toMatchObject({ kind: 'pending' });
  });
});
