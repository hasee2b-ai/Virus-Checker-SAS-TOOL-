/**
 * Swappable cache contract. An Upstash/Redis implementation can replace the
 * in-memory one without any caller changes.
 *
 * Reads return `unknown` so callers must validate with a type guard (see
 * `readValidated` in src/lib); a generic `get<T>` would be an unchecked cast.
 */
export interface CacheStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  delete(key: string): Promise<void>;
}
