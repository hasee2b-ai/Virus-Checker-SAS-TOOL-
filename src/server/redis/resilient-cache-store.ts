import 'server-only';
import type { CacheStore } from '@/server/cache/cache-store';
import type { CircuitBreaker } from './circuit-breaker';
import { RedisError } from './redis-client';

export interface ResilientOptions {
  readonly breaker: CircuitBreaker;
  readonly log: (line: string) => void;
}

/**
 * Redis failures are invisible to callers. The fallback is the old per-instance
 * in-memory behaviour: best effort, and not shared between serverless instances.
 */
export class ResilientCacheStore implements CacheStore {
  private readonly primary: CacheStore;
  private readonly fallback: CacheStore;
  private readonly breaker: CircuitBreaker;

  constructor(primary: CacheStore, fallback: CacheStore, options: ResilientOptions) {
    this.primary = primary;
    this.fallback = fallback;
    this.breaker = options.breaker;
    options.breaker.setLogger(options.log);
  }

  async get(key: string): Promise<unknown> {
    return this.run((store) => store.get(key));
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    await this.run((store) => store.set(key, value, ttlSeconds));
  }

  async delete(key: string): Promise<void> {
    await this.run((store) => store.delete(key));
  }

  private async run<T>(operation: (store: CacheStore) => Promise<T>): Promise<T> {
    if (this.breaker.isOpen()) {
      return operation(this.fallback);
    }
    try {
      const result = await operation(this.primary);
      this.breaker.onSuccess();
      return result;
    } catch (error: unknown) {
      if (!(error instanceof RedisError)) {
        throw error;
      }
      this.breaker.onFailure(error.kind);
      return operation(this.fallback);
    }
  }
}
