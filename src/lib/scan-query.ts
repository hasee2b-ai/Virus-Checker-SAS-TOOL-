import { LIMITS } from './constants';
import { isPublicHttpUrl, normalizeScanUrl } from './url';

export type HashAlgorithm = 'md5' | 'sha1' | 'sha256';

export type ScanQuery =
  | { readonly kind: 'url'; readonly url: string }
  | { readonly kind: 'hash'; readonly hash: string; readonly algorithm: HashAlgorithm }
  | { readonly kind: 'invalid'; readonly reason: 'empty' | 'unsupported' };

const MD5 = new RegExp(`^[a-fA-F0-9]{${String(LIMITS.md5HexLength)}}$`);
const SHA1 = new RegExp(`^[a-fA-F0-9]{${String(LIMITS.sha1HexLength)}}$`);
const SHA256 = new RegExp(`^[a-fA-F0-9]{${String(LIMITS.sha256HexLength)}}$`);

/** Exact-length hex only; no prefixes, whitespace or other characters. */
export function hashAlgorithm(value: string): HashAlgorithm | null {
  if (MD5.test(value)) {
    return 'md5';
  }
  if (SHA1.test(value)) {
    return 'sha1';
  }
  if (SHA256.test(value)) {
    return 'sha256';
  }
  return null;
}

export function isHashQuery(raw: string): boolean {
  return hashAlgorithm(raw.trim()) !== null;
}

/** The single parser used by the form and the lookup route. */
export function parseScanQuery(raw: string): ScanQuery {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { kind: 'invalid', reason: 'empty' };
  }

  const algorithm = hashAlgorithm(trimmed);
  if (algorithm) {
    return { kind: 'hash', hash: trimmed.toLowerCase(), algorithm };
  }

  const url = normalizeScanUrl(trimmed);
  if (url && isPublicHttpUrl(url)) {
    return { kind: 'url', url };
  }
  return { kind: 'invalid', reason: 'unsupported' };
}
