import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCoalescer } from '@/lib/coalesce';
import type { AnalysisState, ScanResult } from '@/types';
import { InMemoryCacheStore } from '@/server/cache/in-memory-cache-store';
import type { ScanProvider } from '@/server/clients/scan-provider';
import {
  MalformedResponseError,
  NotFoundError,
  QuotaExceededError,
  RateLimitedError,
  UpstreamError,
} from '@/server/errors';
import { cacheKeys, ScanService } from '@/server/services/scan-service';

const HASH = 'a'.repeat(64);
const URL = 'https://example.com/';
const ID = 'analysis-123';

const fileResult: ScanResult = {
  analysisId: HASH,
  verdict: 'clean',
  detections: 0,
  suspiciousCount: 0,
  totalEngines: 1,
  engines: [],
  details: {
    kind: 'file',
    name: 'sample.txt',
    size: 12,
    mimeType: 'text/plain',
    sha256: HASH,
    sha1: null,
    md5: null,
  },
  permalink: `https://www.virustotal.com/gui/file/${'a'.repeat(64)}/detection`,
};
const urlResult: ScanResult = {
  analysisId: ID,
  verdict: 'clean',
  detections: 0,
  suspiciousCount: 0,
  totalEngines: 1,
  engines: [],
  details: { kind: 'url', url: URL, finalUrl: null },
  permalink: `https://www.virustotal.com/gui/url/${'a'.repeat(64)}/detection`,
};
const queued: AnalysisState = { id: ID, status: 'queued', result: null };

function makeProvider(overrides: Partial<ScanProvider> = {}): ScanProvider {
  return {
    getFileReport: vi.fn().mockResolvedValue(fileResult),
    submitUrl: vi.fn().mockResolvedValue(queued),
    getAnalysis: vi.fn().mockResolvedValue({
      id: ID,
      status: 'completed',
      result: urlResult,
    } satisfies AnalysisState),
    submitFile: vi.fn().mockResolvedValue({ analysisId: ID }),
    ...overrides,
  };
}

describe('ScanService', () => {
  let now: number;
  let cache: InMemoryCacheStore;

  beforeEach(() => {
    now = 0;
    cache = new InMemoryCacheStore({ now: () => now, maxEntries: 100 });
  });

  function makeService(provider: ScanProvider): ScanService {
    return new ScanService({
      provider,
      cache,
      clock: { nowMs: () => now },
      coalescer: createCoalescer(),
      hashFn: async (bytes) => createHash('sha256').update(bytes).digest('hex'),
    });
  }

  it('serves a valid cached report without calling the provider', async () => {
    await cache.set(cacheKeys.fileReport(HASH), fileResult, 3600);
    const provider = makeProvider();

    await expect(makeService(provider).lookupByHash(HASH)).resolves.toEqual({
      kind: 'found',
      result: fileResult,
    });
    expect(provider.getFileReport).not.toHaveBeenCalled();
  });

  it('keeps a zero-engine cached report distinct from no report found', async () => {
    const zeroEngineReport = { ...fileResult, totalEngines: 0 };
    await cache.set(cacheKeys.fileReport(HASH), zeroEngineReport, 3600);
    const provider = makeProvider();
    await expect(makeService(provider).lookupByHash(HASH)).resolves.toEqual({
      kind: 'found',
      result: zeroEngineReport,
    });
    expect(provider.getFileReport).not.toHaveBeenCalled();
  });

  it('caches a found report under sha256, md5 and sha1 aliases', async () => {
    const md5 = 'c'.repeat(32);
    const sha1 = 'b'.repeat(40);
    const reported: ScanResult = {
      ...fileResult,
      details: {
        kind: 'file',
        name: 'sample.txt',
        size: 12,
        mimeType: 'text/plain',
        sha256: HASH,
        sha1,
        md5,
      },
    };
    const getFileReport = vi.fn().mockResolvedValue(reported);
    const provider = makeProvider({ getFileReport });
    const service = makeService(provider);

    await expect(service.lookupByHash(md5)).resolves.toEqual({ kind: 'found', result: reported });
    await expect(service.lookupByHash(sha1)).resolves.toEqual({ kind: 'found', result: reported });
    await expect(service.lookupByHash(HASH)).resolves.toEqual({ kind: 'found', result: reported });

    expect(getFileReport).toHaveBeenCalledTimes(1);
    expect(getFileReport).toHaveBeenCalledWith(md5);
  });

  it('coalesces concurrent identical lookups into one upstream call', async () => {
    let release: (value: ScanResult) => void = () => undefined;
    const pending = new Promise<ScanResult>((resolve) => {
      release = resolve;
    });
    const getFileReport = vi.fn(() => pending);
    const provider = makeProvider({ getFileReport });
    const service = makeService(provider);

    const calls = [
      service.lookupByHash(HASH),
      service.lookupByHash(HASH),
      service.lookupByHash(HASH),
    ];
    release(fileResult);
    const results = await Promise.all(calls);

    expect(getFileReport).toHaveBeenCalledTimes(1);
    expect(results).toEqual([
      { kind: 'found', result: fileResult },
      { kind: 'found', result: fileResult },
      { kind: 'found', result: fileResult },
    ]);
  });

  it('briefly caches not-found and refetches after expiry', async () => {
    const getFileReport = vi
      .fn()
      .mockRejectedValueOnce(new NotFoundError())
      .mockResolvedValue(fileResult);
    const provider = makeProvider({ getFileReport });
    const service = makeService(provider);

    await expect(service.lookupByHash(HASH)).resolves.toEqual({ kind: 'not_found' });
    await expect(service.lookupByHash(HASH)).resolves.toEqual({ kind: 'not_found' });
    expect(getFileReport).toHaveBeenCalledTimes(1);

    now = 31_000;
    await expect(service.lookupByHash(HASH)).resolves.toEqual({
      kind: 'found',
      result: fileResult,
    });
    expect(getFileReport).toHaveBeenCalledTimes(2);
  });

  it('serves pending polls from cache and polls VT after the interval', async () => {
    const provider = makeProvider();
    const service = makeService(provider);

    await expect(service.submitUrl('  HTTPS://EXAMPLE.COM/#fragment  ')).resolves.toEqual({
      kind: 'queued',
      analysisId: ID,
      pollAfterSeconds: 15,
    });
    expect(provider.submitUrl).toHaveBeenCalledWith(URL);

    await service.getAnalysis(ID);
    await service.getAnalysis(ID);
    expect(provider.getAnalysis).not.toHaveBeenCalled();

    now = 16_000;
    await expect(service.getAnalysis(ID)).resolves.toEqual({
      kind: 'completed',
      result: urlResult,
    });
    expect(provider.getAnalysis).toHaveBeenCalledTimes(1);

    await expect(service.submitUrl(URL)).resolves.toEqual({ kind: 'result', result: urlResult });
    expect(provider.submitUrl).toHaveBeenCalledTimes(1);
  });

  it('reuses a pending normalized URL across concurrent and sequential requests', async () => {
    const provider = makeProvider();
    const service = makeService(provider);
    const outcomes = await Promise.all([
      service.submitUrl('HTTPS://EXAMPLE.COM/#one'),
      service.submitUrl(URL),
    ]);
    expect(outcomes).toEqual([
      { kind: 'queued', analysisId: ID, pollAfterSeconds: 15 },
      { kind: 'queued', analysisId: ID, pollAfterSeconds: 15 },
    ]);
    await service.submitUrl(URL);
    expect(provider.submitUrl).toHaveBeenCalledTimes(1);
  });

  it('retries a URL submission after an upstream failure', async () => {
    const submitUrl = vi.fn().mockRejectedValueOnce(new UpstreamError()).mockResolvedValue(queued);
    const service = makeService(makeProvider({ submitUrl }));
    await expect(service.submitUrl(URL)).rejects.toBeInstanceOf(UpstreamError);
    await expect(service.submitUrl(URL)).resolves.toMatchObject({ kind: 'queued', analysisId: ID });
    expect(submitUrl).toHaveBeenCalledTimes(2);
  });

  it('shares one upstream poll across concurrent viewers', async () => {
    const provider = makeProvider();
    const service = makeService(provider);
    await service.submitUrl(URL);
    now = 16_000;
    const outcomes = await Promise.all([service.getAnalysis(ID), service.getAnalysis(ID)]);
    expect(outcomes).toEqual([
      { kind: 'completed', result: urlResult },
      { kind: 'completed', result: urlResult },
    ]);
    expect(provider.getAnalysis).toHaveBeenCalledTimes(1);
  });

  it('returns remaining poll seconds based on the injected clock', async () => {
    const provider = makeProvider();
    const service = makeService(provider);
    await service.submitUrl(URL);
    now = 5_000;
    await expect(service.getAnalysis(ID)).resolves.toMatchObject({
      kind: 'pending',
      pollAfterSeconds: 10,
    });
  });

  it('caches a completed file analysis under its sha256', async () => {
    const provider = makeProvider({
      getAnalysis: vi.fn().mockResolvedValue({ id: ID, status: 'completed', result: fileResult }),
    });
    const service = makeService(provider);
    await service.submitUrl(URL);
    now = 16_000;

    await service.getAnalysis(ID);
    await expect(service.lookupByHash(HASH)).resolves.toEqual({
      kind: 'found',
      result: fileResult,
    });
    expect(provider.getFileReport).not.toHaveBeenCalled();
  });

  it('ignores a corrupted cache entry and refetches', async () => {
    await cache.set(cacheKeys.fileReport(HASH), { broken: true }, 3600);
    const provider = makeProvider();

    await expect(makeService(provider).lookupByHash(HASH)).resolves.toEqual({
      kind: 'found',
      result: fileResult,
    });
    expect(provider.getFileReport).toHaveBeenCalledTimes(1);
  });

  const errorCases: Array<[string, () => Error]> = [
    ['rate limited', () => new RateLimitedError(5)],
    ['quota exceeded', () => new QuotaExceededError()],
    ['upstream', () => new UpstreamError()],
    ['malformed', () => new MalformedResponseError()],
  ];

  it.each(errorCases)('propagates %s errors unchanged', async (_label, makeError) => {
    const error = makeError();
    const provider = makeProvider({
      getFileReport: vi.fn().mockRejectedValue(error),
      getAnalysis: vi.fn().mockRejectedValue(error),
    });
    const service = makeService(provider);

    await expect(service.lookupByHash(HASH)).rejects.toBe(error);
    await expect(service.getAnalysis(ID)).rejects.toBe(error);
  });

  it('rejects malformed input in the service too', async () => {
    const service = makeService(makeProvider());
    await expect(service.lookupByHash('nope')).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(service.submitUrl('ftp://example.com')).rejects.toMatchObject({
      code: 'invalid_input',
    });
    await expect(service.getAnalysis('bad id')).rejects.toMatchObject({ code: 'invalid_input' });
  });
});
