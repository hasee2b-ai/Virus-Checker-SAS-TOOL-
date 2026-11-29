import { describe, expect, it } from 'vitest';
import { VT_URL_REPORT_BASE_URL } from '@/lib/constants';
import { createCoalescer } from '@/lib/coalesce';
import { InMemoryCacheStore } from '@/server/cache/in-memory-cache-store';
import { VirusTotalClient } from '@/server/clients/virus-total-client';
import { MalformedResponseError, NotFoundError, ScanProviderError } from '@/server/errors';
import { ScanService } from '@/server/services/scan-service';
import type { FetchResponse } from '@/server/clients/virus-total-client';
import { createFetchStub, brokenJsonResponse, jsonResponse } from '../helpers/fetch';
import {
  analysisCompletedNoContext,
  analysisQueued,
  fileReportNotFound,
} from '../fixtures/vt-responses';

function makeColdService(responses: readonly FetchResponse[]) {
  const { fetchFn, calls } = createFetchStub(responses);
  const client = new VirusTotalClient({
    baseUrl: 'https://vt.test/api/v3',
    apiKey: 'test-only-key',
    fetchFn,
    timeoutMs: 1_000,
    hashFn: async (value) => (value === '' ? 'EMPTY_HASH' : 'OTHER_HASH'),
  });
  // Deliberately empty cache on every call: simulates a fresh serverless instance.
  const service = new ScanService({
    provider: client,
    cache: new InMemoryCacheStore({ now: () => 0, maxEntries: 100 }),
    clock: { nowMs: () => 0 },
    coalescer: createCoalescer(),
    hashFn: async () => 'a'.repeat(64),
  });
  return { service, calls };
}

describe('getAnalysis on a cold serverless instance', () => {
  it('returns pending for a pending analysis with an empty cache', async () => {
    const { service } = makeColdService([jsonResponse(analysisQueued)]);
    await expect(service.getAnalysis('analysis-123')).resolves.toEqual({
      kind: 'pending',
      status: 'queued',
      pollAfterSeconds: 15,
    });
  });

  it('returns a valid completed result when stored URL context is missing', async () => {
    const { service, calls } = makeColdService([jsonResponse(analysisCompletedNoContext)]);
    const outcome = await service.getAnalysis('analysis-123');

    expect(outcome.kind).toBe('completed');
    if (outcome.kind !== 'completed') {
      throw new Error('Expected a completed analysis');
    }
    expect(outcome.result).toMatchObject({
      analysisId: 'analysis-123',
      verdict: 'malicious',
      detections: 4,
      suspiciousCount: 0,
      totalEngines: 70,
      engines: [
        { engine: 'ALYac', category: 'malicious', result: 'Trojan.Generic' },
        { engine: 'Avast', category: 'harmless', result: 'clean' },
      ],
      details: { kind: 'url', url: null, finalUrl: null },
      permalink: null,
    });
    expect(Object.values(outcome.result).some((value) => value === undefined)).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it('derives the correct permalink from a documented u-<sha256>-<timestamp> id', async () => {
    const hash = 'b'.repeat(64);
    const raw = JSON.parse(JSON.stringify(analysisCompletedNoContext)) as { data: { id: string } };
    raw.data.id = `u-${hash}-1700000000`;
    const { service } = makeColdService([jsonResponse(raw)]);

    const outcome = await service.getAnalysis(raw.data.id);
    if (outcome.kind !== 'completed') {
      throw new Error('Expected a completed analysis');
    }
    expect(outcome.result.details).toMatchObject({ url: null, finalUrl: null });
    expect(outcome.result.permalink).toBe(`${VT_URL_REPORT_BASE_URL}/${hash}/detection`);
  });

  it.each([
    ['404 not found', jsonResponse(fileReportNotFound, 404), NotFoundError],
    ['malformed response', brokenJsonResponse(), MalformedResponseError],
  ])(
    'propagates a domain error for %s, never a non-domain error',
    async (_label, response, ErrorClass) => {
      const { service } = makeColdService([response]);
      try {
        await service.getAnalysis('analysis-123');
        expect.unreachable('Expected a domain error');
      } catch (error: unknown) {
        expect(error).toBeInstanceOf(ErrorClass);
        expect(error).toBeInstanceOf(ScanProviderError);
        expect((error as ScanProviderError).code).toMatch(
          /^(not_found|malformed_response|rate_limited|quota_exceeded|invalid_input|upstream_error)$/,
        );
      }
    },
  );
});
