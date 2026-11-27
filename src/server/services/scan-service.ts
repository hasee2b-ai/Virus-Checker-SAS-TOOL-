import 'server-only';
import { CACHE_TTL_SECONDS, MIN_POLL_INTERVAL_SECONDS } from '@/lib/constants';
import { readValidated } from '@/lib/cache-read';
import type { Coalescer } from '@/lib/coalesce';
import { normalizeScanUrl } from '@/lib/url';
import {
  isAnalysisState,
  isNonEmptyString,
  isNonNegativeInteger,
  isScanResult,
  isTrue,
} from '@/lib/type-guards';
import { isAnalysisId, isSha256 } from '@/lib/validation';
import type { AnalysisStatus, ScanResult } from '@/types';
import type { CacheStore } from '@/server/cache/cache-store';
import type { ScanProvider } from '@/server/clients/scan-provider';
import { InvalidInputError, NotFoundError } from '@/server/errors';
import type { Clock } from './clock';

export const cacheKeys = {
  fileReport: (sha256: string): string => `file:report:${sha256}`,
  fileNotFound: (sha256: string): string => `file:miss:${sha256}`,
  fileLookup: (sha256: string): string => `file:lookup:${sha256}`,
  urlResult: (url: string): string => `url:result:${url}`,
  urlSubmit: (url: string): string => `url:submit:${url}`,
  analysisUrl: (id: string): string => `analysis:url:${id}`,
  analysisPending: (id: string): string => `analysis:pending:${id}`,
  analysisPendingAt: (id: string): string => `analysis:pending-at:${id}`,
  analysisResult: (id: string): string => `analysis:result:${id}`,
  analysisPoll: (id: string): string => `analysis:poll:${id}`,
} as const;

export type LookupFileOutcome =
  { readonly kind: 'found'; readonly result: ScanResult } | { readonly kind: 'not_found' };

export type SubmitUrlOutcome =
  | { readonly kind: 'result'; readonly result: ScanResult }
  | { readonly kind: 'queued'; readonly analysisId: string; readonly pollAfterSeconds: number };

export type GetAnalysisOutcome =
  | {
      readonly kind: 'pending';
      readonly status: AnalysisStatus;
      readonly pollAfterSeconds: number;
    }
  | { readonly kind: 'completed'; readonly result: ScanResult };

export interface ScanServiceDependencies {
  readonly provider: ScanProvider;
  readonly cache: CacheStore;
  readonly clock: Clock;
  readonly coalescer: Coalescer;
}

/** Use cases. No HTTP, no concrete clients, no raw provider JSON. */
export class ScanService {
  private readonly provider: ScanProvider;
  private readonly cache: CacheStore;
  private readonly clock: Clock;
  private readonly coalescer: Coalescer;

  constructor(dependencies: ScanServiceDependencies) {
    this.provider = dependencies.provider;
    this.cache = dependencies.cache;
    this.clock = dependencies.clock;
    this.coalescer = dependencies.coalescer;
  }

  async lookupFile(rawSha256: string): Promise<LookupFileOutcome> {
    const sha256 = rawSha256.trim().toLowerCase();
    if (!isSha256(sha256)) {
      throw new InvalidInputError();
    }

    const cached = await readValidated(this.cache, cacheKeys.fileReport(sha256), isScanResult);
    if (cached) {
      return { kind: 'found', result: cached };
    }
    const missed = await readValidated(this.cache, cacheKeys.fileNotFound(sha256), isTrue);
    if (missed) {
      return { kind: 'not_found' };
    }

    return this.coalescer(cacheKeys.fileLookup(sha256), async (): Promise<LookupFileOutcome> => {
      try {
        const result = await this.provider.getFileReport(sha256);
        await this.cache.set(cacheKeys.fileReport(sha256), result, CACHE_TTL_SECONDS.fileReport);
        return { kind: 'found', result };
      } catch (error: unknown) {
        if (error instanceof NotFoundError) {
          await this.cache.set(cacheKeys.fileNotFound(sha256), true, CACHE_TTL_SECONDS.notFound);
          return { kind: 'not_found' };
        }
        throw error;
      }
    });
  }

  async submitUrl(rawUrl: string): Promise<SubmitUrlOutcome> {
    const url = normalizeScanUrl(rawUrl);
    if (!url) {
      throw new InvalidInputError();
    }

    const cached = await readValidated(this.cache, cacheKeys.urlResult(url), isScanResult);
    if (cached) {
      return { kind: 'result', result: cached };
    }

    return this.coalescer(cacheKeys.urlSubmit(url), async (): Promise<SubmitUrlOutcome> => {
      const analysis = await this.provider.submitUrl(url);
      await this.cache.set(
        cacheKeys.analysisUrl(analysis.id),
        url,
        CACHE_TTL_SECONDS.analysisResult,
      );
      await this.cache.set(
        cacheKeys.analysisPending(analysis.id),
        analysis,
        CACHE_TTL_SECONDS.analysisPending,
      );
      await this.cache.set(
        cacheKeys.analysisPendingAt(analysis.id),
        this.clock.nowMs(),
        CACHE_TTL_SECONDS.analysisPending,
      );
      return {
        kind: 'queued',
        analysisId: analysis.id,
        pollAfterSeconds: MIN_POLL_INTERVAL_SECONDS,
      };
    });
  }

  async getAnalysis(rawId: string): Promise<GetAnalysisOutcome> {
    const id = rawId.trim();
    if (!isAnalysisId(id)) {
      throw new InvalidInputError();
    }

    const completed = await readValidated(this.cache, cacheKeys.analysisResult(id), isScanResult);
    if (completed) {
      return { kind: 'completed', result: completed };
    }

    const pending = await readValidated(this.cache, cacheKeys.analysisPending(id), isAnalysisState);
    if (pending && pending.status !== 'completed') {
      return {
        kind: 'pending',
        status: pending.status,
        pollAfterSeconds: await this.remainingPollSeconds(id),
      };
    }

    return this.coalescer(cacheKeys.analysisPoll(id), async (): Promise<GetAnalysisOutcome> => {
      const url = await readValidated(this.cache, cacheKeys.analysisUrl(id), isNonEmptyString);
      const fresh = await this.provider.getAnalysis(id, url);

      if (fresh.status === 'completed' && fresh.result) {
        await this.storeCompleted(id, fresh.result);
        return { kind: 'completed', result: fresh.result };
      }

      await this.cache.set(cacheKeys.analysisPending(id), fresh, CACHE_TTL_SECONDS.analysisPending);
      await this.cache.set(
        cacheKeys.analysisPendingAt(id),
        this.clock.nowMs(),
        CACHE_TTL_SECONDS.analysisPending,
      );
      return {
        kind: 'pending',
        status: fresh.status,
        pollAfterSeconds: MIN_POLL_INTERVAL_SECONDS,
      };
    });
  }

  private async remainingPollSeconds(id: string): Promise<number> {
    const pendingAt = await readValidated(
      this.cache,
      cacheKeys.analysisPendingAt(id),
      isNonNegativeInteger,
    );
    if (pendingAt === undefined) {
      return MIN_POLL_INTERVAL_SECONDS;
    }
    const remainingMs = pendingAt + MIN_POLL_INTERVAL_SECONDS * 1000 - this.clock.nowMs();
    return Math.max(1, Math.ceil(remainingMs / 1000));
  }

  private async storeCompleted(id: string, result: ScanResult): Promise<void> {
    await this.cache.set(cacheKeys.analysisResult(id), result, CACHE_TTL_SECONDS.analysisResult);
    await this.cache.delete(cacheKeys.analysisPending(id));
    await this.cache.delete(cacheKeys.analysisPendingAt(id));

    const details = result.details;
    if (details.kind === 'file' && isSha256(details.sha256)) {
      await this.cache.set(
        cacheKeys.fileReport(details.sha256),
        result,
        CACHE_TTL_SECONDS.fileReport,
      );
    }
    if (details.kind === 'url') {
      const normalized = details.url ? normalizeScanUrl(details.url) : null;
      if (normalized) {
        await this.cache.set(cacheKeys.urlResult(normalized), result, CACHE_TTL_SECONDS.urlReport);
      }
    }
  }
}
