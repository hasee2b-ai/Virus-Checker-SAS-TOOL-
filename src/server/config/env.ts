import 'server-only';
import { z } from 'zod';

const serverEnvSchema = z.object({
  VT_API_KEY: z.string().trim().min(1),
  SITE_URL: z.string().trim().optional(),
  UPSTASH_REDIS_REST_URL: z.string().trim().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().trim().optional(),
  KV_REST_API_URL: z.string().trim().optional(),
  KV_REST_API_TOKEN: z.string().trim().optional(),
});

export interface ServerEnv {
  readonly VT_API_KEY: string;
  readonly SITE_URL?: string;
  readonly UPSTASH_REDIS_REST_URL?: string;
  readonly UPSTASH_REDIS_REST_TOKEN?: string;
  readonly KV_REST_API_URL?: string;
  readonly KV_REST_API_TOKEN?: string;
  readonly TRUST_PROXY: boolean;
}

export interface RedisEnv {
  readonly url: string;
  readonly token: string;
}

type EnvLike = Record<string, string | undefined>;

/** An unset value is safe; invalid optional values fail without echoing input. */
export function parseTrustProxy(env: EnvLike = process.env): boolean {
  const value = env.TRUST_PROXY;
  if (value === undefined || value === 'false') return false;
  if (value === 'true') return true;
  throw new Error('TRUST_PROXY must be exactly "true" or "false".');
}

function firstNonEmpty(...values: readonly (string | undefined)[]): string | undefined {
  return values.find((value) => value !== undefined && value.trim() !== '')?.trim();
}

/**
 * Reads the VirusTotal key on the server only. The value is never logged and
 * never included in an error message or response body.
 */
export function getServerEnv(): ServerEnv {
  if (typeof window !== 'undefined') {
    throw new Error('Server configuration cannot be read from the browser.');
  }

  const trustProxy = parseTrustProxy();
  const parsed = serverEnvSchema.safeParse({
    VT_API_KEY: process.env.VT_API_KEY,
    SITE_URL: process.env.SITE_URL,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
    KV_REST_API_URL: process.env.KV_REST_API_URL,
    KV_REST_API_TOKEN: process.env.KV_REST_API_TOKEN,
  });
  if (!parsed.success) {
    throw new Error('Server configuration is incomplete: VT_API_KEY is missing.');
  }
  return Object.freeze({ ...parsed.data, TRUST_PROXY: trustProxy });
}

/** Non-throwing check used at startup; does not reveal the key. */
export function isServerConfigured(): boolean {
  return typeof process.env.VT_API_KEY === 'string' && process.env.VT_API_KEY.trim().length > 0;
}

/**
 * Optional Redis configuration. A half-configured pair is treated as absent;
 * warnings name variables only, never values. The KV_* names are what the
 * Vercel Marketplace integration injects.
 */
export function resolveRedisEnv(env: EnvLike = process.env): RedisEnv | undefined {
  const url = firstNonEmpty(env.UPSTASH_REDIS_REST_URL, env.KV_REST_API_URL);
  const token = firstNonEmpty(env.UPSTASH_REDIS_REST_TOKEN, env.KV_REST_API_TOKEN);
  if (url === undefined && token === undefined) {
    return undefined;
  }
  if (url === undefined || token === undefined) {
    console.warn(
      'Redis is not configured: set both UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN ' +
        '(or KV_REST_API_URL and KV_REST_API_TOKEN).',
    );
    return undefined;
  }
  let https = false;
  try {
    https = new URL(url).protocol === 'https:';
  } catch {
    https = false;
  }
  if (!https) {
    console.warn(
      'Redis is not configured: UPSTASH_REDIS_REST_URL (or KV_REST_API_URL) must be an https URL.',
    );
    return undefined;
  }
  return Object.freeze({ url, token });
}

/** Non-throwing startup check; the site runs without Redis. */
export function isRedisConfigured(): boolean {
  return resolveRedisEnv() !== undefined;
}
