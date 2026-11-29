import 'server-only';
import { createHash } from 'node:crypto';
import { createCoalescer } from '@/lib/coalesce';
import { sha256Hex } from '@/lib/hash';
import {
  CACHE_MAX_ENTRIES,
  RATE_LIMIT_MAX_KEYS,
  RATE_LIMITS,
  UPLOAD_TIMEOUT_MS,
  VT_API_BASE_URL,
  VT_QUOTA,
  VT_REQUEST_TIMEOUT_MS,
} from '@/lib/constants';
import type { CacheStore } from './cache/cache-store';
import { InMemoryCacheStore } from './cache/in-memory-cache-store';
import { QuotaGuardedScanProvider } from './clients/quota-guarded-scan-provider';
import type { FetchLike } from './clients/virus-total-client';
import { VirusTotalClient } from './clients/virus-total-client';
import type { ScanProvider } from './clients/scan-provider';
import { getServerEnv, isServerConfigured } from './config/env';
import type { RateLimiter } from './rate-limit/rate-limiter';
import { InMemoryRateLimiter } from './rate-limit/in-memory-rate-limiter';
import { ServerNotConfiguredError } from './errors';
import type { Clock } from './services/clock';
import { ScanService } from './services/scan-service';

export interface IpLimiters {
  readonly submit: RateLimiter;
  readonly lookup: RateLimiter;
  readonly poll: RateLimiter;
  readonly upload: RateLimiter;
}

export interface ServerInfrastructure {
  readonly cache: CacheStore;
  readonly outboundMinuteLimiter: RateLimiter;
  readonly outboundDayLimiter: RateLimiter;
  readonly scanProvider: ScanProvider;
  readonly scanService: ScanService;
  readonly ipLimiters: IpLimiters;
}

/** Test seams: callers can replace any infrastructure piece via constructor injection. */
export interface InfrastructureOverrides {
  readonly cache?: CacheStore;
  readonly minuteLimiter?: RateLimiter;
  readonly dayLimiter?: RateLimiter;
  readonly fetchFn?: FetchLike;
  readonly apiKey?: string;
  readonly now?: () => number;
  readonly ipLimiters?: IpLimiters;
}

function createIpLimiter(now: () => number, maxRequests: number): RateLimiter {
  return new InMemoryRateLimiter({
    now,
    windowMs: RATE_LIMITS.submit.windowMs,
    maxRequests,
    maxKeys: RATE_LIMIT_MAX_KEYS,
    strategy: 'fixed',
  });
}

/**
 * The single composition root. No route handler or service constructs its own
 * client, cache or limiter. Env access stays lazy so builds need no API key.
 */
export function createServerInfrastructure(
  overrides: InfrastructureOverrides = {},
): ServerInfrastructure {
  const now = overrides.now ?? (() => Date.now());
  const clock: Clock = { nowMs: now };
  const cache = overrides.cache ?? new InMemoryCacheStore({ now, maxEntries: CACHE_MAX_ENTRIES });
  const outboundMinuteLimiter =
    overrides.minuteLimiter ??
    new InMemoryRateLimiter({
      now,
      windowMs: VT_QUOTA.minuteWindowMs,
      maxRequests: VT_QUOTA.requestsPerMinute,
      maxKeys: RATE_LIMIT_MAX_KEYS,
      strategy: 'sliding',
    });
  const outboundDayLimiter =
    overrides.dayLimiter ??
    new InMemoryRateLimiter({
      now,
      windowMs: VT_QUOTA.dayWindowMs,
      maxRequests: VT_QUOTA.requestsPerDay,
      maxKeys: RATE_LIMIT_MAX_KEYS,
      strategy: 'sliding',
    });

  const client = new VirusTotalClient({
    baseUrl: VT_API_BASE_URL,
    apiKey: overrides.apiKey ?? getServerEnv().VT_API_KEY,
    fetchFn: overrides.fetchFn ?? fetch,
    timeoutMs: VT_REQUEST_TIMEOUT_MS,
    uploadTimeoutMs: UPLOAD_TIMEOUT_MS,
    hashFn: sha256Hex,
  });
  const scanProvider = new QuotaGuardedScanProvider({
    inner: client,
    minuteLimiter: outboundMinuteLimiter,
    dayLimiter: outboundDayLimiter,
    now,
  });
  const ipLimiters = overrides.ipLimiters ?? {
    submit: createIpLimiter(now, RATE_LIMITS.submit.maxRequests),
    lookup: createIpLimiter(now, RATE_LIMITS.lookup.maxRequests),
    poll: createIpLimiter(now, RATE_LIMITS.poll.maxRequests),
    upload: createIpLimiter(now, RATE_LIMITS.upload.maxRequests),
  };
  const scanService = new ScanService({
    provider: scanProvider,
    cache,
    clock,
    coalescer: createCoalescer(),
    hashFn: async (bytes) => createHash('sha256').update(bytes).digest('hex'),
  });

  return Object.freeze({
    cache,
    outboundMinuteLimiter,
    outboundDayLimiter,
    scanProvider,
    scanService,
    ipLimiters,
  });
}

let infrastructure: ServerInfrastructure | undefined;

/** Warm-serverless-instance singleton for route handlers to consume. */
export function getServerInfrastructure(): ServerInfrastructure {
  if (!infrastructure) {
    infrastructure = createServerInfrastructure();
  }
  return infrastructure;
}

/** Route entry point: fails fast with a generic 503 when the key is absent. */
export function getConfiguredServerInfrastructure(): ServerInfrastructure {
  if (!isServerConfigured()) {
    throw new ServerNotConfiguredError();
  }
  return getServerInfrastructure();
}
