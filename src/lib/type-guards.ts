import type {
  AnalysisCompletedResponse,
  AnalysisPendingResponse,
  AnalysisState,
  AnalysisStatus,
  ApiErrorBody,
  ApiErrorCode,
  EngineCategory,
  EngineResult,
  FileAnalysisContext,
  FileDetails,
  FileLookupResponse,
  ScanResult,
  UrlDetails,
  UploadQueuedResponse,
  UrlQueuedResponse,
  UrlResultResponse,
  Verdict,
} from '@/types';
import { API_ERROR_CODES, ENGINE_CATEGORIES } from './constants';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

export function isTrue(value: unknown): value is true {
  return value === true;
}

export function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

export function isEngineCategory(value: unknown): value is EngineCategory {
  return typeof value === 'string' && (ENGINE_CATEGORIES as readonly string[]).includes(value);
}

export function isVerdict(value: unknown): value is Verdict {
  return value === 'clean' || value === 'suspicious' || value === 'malicious';
}

export function isAnalysisStatus(value: unknown): value is AnalysisStatus {
  return value === 'queued' || value === 'in-progress' || value === 'completed';
}

export function isEngineResult(value: unknown): value is EngineResult {
  return (
    isRecord(value) &&
    typeof value.engine === 'string' &&
    isEngineCategory(value.category) &&
    isNullableString(value.result)
  );
}

export function isFileDetails(value: unknown): value is FileDetails {
  return (
    isRecord(value) &&
    value.kind === 'file' &&
    typeof value.name === 'string' &&
    isNonNegativeInteger(value.size) &&
    typeof value.mimeType === 'string' &&
    isSha256Value(value.sha256) &&
    (value.sha1 === null ||
      (typeof value.sha1 === 'string' && /^[a-f0-9]{40}$/.test(value.sha1))) &&
    (value.md5 === null || (typeof value.md5 === 'string' && /^[a-f0-9]{32}$/.test(value.md5)))
  );
}

export function isUrlDetails(value: unknown): value is UrlDetails {
  return (
    isRecord(value) &&
    value.kind === 'url' &&
    isNullableString(value.url) &&
    isNullableString(value.finalUrl)
  );
}

export function isScanResult(value: unknown): value is ScanResult {
  return (
    isRecord(value) &&
    typeof value.analysisId === 'string' &&
    isVerdict(value.verdict) &&
    isNonNegativeInteger(value.detections) &&
    isNonNegativeInteger(value.suspiciousCount) &&
    isNonNegativeInteger(value.totalEngines) &&
    Array.isArray(value.engines) &&
    value.engines.every(isEngineResult) &&
    (isFileDetails(value.details) || isUrlDetails(value.details)) &&
    (value.permalink === null ||
      (typeof value.permalink === 'string' &&
        /^https:\/\/www\.virustotal\.com\/gui\/(file|url)\/[a-f0-9]{64}\/detection$/.test(
          value.permalink,
        )))
  );
}

export function isAnalysisState(value: unknown): value is AnalysisState {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    isAnalysisStatus(value.status) &&
    (value.result === null || isScanResult(value.result))
  );
}

export function isFileAnalysisContext(value: unknown): value is FileAnalysisContext {
  return isRecord(value) && value.kind === 'file' && isSha256Value(value.sha256);
}

function isSha256Value(value: unknown): boolean {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

export function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return typeof value === 'string' && (API_ERROR_CODES as readonly string[]).includes(value);
}

export function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (!isRecord(value) || !isRecord(value.error)) {
    return false;
  }
  const error = value.error;
  return (
    isApiErrorCode(error.code) &&
    typeof error.message === 'string' &&
    (error.retryAfterSeconds === undefined || isNonNegativeInteger(error.retryAfterSeconds))
  );
}

export function isFileLookupResponse(value: unknown): value is FileLookupResponse {
  return isRecord(value) && value.kind === 'found' && isScanResult(value.result);
}

export function isUrlResultResponse(value: unknown): value is UrlResultResponse {
  return isRecord(value) && value.kind === 'result' && isScanResult(value.result);
}

export function isUrlQueuedResponse(value: unknown): value is UrlQueuedResponse {
  return (
    isRecord(value) &&
    value.kind === 'queued' &&
    isNonEmptyString(value.analysisId) &&
    isPositiveNumber(value.pollAfterSeconds)
  );
}

export function isUploadQueuedResponse(value: unknown): value is UploadQueuedResponse {
  return (
    isRecord(value) &&
    value.kind === 'queued' &&
    isNonEmptyString(value.analysisId) &&
    isPositiveNumber(value.pollAfterSeconds) &&
    isSha256Value(value.sha256)
  );
}

export function isAnalysisPendingResponse(value: unknown): value is AnalysisPendingResponse {
  return (
    isRecord(value) &&
    value.kind === 'pending' &&
    isAnalysisStatus(value.status) &&
    isPositiveNumber(value.pollAfterSeconds)
  );
}

export function isAnalysisCompletedResponse(value: unknown): value is AnalysisCompletedResponse {
  return isRecord(value) && value.kind === 'completed' && isScanResult(value.result);
}
