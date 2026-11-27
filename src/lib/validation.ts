import { LIMITS } from './constants';

const SHA256_PATTERN = /^[a-f0-9]{64}$/;

/** Accepts a 64-character hex SHA-256 digest only. */
export function isSha256(value: string): boolean {
  return SHA256_PATTERN.test(value);
}

/** Returns a canonical http(s) URL, or null for anything else. */
export function normalizeUrl(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > LIMITS.maxUrlLength) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.username !== '' || parsed.password !== '') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/** Documented VT analysis IDs are base64-like; allow a generous fixed upper bound. */
export function isAnalysisId(value: string): boolean {
  return (
    value.length >= 8 &&
    value.length <= LIMITS.maxAnalysisIdLength &&
    /^[A-Za-z0-9_=+/-]+$/.test(value)
  );
}

/** File sizes must be positive, safe integers within the supported upload cap. */
export function isValidFileSize(sizeBytes: number): boolean {
  return Number.isSafeInteger(sizeBytes) && sizeBytes > 0 && sizeBytes <= LIMITS.maxFileBytes;
}
