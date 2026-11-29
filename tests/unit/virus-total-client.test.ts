import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { VT_REPORT_BASE_URL, VT_URL_REPORT_BASE_URL } from '@/lib/constants';
import type { MalformedResponseError, ScanProviderError } from '@/server/errors';
import { VirusTotalClient } from '@/server/clients/virus-total-client';
import type { FetchResponse } from '@/server/clients/virus-total-client';
import { createFetchStub, jsonResponse, brokenJsonResponse } from '../helpers/fetch';
import {
  analysisCompleted,
  analysisInProgress,
  analysisQueued,
  fileReportFound,
  fileReportNotFound,
  invalidInputResponse,
  quotaExceededResponse,
  rateLimitedResponse,
  upstreamErrorResponse,
  fileSubmitResponse,
  urlSubmitResponse,
} from '../fixtures/vt-responses';

const SECRET = 'vt_test_key_must_never_leak_123';
const HASH = 'a'.repeat(64);
const SUBMITTED_URL = 'https://example.com/page';

function makeClient(responses: readonly FetchResponse[]) {
  const { fetchFn, calls } = createFetchStub(responses);
  const client = new VirusTotalClient({
    baseUrl: 'https://vt.test/api/v3',
    apiKey: SECRET,
    fetchFn,
    timeoutMs: 1_000,
    hashFn: async () => 'urlhash',
  });
  return { client, calls };
}

function assertNoLeak(error: unknown): void {
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).not.toContain(SECRET);
  expect(JSON.stringify(error)).not.toContain(SECRET);
}

async function expectProviderError(
  promise: Promise<unknown>,
  name: string,
  code?: ScanProviderError['code'],
): Promise<void> {
  try {
    await promise;
    expect.unreachable('Expected the provider call to reject');
  } catch (error: unknown) {
    expect((error as Error).name).toBe(name);
    if (code !== undefined) {
      expect((error as ScanProviderError).code).toBe(code);
    }
    assertNoLeak(error);
  }
}

let consoleSpies: MockInstance[] = [];

beforeEach(() => {
  consoleSpies = [
    vi.spyOn(console, 'log').mockImplementation(() => undefined),
    vi.spyOn(console, 'warn').mockImplementation(() => undefined),
    vi.spyOn(console, 'error').mockImplementation(() => undefined),
  ];
});

afterEach(() => {
  for (const spy of consoleSpies) {
    expect(spy).not.toHaveBeenCalled();
  }
});

describe('VirusTotalClient mapping', () => {
  it('maps a file report into the domain model', async () => {
    const { client, calls } = makeClient([jsonResponse(fileReportFound)]);

    const result = await client.getFileReport(HASH);

    expect(result.verdict).toBe('suspicious');
    expect(result.detections).toBe(2);
    expect(result.totalEngines).toBe(70);
    expect(result.engines.map((engine) => engine.engine)).toEqual(['ALYac', 'Avast', 'ClamAV']);
    expect(result.details).toMatchObject({
      kind: 'file',
      name: 'sample.exe',
      size: 2048,
      mimeType: 'PE32 executable',
      sha256: HASH,
    });
    expect(result.permalink).toBe(`${VT_REPORT_BASE_URL}/${HASH}/detection`);
    expect(calls[0]?.url).toBe(`https://vt.test/api/v3/files/${HASH}`);
    expect(calls[0]?.init.method).toBe('GET');
  });

  it('sends the key in the x-apikey header on every request', async () => {
    const { client, calls } = makeClient([jsonResponse(fileSubmitResponse)]);
    await client.submitFile({ fileName: 'file.txt', bytes: new Uint8Array([1, 2, 3]) });
    expect(calls[0]?.init.headers['x-apikey']).toBe(SECRET);
    expect(calls[0]?.init.headers.accept).toBe('application/json');
    expect(calls[0]?.init.headers['content-type']).toBeUndefined();
    expect(calls[0]?.init.body).toBeInstanceOf(FormData);
    expect(calls[0]?.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('maps a documented file upload response to an analysis id', async () => {
    const { client, calls } = makeClient([jsonResponse(fileSubmitResponse)]);
    await expect(
      client.submitFile({ fileName: 'file.txt', bytes: new Uint8Array([1]) }),
    ).resolves.toEqual({ analysisId: 'file-analysis-123' });
    expect(calls[0]?.url).toBe('https://vt.test/api/v3/files');
  });

  it('maps URL submission to a queued analysis without calling it completed', async () => {
    const { client, calls } = makeClient([jsonResponse(urlSubmitResponse)]);
    await expect(client.submitUrl(SUBMITTED_URL)).resolves.toEqual({
      id: 'analysis-123',
      status: 'queued',
      result: null,
    });
    expect(calls[0]?.init.method).toBe('POST');
    expect(calls[0]?.init.body).toBe(`url=${encodeURIComponent(SUBMITTED_URL)}`);
  });

  it.each([analysisQueued, analysisInProgress])('keeps %s analysis pending', async (fixture) => {
    const { client } = makeClient([jsonResponse(fixture)]);
    const analysis = await client.getAnalysis('analysis-123', SUBMITTED_URL);
    expect(analysis.result).toBeNull();
    expect(analysis.status).not.toBe('completed');
  });

  it('maps a completed analysis with domain types only', async () => {
    const { client } = makeClient([jsonResponse(analysisCompleted)]);
    const analysis = await client.getAnalysis('analysis-123', SUBMITTED_URL);

    expect(analysis.status).toBe('completed');
    expect(analysis.result).toMatchObject({
      verdict: 'malicious',
      detections: 4,
      suspiciousCount: 0,
      totalEngines: 70,
      details: { kind: 'url', url: SUBMITTED_URL, finalUrl: 'https://example.com/final' },
      permalink: `${VT_URL_REPORT_BASE_URL}/urlhash/detection`,
    });
    expect(analysis.result?.engines).toHaveLength(2);
  });

  it('uses the documented last_final_url attribute for the final URL', async () => {
    const raw = JSON.parse(JSON.stringify(analysisCompleted)) as {
      data: { attributes: Record<string, unknown> };
    };
    raw.data.attributes['last_final_url'] = 'https://example.com/after-redirects';
    const { client } = makeClient([jsonResponse(raw)]);

    const analysis = await client.getAnalysis('analysis-123', SUBMITTED_URL);
    expect(analysis.result?.details).toMatchObject({
      kind: 'url',
      finalUrl: 'https://example.com/after-redirects',
    });
  });

  it('maps meta.file_info from a file analysis into file details', async () => {
    const raw = JSON.parse(JSON.stringify(analysisCompleted)) as {
      meta?: Record<string, unknown>;
      data: { attributes: Record<string, unknown> };
    };
    raw.meta = {
      file_info: {
        sha256: HASH,
        sha1: 'b'.repeat(40),
        md5: 'c'.repeat(32),
        size: 2048,
      },
    };
    const { client } = makeClient([jsonResponse(raw)]);

    const analysis = await client.getAnalysis('analysis-123');
    expect(analysis.result?.details).toMatchObject({
      kind: 'file',
      sha256: HASH,
      size: 2048,
      sha1: 'b'.repeat(40),
      md5: 'c'.repeat(32),
    });
    expect(analysis.result?.permalink).toBe(`${VT_REPORT_BASE_URL}/${HASH}/detection`);
  });
});

describe('VirusTotalClient error mapping and key safety', () => {
  const errorCases: Array<[string, FetchResponse, string, ScanProviderError['code']]> = [
    ['404 file lookup', jsonResponse(fileReportNotFound, 404), 'NotFoundError', 'not_found'],
    [
      '400 bad request',
      jsonResponse(invalidInputResponse, 400),
      'InvalidInputError',
      'invalid_input',
    ],
    [
      '429 too many requests',
      jsonResponse(rateLimitedResponse, 429),
      'RateLimitedError',
      'rate_limited',
    ],
    [
      '429 quota exceeded',
      jsonResponse(quotaExceededResponse, 429),
      'QuotaExceededError',
      'quota_exceeded',
    ],
    [
      '401 unauthorized',
      jsonResponse({ error: { code: 'AuthenticationRequiredError', message: 'raw' } }, 401),
      'AuthenticationError',
      'authentication_failed',
    ],
    [
      '403 forbidden',
      jsonResponse({ error: { code: 'ForbiddenError', message: 'raw' } }, 403),
      'AuthenticationError',
      'authentication_failed',
    ],
    ['500 upstream', jsonResponse(upstreamErrorResponse, 500), 'UpstreamError', 'upstream_error'],
    ['malformed JSON', brokenJsonResponse(), 'MalformedResponseError', 'malformed_response'],
    [
      'missing stats',
      jsonResponse({ data: { attributes: {}, id: HASH } }),
      'MalformedResponseError',
      'malformed_response',
    ],
  ];

  it.each(errorCases)(
    'maps %s to a typed error without leaking the key',
    async (_label, response, name, code) => {
      const { client } = makeClient([response]);
      await expectProviderError(client.getFileReport(HASH), name, code);
    },
  );

  it('records the malformed field name without any value', async () => {
    const { client } = makeClient([jsonResponse({ data: { attributes: {}, id: HASH } })]);
    try {
      await client.getFileReport(HASH);
      expect.unreachable('Expected a malformed response error');
    } catch (error: unknown) {
      expect((error as MalformedResponseError).fieldPath).toBe(
        'data.attributes.last_analysis_stats',
      );
      expect(JSON.stringify(error)).not.toContain(HASH);
    }
  });

  it('maps network failures to UpstreamError', async () => {
    const client = new VirusTotalClient({
      baseUrl: 'https://vt.test/api/v3',
      apiKey: SECRET,
      fetchFn: async () => {
        throw new Error('socket closed');
      },
      timeoutMs: 1_000,
      hashFn: async () => 'urlhash',
    });
    await expectProviderError(client.getFileReport(HASH), 'UpstreamError', 'upstream_error');
  });

  it.each([
    [
      '401',
      jsonResponse({ error: { code: 'AuthenticationRequiredError' } }, 401),
      'AuthenticationError',
    ],
    ['403', jsonResponse({ error: { code: 'ForbiddenError' } }, 403), 'AuthenticationError'],
    ['429', jsonResponse({ error: { code: 'TooManyRequestsError' } }, 429), 'RateLimitedError'],
    ['500', jsonResponse({ error: { code: 'TransientError' } }, 500), 'UpstreamError'],
    ['malformed body', jsonResponse({ data: { type: 'analysis' } }), 'MalformedResponseError'],
  ])('maps upload %s to %s', async (_label, response, name) => {
    const { client } = makeClient([response]);
    await expectProviderError(
      client.submitFile({ fileName: 'file.txt', bytes: new Uint8Array([1]) }),
      name,
    );
  });

  it('rejects a malformed file upload response with a field path only', async () => {
    const { client } = makeClient([jsonResponse({ data: { id: 'x' } })]);
    try {
      await client.submitFile({ fileName: 'file.txt', bytes: new Uint8Array([1]) });
      expect.unreachable('Expected a malformed response error');
    } catch (error: unknown) {
      expect((error as MalformedResponseError).fieldPath).toBe('data.type');
      expect(JSON.stringify(error)).not.toContain(SECRET);
    }
  });
});
