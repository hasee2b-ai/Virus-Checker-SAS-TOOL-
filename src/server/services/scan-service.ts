import 'server-only';
import {
  CACHE_TTL_SECONDS,
  MIN_POLL_INTERVAL_SECONDS,
  UPLOAD_DEDUPE_TTL_SECONDS,
  UPLOAD_MAX_BYTES,
  VT_REPORT_BASE_URL,
} from '@/lib/constants';
import { readValidated } from '@/lib/cache-read';
import type { Coalescer } from '@/lib/coalesce';
import { sanitizeFileName } from '@/lib/file-name';
import { normalizeScanUrl } from '@/lib/url';
import {
  isAnalysisState,
  isFileAnalysisContext,
  isNonEmptyString,
  isNonNegativeInteger,
  isScanResult,
  isTrue,
} from '@/lib/type-guards';
import { isHashQuery } from '@/lib/scan-query';
import { isAnalysisId, isSha256 } from '@/lib/validation';
import type { AnalysisStatus, FileAnalysisContext, ScanResult } from '@/types';
import type { CacheStore } from '@/server/cache/cache-store';
import type { ScanProvider } from '@/server/clients/scan-provider';
import { FileTooLargeError, InvalidInputError, NotFoundError } from '@/server/errors';
import type { Clock } from './clock';

export const cacheKeys = {
  fileReport: (sha256: string): string => `file:report:${sha256}`,
  fileNotFound: (sha256: string): string => `file:miss:${sha256}`,
  fileLookup: (sha256: string): string => `file:lookup:${sha256}`,
  fileUpload: (sha256: string): string => `file:upload:${sha256}`,
  fileContext: (id: string): string => `analysis:file-context:${id}`,
  urlResult: (url: string): string => `url:result:${url}`,
  urlPending: (url: string): string => `url:pending:${url}`,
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

export type SubmitFileOutcome = {
  readonly kind: 'queued';
  readonly analysisId: string;
  readonly pollAfterSeconds: number;
  readonly sha256: string;
};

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
  readonly hashFn: (bytes: Uint8Array) => Promise<string>;
}

/** Use cases. No HTTP, no concrete clients, no raw provider JSON. */
export class ScanService {
  private readonly provider: ScanProvider;
  private readonly cache: CacheStore;
  private readonly clock: Clock;
  private readonly coalescer: Coalescer;
  private readonly hashFn: (bytes: Uint8Array) => Promise<string>;

  constructor(dependencies: ScanServiceDependencies) {
    this.provider = dependencies.provider;
    this.cache = dependencies.cache;
    this.clock = dependencies.clock;
    this.coalescer = dependencies.coalescer;
    this.hashFn = dependencies.hashFn;
  }

  async lookupByHash(rawHash: string): Promise<LookupFileOutcome> {
    const hash = rawHash.trim().toLowerCase();
    if (!isHashQuery(hash)) {
      throw new InvalidInputError();
    }

    const cached = await readValidated(this.cache, cacheKeys.fileReport(hash), isScanResult);
    if (cached) {
      return { kind: 'found', result: cached };
    }
    const missed = await readValidated(this.cache, cacheKeys.fileNotFound(hash), isTrue);
    if (missed) {
      return { kind: 'not_found' };
    }

    return this.coalescer(cacheKeys.fileLookup(hash), async (): Promise<LookupFileOutcome> => {
      try {
        const result = await this.provider.getFileReport(hash);
        await this.cacheReport(hash, result);
        return { kind: 'found', result };
      } catch (error: unknown) {
        if (error instanceof NotFoundError) {
          await this.cache.set(cacheKeys.fileNotFound(hash), true, CACHE_TTL_SECONDS.notFound);
          return { kind: 'not_found' };
        }
        throw error;
      }
    });
  }

  async submitFile(rawFileName: string, bytes: Uint8Array): Promise<SubmitFileOutcome> {
    if (bytes.byteLength === 0) {
      throw new InvalidInputError();
    }
    if (bytes.byteLength > UPLOAD_MAX_BYTES) {
      throw new FileTooLargeError();
    }

    // The hash is computed here from the received bytes; client hashes are never trusted.
    const sha256 = await this.hashFn(bytes);
    if (!isSha256(sha256)) {
      throw new InvalidInputError();
    }

    const known = await readValidated(this.cache, cacheKeys.fileUpload(sha256), isNonEmptyString);
    if (known) {
      return {
        kind: 'queued',
        analysisId: known,
        pollAfterSeconds: MIN_POLL_INTERVAL_SECONDS,
        sha256,
      };
    }

    const fileName = sanitizeFileName(rawFileName);
    return this.coalescer(cacheKeys.fileUpload(sha256), async (): Promise<SubmitFileOutcome> => {
      const { analysisId } = await this.provider.submitFile({ fileName, bytes });
      const context: FileAnalysisContext = { kind: 'file', sha256 };
      await this.cache.set(cacheKeys.fileUpload(sha256), analysisId, UPLOAD_DEDUPE_TTL_SECONDS);
      await this.cache.set(
        cacheKeys.fileContext(analysisId),
        context,
        CACHE_TTL_SECONDS.analysisResult,
      );
      await this.cache.set(
        cacheKeys.analysisPending(analysisId),
        { id: analysisId, status: 'queued', result: null },
        CACHE_TTL_SECONDS.analysisPending,
      );
      await this.cache.set(
        cacheKeys.analysisPendingAt(analysisId),
        this.clock.nowMs(),
        CACHE_TTL_SECONDS.analysisPending,
      );
      return {
        kind: 'queued',
        analysisId,
        pollAfterSeconds: MIN_POLL_INTERVAL_SECONDS,
        sha256,
      };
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
      const existing = await readValidated(this.cache, cacheKeys.urlPending(url), isNonEmptyString);
      if (existing)
        return {
          kind: 'queued',
          analysisId: existing,
          pollAfterSeconds: await this.remainingPollSeconds(existing),
        };
      const analysis = await this.provider.submitUrl(url);
      await this.cache.set(
        cacheKeys.urlPending(url),
        analysis.id,
        CACHE_TTL_SECONDS.analysisResult,
      );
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
      const fileContext = await readValidated(
        this.cache,
        cacheKeys.fileContext(id),
        isFileAnalysisContext,
      );
      const fresh = await this.provider.getAnalysis(id, url);

      if (fresh.status === 'completed' && fresh.result) {
        const result = fileContext
          ? this.applyFileContext(fresh.result, fileContext)
          : fresh.result;
        await this.storeCompleted(id, result);
        return { kind: 'completed', result };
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

  /** Caches under the requested hash and every valid hash the report exposes. */
  private async cacheReport(requestedHash: string, result: ScanResult): Promise<void> {
    const aliases = [requestedHash];
    if (result.details.kind === 'file') {
      aliases.push(result.details.sha256);
      if (result.details.sha1) {
        aliases.push(result.details.sha1);
      }
      if (result.details.md5) {
        aliases.push(result.details.md5);
      }
    }
    for (const hash of new Set(aliases)) {
      if (isHashQuery(hash)) {
        await this.cache.set(cacheKeys.fileReport(hash), result, CACHE_TTL_SECONDS.fileReport);
      }
    }
  }

  /** Fills in file details/permalink from cached context when VT omits meta.file_info. */
  private applyFileContext(result: ScanResult, context: FileAnalysisContext): ScanResult {
    if (result.details.kind === 'file') {
      return result;
    }
    return {
      ...result,
      details: {
        kind: 'file',
        name: 'file',
        size: 0,
        mimeType: 'unknown',
        sha256: context.sha256,
        sha1: null,
        md5: null,
      },
      permalink: `${VT_REPORT_BASE_URL}/${context.sha256}/detection`,
    };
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
