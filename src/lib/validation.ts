import { LIMITS } from './constants';
import { normalizeScanUrl } from './url';

const SHA256_PATTERN = /^[a-f0-9]{64}$/;

/** Accepts a 64-character hex SHA-256 digest only. */
export function isSha256(value: string): boolean {
  return SHA256_PATTERN.test(value);
}

/** Single URL normalizer; the old duplicate now delegates to it. */
export const normalizeUrl = normalizeScanUrl;

/** URL ids look like `u-<sha256>-<timestamp>`; file ids are base64-like, often ending `=`/`==`. */
const URL_ANALYSIS_ID = /^u-[a-f0-9]{64}-\d{1,12}$/;
const FILE_ANALYSIS_ID = /^[A-Za-z0-9+/_.-]{8,254}={0,2}$/;

export function isAnalysisId(value: string): boolean {
  return (
    value.length >= 8 &&
    value.length <= LIMITS.maxAnalysisIdLength &&
    (URL_ANALYSIS_ID.test(value) || FILE_ANALYSIS_ID.test(value))
  );
}

/** File sizes must be positive, safe integers within the supported upload cap. */
export function isValidFileSize(sizeBytes: number): boolean {
  return Number.isSafeInteger(sizeBytes) && sizeBytes > 0 && sizeBytes <= LIMITS.maxFileBytes;
}
