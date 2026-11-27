import type {
  AnalysisState,
  AnalysisStatus,
  EngineCategory,
  EngineResult,
  FileDetails,
  ScanResult,
  UploadTicket,
  UrlDetails,
  Verdict,
} from '@/types';
import { ENGINE_CATEGORIES } from './constants';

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
    typeof value.sha256 === 'string' &&
    isNullableString(value.sha1) &&
    isNullableString(value.md5)
  );
}

export function isUrlDetails(value: unknown): value is UrlDetails {
  return (
    isRecord(value) &&
    value.kind === 'url' &&
    typeof value.url === 'string' &&
    isNullableString(value.finalUrl)
  );
}

export function isScanResult(value: unknown): value is ScanResult {
  return (
    isRecord(value) &&
    typeof value.analysisId === 'string' &&
    isVerdict(value.verdict) &&
    isNonNegativeInteger(value.detections) &&
    isNonNegativeInteger(value.totalEngines) &&
    Array.isArray(value.engines) &&
    value.engines.every(isEngineResult) &&
    (isFileDetails(value.details) || isUrlDetails(value.details)) &&
    typeof value.permalink === 'string'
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

export function isUploadTicket(value: unknown): value is UploadTicket {
  return isRecord(value) && typeof value.uploadUrl === 'string' && value.uploadUrl.length > 0;
}
