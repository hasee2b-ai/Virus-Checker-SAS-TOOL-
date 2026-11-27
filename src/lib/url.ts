import { LIMITS } from './constants';

const INTERNAL_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.test',
  '.invalid',
  '.example',
];

function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) {
    return false;
  }
  const numbers = parts.map((part) => Number(part));
  if (numbers.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) {
    return false;
  }
  const [first = 0, second = 0, third = 0] = numbers;
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 192 && second === 0 && third === 2) ||
    (first === 198 && (second === 18 || second === 51)) ||
    (first === 203 && second === 0 && third === 113) ||
    first >= 224
  );
}

function isPrivateIpv6(host: string): boolean {
  const value = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (value === '::' || value === '::1') {
    return true;
  }
  if (/^f[cd]/.test(value) || /^fe[89ab]/.test(value)) {
    return true;
  }
  if (value.startsWith('::ffff:')) {
    const suffix = value.slice('::ffff:'.length);
    const parts = suffix.split(':');
    if (parts.length === 2) {
      const high = Number.parseInt(parts[0] ?? '', 16) || 0;
      const low = Number.parseInt(parts[1] ?? '', 16) || 0;
      const octets = [(high >> 8) & 0xff, high & 0xff, (low >> 8) & 0xff, low & 0xff];
      return isPrivateIpv4(octets.join('.'));
    }
    return isPrivateIpv4(suffix);
  }
  return false;
}

/** Canonical public http(s) URL, or null. Lowercases host and strips fragments. */
export function normalizeScanUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > LIMITS.maxUrlLength) {
    return null;
  }

  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    if (url.username !== '' || url.password !== '') {
      return null;
    }
    url.hostname = url.hostname.toLowerCase();
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Rejects loopback, private, link-local and internal-name hosts before an
 * expensive upstream call. DNS rebinding is out of scope for this free tier.
 */
export function isPublicHttpUrl(normalizedUrl: string): boolean {
  const parsed = new URL(normalizedUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || INTERNAL_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return false;
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    return !isPrivateIpv4(host);
  }
  return !isPrivateIpv6(host);
}
