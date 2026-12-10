import { isIP } from 'node:net';
import { createHmac, randomBytes } from 'node:crypto';

const MAX_HEADER_LENGTH = 512;
const MAX_HOPS = 8;
const MAX_IP_LENGTH = 45;
const processIdentityKey = randomBytes(32);

export function hmacIpIdentity(ip: string, key: string | Buffer): string {
  return createHmac('sha256', key).update(ip).digest('hex');
}

/** Shared Redis needs a stable key; memory-only identities use a process-local key. */
export function createClientIdentityDeriver(sharedKey?: string): (ip: string) => string {
  const key = sharedKey ?? processIdentityKey;
  return (ip) => `ip:${hmacIpIdentity(ip, key)}`;
}

function normalizeIp(value: string): string | null {
  const ip = value.trim();
  if (ip.length === 0 || ip.length > MAX_IP_LENGTH || /[\u0000-\u001f\u007f]/.test(value)) {
    return null;
  }
  const version = isIP(ip);
  if (version === 4) return ip;
  if (version !== 6) return null;
  try {
    return new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
}

/** Vercel overwrites X-Forwarded-For. The leftmost address is the client;
 * reject the whole chain if any hop is malformed. Never read other IP headers.
 */
export function getClientIp(headers: Pick<Headers, 'get'>, trustProxy: boolean): string | null {
  if (!trustProxy) return null;
  const value = headers.get('x-forwarded-for');
  if (value === null || value.length === 0 || value.length > MAX_HEADER_LENGTH) return null;
  const hops = value.split(',');
  if (hops.length === 0 || hops.length > MAX_HOPS) return null;
  const normalized = hops.map(normalizeIp);
  return normalized.every((ip) => ip !== null) ? (normalized[0] ?? null) : null;
}
