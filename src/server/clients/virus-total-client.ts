import 'server-only';
import type {
  AnalysisState,
  AnalysisStatus,
  EngineResult,
  FileDetails,
  ScanResult,
  UploadTicket,
  UrlDetails,
} from '@/types';
import { VT_REPORT_BASE_URL, VT_URL_REPORT_BASE_URL } from '@/lib/constants';
import {
  isAnalysisStatus,
  isEngineCategory,
  isNonNegativeInteger,
  isRecord,
} from '@/lib/type-guards';
import {
  AuthenticationError,
  InvalidInputError,
  MalformedResponseError,
  NotFoundError,
  QuotaExceededError,
  RateLimitedError,
  UpstreamError,
} from '@/server/errors';
import type { ScanProvider } from './scan-provider';
import { countTotalEngines, deriveVerdict, type ScanStats } from './verdict';

/** Structural fetch contract so the API key is the only injected secret. */
export interface FetchInit {
  readonly method: 'GET' | 'POST';
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal: AbortSignal;
}

export interface FetchResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

export type FetchLike = (url: string, init: FetchInit) => Promise<FetchResponse>;

export interface VirusTotalClientOptions {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly fetchFn: FetchLike;
  readonly timeoutMs: number;
  readonly hashFn: (value: string) => Promise<string>;
}

function readRecord(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

function requireRecord(value: unknown, fieldPath: string): Record<string, unknown> {
  const record = readRecord(value);
  if (!record) {
    throw new MalformedResponseError(fieldPath);
  }
  return record;
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function readStats(value: unknown): ScanStats | undefined {
  const record = readRecord(value);
  if (!record) {
    return undefined;
  }
  const harmless = isNonNegativeInteger(record.harmless) ? record.harmless : undefined;
  const malicious = isNonNegativeInteger(record.malicious) ? record.malicious : undefined;
  const suspicious = isNonNegativeInteger(record.suspicious) ? record.suspicious : undefined;
  const undetected = isNonNegativeInteger(record.undetected) ? record.undetected : undefined;
  if (
    harmless === undefined ||
    malicious === undefined ||
    suspicious === undefined ||
    undetected === undefined
  ) {
    return undefined;
  }
  return { harmless, malicious, suspicious, undetected };
}

function readEngines(value: unknown): EngineResult[] {
  const record = readRecord(value);
  if (!record) {
    return [];
  }
  return Object.entries(record)
    .sort(([left], [right]) => left.localeCompare(right))
    .flatMap(([key, raw]) => {
      const engine = readRecord(raw);
      if (!engine) {
        return [];
      }
      const category = engine.category;
      if (!isEngineCategory(category)) {
        return [];
      }
      const result = readString(engine.result) ?? null;
      return [{ engine: readString(engine.engine_name) ?? key, category, result }];
    });
}

/**
 * VT documents URL analysis IDs as `u-<sha256 of canonicalized URL>-<timestamp>`.
 * The hash gives a correct report link even on a cold instance with no URL context.
 */
export function urlReportPermalink(analysisId: string): string | null {
  const match = /^u-([a-fA-F0-9]{64})-\d+$/.exec(analysisId);
  const hash = match?.[1];
  return hash ? `${VT_URL_REPORT_BASE_URL}/${hash.toLowerCase()}/detection` : null;
}

/**
 * The only code that knows VirusTotal's HTTP API. Raw JSON is parsed as
 * `unknown` and mapped to domain types before leaving this layer.
 */
export class VirusTotalClient implements ScanProvider {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchFn: FetchLike;
  private readonly timeoutMs: number;
  private readonly hashFn: (value: string) => Promise<string>;

  constructor(options: VirusTotalClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.apiKey = options.apiKey;
    this.fetchFn = options.fetchFn;
    this.timeoutMs = options.timeoutMs;
    this.hashFn = options.hashFn;
  }

  async getFileReport(sha256: string): Promise<ScanResult> {
    const raw = await this.requestJson(`/files/${encodeURIComponent(sha256)}`, 'GET');
    return this.mapFileReport(raw, sha256);
  }

  async submitUrl(url: string): Promise<AnalysisState> {
    const raw = await this.requestJson('/urls', 'POST', `url=${encodeURIComponent(url)}`);
    const data = requireRecord(readRecord(raw)?.data, 'data');
    const id = readString(data.id);
    if (!id) {
      throw new MalformedResponseError('data.id');
    }
    return { id, status: 'queued', result: null };
  }

  async getAnalysis(id: string, submittedUrl?: string): Promise<AnalysisState> {
    const raw = await this.requestJson(`/analyses/${encodeURIComponent(id)}`, 'GET');
    return this.mapAnalysis(raw, id, submittedUrl);
  }

  async getUploadUrl(): Promise<UploadTicket> {
    const raw = await this.requestJson('/files/upload_url', 'GET');
    const data = readRecord(raw)?.data;
    const uploadUrl = readString(data);
    if (!uploadUrl || !/^https?:\/\//.test(uploadUrl)) {
      throw new MalformedResponseError('data');
    }
    return { uploadUrl };
  }

  private async requestJson(path: string, method: 'GET' | 'POST', body?: string): Promise<unknown> {
    let response: FetchResponse;
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, {
        method,
        headers: {
          accept: 'application/json',
          'x-apikey': this.apiKey,
          ...(method === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        },
        ...(body === undefined ? {} : { body }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new UpstreamError();
    }

    if (!response.ok) {
      await this.throwHttpError(response);
    }

    try {
      return await response.json();
    } catch {
      throw new MalformedResponseError('response.body');
    }
  }

  private async throwHttpError(response: FetchResponse): Promise<never> {
    if (response.status === 404) {
      throw new NotFoundError();
    }
    if (response.status === 400) {
      throw new InvalidInputError(response.status);
    }
    if (response.status === 401 || response.status === 403) {
      throw new AuthenticationError(response.status);
    }
    if (response.status === 429) {
      const code = await this.readProviderErrorCode(response);
      if (code === 'QuotaExceededError') {
        throw new QuotaExceededError();
      }
      throw new RateLimitedError(undefined, response.status);
    }
    throw new UpstreamError(response.status);
  }

  /** Reads only the VT error code; never keeps or forwards the response body. */
  private async readProviderErrorCode(response: FetchResponse): Promise<string | undefined> {
    try {
      const body: unknown = await response.json();
      const error = readRecord(readRecord(body)?.error);
      const code = error?.code;
      return typeof code === 'string' ? code : undefined;
    } catch {
      return undefined;
    }
  }

  private mapFileReport(raw: unknown, sha256: string): ScanResult {
    const data = requireRecord(readRecord(raw)?.data, 'data');
    const attributes = requireRecord(data.attributes, 'data.attributes');
    const stats = readStats(attributes['last_analysis_stats']);
    if (!stats) {
      throw new MalformedResponseError('data.attributes.last_analysis_stats');
    }
    const verdict = deriveVerdict('completed', stats);
    if (verdict === 'pending') {
      throw new MalformedResponseError('data.attributes.last_analysis_stats');
    }

    const name = readString(attributes['meaningful_name']) ?? readString(attributes.name) ?? sha256;
    const size = isNonNegativeInteger(attributes.size) ? attributes.size : 0;
    const mimeType =
      readString(attributes['type_description']) ?? readString(attributes.type_tag) ?? 'unknown';
    const details: FileDetails = {
      kind: 'file',
      name,
      size,
      mimeType,
      sha256,
      sha1: readString(attributes.sha1) ?? null,
      md5: readString(attributes.md5) ?? null,
    };

    return {
      analysisId: sha256,
      verdict,
      detections: stats.malicious,
      suspiciousCount: stats.suspicious,
      totalEngines: countTotalEngines(stats),
      engines: readEngines(attributes['last_analysis_results']),
      details,
      permalink: `${VT_REPORT_BASE_URL}/${encodeURIComponent(sha256)}/detection`,
    };
  }

  private async mapAnalysis(
    raw: unknown,
    id: string,
    submittedUrl?: string,
  ): Promise<AnalysisState> {
    const data = requireRecord(readRecord(raw)?.data, 'data');
    const attributes = requireRecord(data.attributes, 'data.attributes');
    const statusValue = attributes.status;
    if (!isAnalysisStatus(statusValue)) {
      throw new MalformedResponseError('data.attributes.status');
    }
    const status: AnalysisStatus = statusValue;
    const analysisId = readString(data.id) ?? id;

    if (status !== 'completed') {
      return { id: analysisId, status, result: null };
    }

    const stats = readStats(attributes.stats);
    if (!stats) {
      throw new MalformedResponseError('data.attributes.stats');
    }
    const verdict = deriveVerdict(status, stats);
    if (verdict === 'pending') {
      throw new MalformedResponseError('data.attributes.stats');
    }

    const url = submittedUrl ?? readString(attributes.url) ?? null;
    const details: UrlDetails = {
      kind: 'url',
      url,
      finalUrl:
        readString(attributes['last_final_url']) ?? readString(attributes['final_url']) ?? null,
    };
    const permalink =
      urlReportPermalink(analysisId) ??
      (url ? `${VT_URL_REPORT_BASE_URL}/${await this.hashFn(url)}/detection` : null);

    return {
      id: analysisId,
      status,
      result: {
        analysisId,
        verdict,
        detections: stats.malicious,
        suspiciousCount: stats.suspicious,
        totalEngines: countTotalEngines(stats),
        engines: readEngines(attributes.results),
        details,
        permalink,
      },
    };
  }
}
