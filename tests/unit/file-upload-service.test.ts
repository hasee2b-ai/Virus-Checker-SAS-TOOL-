import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCoalescer } from '@/lib/coalesce';
import { UPLOAD_DEDUPE_TTL_SECONDS, UPLOAD_MAX_BYTES } from '@/lib/constants';
import type { AnalysisState, ScanResult } from '@/types';
import { InMemoryCacheStore } from '@/server/cache/in-memory-cache-store';
import type { ScanProvider } from '@/server/clients/scan-provider';
import { FileTooLargeError, InvalidInputError } from '@/server/errors';
import { cacheKeys, ScanService } from '@/server/services/scan-service';

const ID = 'file-analysis-1';
const BYTES = new TextEncoder().encode('clearscan file upload test');
const SHA = createHash('sha256').update(BYTES).digest('hex');

function makeResult(): ScanResult {
  return {
    analysisId: ID,
    verdict: 'clean',
    detections: 0,
    suspiciousCount: 0,
    totalEngines: 2,
    engines: [],
    details: { kind: 'url', url: null, finalUrl: null },
    permalink: null,
  };
}

function makeProvider(): ScanProvider {
  return {
    getFileReport: vi.fn(),
    submitUrl: vi.fn(),
    getAnalysis: vi.fn().mockResolvedValue({
      id: ID,
      status: 'completed',
      result: makeResult(),
    } satisfies AnalysisState),
    submitFile: vi.fn().mockResolvedValue({ analysisId: ID }),
  };
}

describe('ScanService.submitFile', () => {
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

  it('computes the hash from received bytes and forwards a sanitized name', async () => {
    const provider = makeProvider();
    const outcome = await makeService(provider).submitFile('C:\\Users\\me\\sample.txt', BYTES);

    expect(outcome).toEqual({ kind: 'queued', analysisId: ID, pollAfterSeconds: 15, sha256: SHA });
    expect(provider.submitFile).toHaveBeenCalledWith({ fileName: 'sample.txt', bytes: BYTES });
  });

  it('rejects empty and oversized files before any provider call', async () => {
    const provider = makeProvider();
    const service = makeService(provider);

    await expect(service.submitFile('empty.txt', new Uint8Array(0))).rejects.toBeInstanceOf(
      InvalidInputError,
    );
    await expect(
      service.submitFile('big.bin', new Uint8Array(UPLOAD_MAX_BYTES + 1)),
    ).rejects.toBeInstanceOf(FileTooLargeError);
    expect(provider.submitFile).not.toHaveBeenCalled();
  });

  it('coalesces concurrent identical uploads into one provider call', async () => {
    let release: (value: { analysisId: string }) => void = () => undefined;
    const pending = new Promise<{ analysisId: string }>((resolve) => {
      release = resolve;
    });
    const provider = makeProvider();
    provider.submitFile = vi.fn(() => pending);
    const service = makeService(provider);

    const calls = [service.submitFile('a.txt', BYTES), service.submitFile('a.txt', BYTES)];
    release({ analysisId: ID });
    const results = await Promise.all(calls);

    expect(provider.submitFile).toHaveBeenCalledTimes(1);
    expect(results).toEqual([
      { kind: 'queued', analysisId: ID, pollAfterSeconds: 15, sha256: SHA },
      { kind: 'queued', analysisId: ID, pollAfterSeconds: 15, sha256: SHA },
    ]);
  });

  it('reuses the analysis id within the TTL and uploads again after it', async () => {
    const provider = makeProvider();
    const service = makeService(provider);

    await service.submitFile('a.txt', BYTES);
    await expect(service.submitFile('a.txt', BYTES)).resolves.toMatchObject({
      analysisId: ID,
      sha256: SHA,
    });
    expect(provider.submitFile).toHaveBeenCalledTimes(1);

    now = (UPLOAD_DEDUPE_TTL_SECONDS + 1) * 1000;
    await service.submitFile('a.txt', BYTES);
    expect(provider.submitFile).toHaveBeenCalledTimes(2);
  });

  it('attaches the cached file permalink when the analysis has no meta.file_info', async () => {
    const provider = makeProvider();
    const service = makeService(provider);
    await service.submitFile('sample.txt', BYTES);
    now = 16_000;

    const outcome = await service.getAnalysis(ID);
    expect(outcome.kind).toBe('completed');
    if (outcome.kind !== 'completed') {
      throw new Error('Expected completion');
    }
    expect(outcome.result.details).toMatchObject({ kind: 'file', sha256: SHA });
    expect(outcome.result.permalink).toBe(`https://www.virustotal.com/gui/file/${SHA}/detection`);
  });

  it('never caches the bytes themselves', async () => {
    const provider = makeProvider();
    const service = makeService(provider);
    await service.submitFile('a.txt', BYTES);

    const raw = await cache.get(cacheKeys.fileUpload(SHA));
    expect(raw).toBe(ID);
    expect(await cache.get(cacheKeys.fileContext(ID))).toEqual({ kind: 'file', sha256: SHA });
  });
});
