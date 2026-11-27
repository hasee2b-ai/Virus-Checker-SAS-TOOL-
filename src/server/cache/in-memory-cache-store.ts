import 'server-only';
import type { CacheStore } from './cache-store';

export interface InMemoryCacheOptions {
  /** Injectable clock in milliseconds; tests never depend on real time. */
  readonly now: () => number;
  readonly maxEntries: number;
}

interface CacheEntry {
  readonly value: unknown;
  readonly expiresAtMs: number;
}

/** Best-effort per-instance cache; swap via CacheStore for Redis/Upstash. */
export class InMemoryCacheStore implements CacheStore {
  private readonly now: () => number;
  private readonly maxEntries: number;
  private readonly entries = new Map<string, CacheEntry>();

  constructor(options: InMemoryCacheOptions) {
    this.now = options.now;
    this.maxEntries = options.maxEntries;
  }

  async get(key: string): Promise<unknown> {
    const entry = this.entries.get(key);
    if (!entry) {
      return undefined;
    }
    if (entry.expiresAtMs <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    this.dropExpired();
    if (this.entries.has(key)) {
      this.entries.delete(key);
    }
    this.entries.set(key, { value, expiresAtMs: this.now() + ttlSeconds * 1000 });

    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) {
        return;
      }
      this.entries.delete(oldest.value);
    }
  }

  async delete(key: string): Promise<void> {
    this.entries.delete(key);
  }

  private dropExpired(): void {
    const now = this.now();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAtMs <= now) {
        this.entries.delete(key);
      }
    }
  }
}
