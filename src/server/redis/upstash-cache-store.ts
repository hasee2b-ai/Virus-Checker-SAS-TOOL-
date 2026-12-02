import 'server-only';
import { CACHE_MAX_VALUE_BYTES } from '@/lib/constants';
import type { CacheStore } from '@/server/cache/cache-store';
import { redisKey, type RedisEnvironment } from './keys';
import type { RedisClient } from './redis-client';

export interface UpstashCacheOptions {
  readonly client: RedisClient;
  readonly namespace: string;
  readonly env: RedisEnvironment;
  readonly log?: (line: string) => void;
}

/** Shared CacheStore backed by Upstash REST. Values are JSON, TTLs are seconds. */
export class UpstashCacheStore implements CacheStore {
  private readonly client: RedisClient;
  private readonly namespace: string;
  private readonly env: RedisEnvironment;
  private readonly log: (line: string) => void;

  constructor(options: UpstashCacheOptions) {
    this.client = options.client;
    this.namespace = options.namespace;
    this.env = options.env;
    this.log = options.log ?? (() => undefined);
  }

  async get(key: string): Promise<unknown> {
    const stored = await this.client.command(['GET', redisKey(this.namespace, key, this.env)]);
    if (typeof stored !== 'string') {
      return undefined;
    }
    try {
      return JSON.parse(stored) as unknown;
    } catch {
      // Corrupt or non-JSON values are indistinguishable from a cache miss.
      return undefined;
    }
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    const json = JSON.stringify(value ?? null);
    if (Buffer.byteLength(json, 'utf8') > CACHE_MAX_VALUE_BYTES) {
      this.log(`Cache value skipped for namespace ${this.namespace}.`);
      return;
    }
    const ttl = Math.max(1, Math.floor(ttlSeconds));
    await this.client.command([
      'SET',
      redisKey(this.namespace, key, this.env),
      json,
      'EX',
      String(ttl),
    ]);
  }

  async delete(key: string): Promise<void> {
    await this.client.command(['DEL', redisKey(this.namespace, key, this.env)]);
  }
}
