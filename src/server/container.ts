import { redisCoalescer } from './redis/redis-coalescer';
import {
  MemoryOutboundBudget,
  RedisOutboundBudget,
  unavailableBudget,
  type OutboundBudget,
} from './rate-limit/outbound-budget';
import 'server-only';
import { createHash } from 'node:crypto';
import { createCoalescer } from '@/lib/coalesce';
import { createClientIdentityDeriver } from './client-ip';
import { sha256Hex } from '@/lib/hash';
import {
  CACHE_MAX_ENTRIES,
  RATE_LIMITS,
  RATE_LIMIT_MAX_KEYS,
  UPLOAD_TIMEOUT_MS,
  VT_API_BASE_URL,
  VT_QUOTA,
  VT_REQUEST_TIMEOUT_MS,
} from '@/lib/constants';
import type { CacheStore } from './cache/cache-store';
import { InMemoryCacheStore } from './cache/in-memory-cache-store';
import { InMemoryCooldownStore } from './cooldown/in-memory-cooldown-store';
import { RedisCooldownStore } from './cooldown/redis-cooldown-store';
import { SharedCooldownStore } from './cooldown/shared-cooldown-store';
import type { CooldownStore } from './cooldown/cooldown-store';
import { QuotaGuardedScanProvider } from './clients/quota-guarded-scan-provider';
import type { FetchLike } from './clients/virus-total-client';
import { VirusTotalClient } from './clients/virus-total-client';
import type { ScanProvider } from './clients/scan-provider';
import { getServerEnv, isServerConfigured, parseTrustProxy, resolveRedisEnv } from './config/env';
import type { RateLimiter } from './rate-limit/rate-limiter';
import { InMemoryRateLimiter } from './rate-limit/in-memory-rate-limiter';
import { CircuitBreaker } from './redis/circuit-breaker';
import { redisEnvironment } from './redis/keys';
import { RedisClient, type RedisFetch } from './redis/redis-client';
import { ResilientCacheStore } from './redis/resilient-cache-store';
import { ResilientRateLimiter } from './redis/resilient-rate-limiter';
import { UpstashCacheStore } from './redis/upstash-cache-store';
import { UpstashRateLimiter } from './redis/upstash-rate-limiter';
import { ServerNotConfiguredError } from './errors';
import type { Clock } from './services/clock';
import { ScanService } from './services/scan-service';

export type InfrastructureEnv = Record<string, string | undefined>;

export interface IpLimiters {
  readonly submit: RateLimiter;
  readonly lookup: RateLimiter;
  readonly poll: RateLimiter;
  readonly upload: RateLimiter;
}

export interface ServerInfrastructure {
  readonly trustProxy: boolean;
  readonly clientIdentity: (ip: string) => string;
  readonly cache: CacheStore;
  readonly cooldown: CooldownStore;
  readonly outboundMinuteLimiter: RateLimiter;
  readonly outboundDayLimiter: RateLimiter;
  readonly scanProvider: ScanProvider;
  readonly scanService: ScanService;
  readonly ipLimiters: IpLimiters;
}

/** Test seams: every ambient input can be replaced; this is the only wiring point. */
export interface InfrastructureOverrides {
  readonly cache?: CacheStore;
  readonly cooldown?: CooldownStore;
  readonly minuteLimiter?: RateLimiter;
  readonly dayLimiter?: RateLimiter;
  readonly fetchFn?: FetchLike;
  readonly apiKey?: string;
  readonly now?: () => number;
  readonly ipLimiters?: IpLimiters;
  readonly env?: InfrastructureEnv;
  readonly redisFetch?: RedisFetch;
  readonly logger?: (line: string) => void;
}

type Strategy = 'sliding' | 'fixed';

function localLimiter(
  now: () => number,
  windowMs: number,
  maxRequests: number,
  strategy: Strategy,
): RateLimiter {
  return new InMemoryRateLimiter({
    now,
    windowMs,
    maxRequests,
    maxKeys: RATE_LIMIT_MAX_KEYS,
    strategy,
  });
}

/**
 * The single composition root. No route handler or service constructs its own
 * client, cache or limiter. Env access stays lazy so builds need no API key.
 */
export function createServerInfrastructure(
  overrides: InfrastructureOverrides = {},
): ServerInfrastructure {
  const env = overrides.env ?? process.env;
  const trustProxy = parseTrustProxy(env);
  const now = overrides.now ?? (() => Date.now());
  const log =
    overrides.logger ??
    ((line: string) => {
      console.info(line);
    });
  const redis = resolveRedisEnv(env);
  const clientIdentity = createClientIdentityDeriver(redis?.token);
  const tier = redisEnvironment(env.VERCEL_ENV);

  let budget: OutboundBudget =
    env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production'
      ? unavailableBudget
      : new MemoryOutboundBudget(now);
  let coalescer = createCoalescer();
  let cache: CacheStore;
  let outboundMinuteLimiter: RateLimiter | undefined = overrides.minuteLimiter;
  let outboundDayLimiter: RateLimiter | undefined = overrides.dayLimiter;
  let cooldown: CooldownStore = overrides.cooldown ?? new InMemoryCooldownStore(now);
  let ipLimiters: IpLimiters | undefined = overrides.ipLimiters;

  if (redis) {
    const client = new RedisClient({
      baseUrl: redis.url,
      token: redis.token,
      fetch: overrides.redisFetch ?? fetch,
    });
    coalescer = redisCoalescer(client);
    budget = new RedisOutboundBudget(
      client,
      `cs:v2:budget:${createHash('sha256')
        .update(overrides.apiKey ?? getServerEnv().VT_API_KEY)
        .digest('hex')}`,
    );
    const breaker = new CircuitBreaker({ now });

    cache =
      overrides.cache ??
      new ResilientCacheStore(
        new UpstashCacheStore({ client, namespace: 'cache', env: tier }),
        new InMemoryCacheStore({ now, maxEntries: CACHE_MAX_ENTRIES }),
        { breaker, log },
      );

    const makeLimiter = (
      namespace: string,
      windowMs: number,
      maxRequests: number,
      strategy: Strategy,
      shared = false,
    ): RateLimiter =>
      new ResilientRateLimiter(
        new UpstashRateLimiter({
          client,
          token: redis.token,
          namespace,
          env: tier,
          now,
          windowMs,
          maxRequests,
          strategy,
          shared,
        }),
        localLimiter(now, windowMs, maxRequests, strategy),
        { breaker, log },
      );

    outboundMinuteLimiter =
      outboundMinuteLimiter ??
      makeLimiter('budget', VT_QUOTA.minuteWindowMs, VT_QUOTA.requestsPerMinute, 'sliding', true);
    outboundDayLimiter =
      outboundDayLimiter ??
      makeLimiter('budget', VT_QUOTA.dayWindowMs, VT_QUOTA.requestsPerDay, 'sliding', true);
    ipLimiters = ipLimiters ?? {
      submit: makeLimiter(
        'ip-submit',
        RATE_LIMITS.submit.windowMs,
        RATE_LIMITS.submit.maxRequests,
        'fixed',
      ),
      lookup: makeLimiter(
        'ip-lookup',
        RATE_LIMITS.lookup.windowMs,
        RATE_LIMITS.lookup.maxRequests,
        'fixed',
      ),
      poll: makeLimiter(
        'ip-poll',
        RATE_LIMITS.poll.windowMs,
        RATE_LIMITS.poll.maxRequests,
        'fixed',
      ),
      upload: makeLimiter(
        'ip-upload',
        RATE_LIMITS.upload.windowMs,
        RATE_LIMITS.upload.maxRequests,
        'fixed',
      ),
    };

    if (!overrides.cooldown) {
      cooldown = new SharedCooldownStore(
        new InMemoryCooldownStore(now),
        new RedisCooldownStore(client, now),
        breaker,
        log,
      );
    }
    log('storage: redis');
  } else {
    cache = overrides.cache ?? new InMemoryCacheStore({ now, maxEntries: CACHE_MAX_ENTRIES });
    outboundMinuteLimiter =
      outboundMinuteLimiter ??
      localLimiter(now, VT_QUOTA.minuteWindowMs, VT_QUOTA.requestsPerMinute, 'sliding');
    outboundDayLimiter =
      outboundDayLimiter ??
      localLimiter(now, VT_QUOTA.dayWindowMs, VT_QUOTA.requestsPerDay, 'sliding');
    ipLimiters = ipLimiters ?? {
      submit: localLimiter(
        now,
        RATE_LIMITS.submit.windowMs,
        RATE_LIMITS.submit.maxRequests,
        'fixed',
      ),
      lookup: localLimiter(
        now,
        RATE_LIMITS.lookup.windowMs,
        RATE_LIMITS.lookup.maxRequests,
        'fixed',
      ),
      poll: localLimiter(now, RATE_LIMITS.poll.windowMs, RATE_LIMITS.poll.maxRequests, 'fixed'),
      upload: localLimiter(
        now,
        RATE_LIMITS.upload.windowMs,
        RATE_LIMITS.upload.maxRequests,
        'fixed',
      ),
    };
    log('storage: memory');
    if (env.VERCEL_ENV === 'production') {
      console.warn('Redis is not configured; rate limits and caches are per instance.');
    }
  }

  const clock: Clock = { nowMs: now };
  const client = new VirusTotalClient({
    baseUrl: VT_API_BASE_URL,
    // Always validate the ambient key; only explicit test overrides skip it.
    apiKey: overrides.apiKey ?? getServerEnv().VT_API_KEY,
    fetchFn: overrides.fetchFn ?? fetch,
    timeoutMs: VT_REQUEST_TIMEOUT_MS,
    uploadTimeoutMs: UPLOAD_TIMEOUT_MS,
    hashFn: sha256Hex,
  });
  const scanProvider = new QuotaGuardedScanProvider({
    inner: client,
    budget,
    cooldown,
  });
  const scanService = new ScanService({
    provider: scanProvider,
    cache,
    clock,
    coalescer,
    hashFn: async (bytes) => createHash('sha256').update(bytes).digest('hex'),
  });

  return Object.freeze({
    trustProxy,
    clientIdentity,
    cache,
    cooldown,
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
