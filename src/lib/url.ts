import { LIMITS } from './constants';

const INTERNAL_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.test',
  '.invalid',
  '.example',
];

/**
 * inet_aton-style forms (decimal, octal, hex and shortened) all resolve to an
 * IPv4 address; expand them before the private-range check.
 */
function expandIpv4(host: string): string | null {
  if (/^\d+$/.test(host)) {
    const value = Number(host);
    if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) {
      return null;
    }
    return [24, 16, 8, 0].map((shift) => String((value >>> shift) & 0xff)).join('.');
  }
  const parts = host.split('.');
  if (parts.length < 1 || parts.length > 4) {
    return null;
  }
  const numbers: number[] = [];
  for (const [index, part] of parts.entries()) {
    const isLast = index === parts.length - 1;
    let parsed: number;
    if (/^0[xX][0-9a-fA-F]+$/.test(part)) {
      parsed = Number.parseInt(part.slice(2), 16);
    } else if (/^0[0-7]+$/.test(part)) {
      parsed = Number.parseInt(part.slice(1), 8);
    } else if (/^\d+$/.test(part)) {
      parsed = Number(part);
    } else {
      return null;
    }
    const limit = isLast ? 256 ** (5 - parts.length) : 256;
    if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed >= limit) {
      return null;
    }
    numbers.push(parsed);
  }
  const value = numbers.reduce((total, part, index) => total + part * 256 ** (3 - index), 0);
  if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) {
    return null;
  }
  return [24, 16, 8, 0].map((shift) => String((value >>> shift) & 0xff)).join('.');
}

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
  const host = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (host === 'localhost' || INTERNAL_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return false;
  }
  const ipv4 = expandIpv4(host);
  if (ipv4 !== null) {
    return !isPrivateIpv4(ipv4);
  }
  return !isPrivateIpv6(host);
}
