/** Minimal structural view of a cache reader; keeps this helper pure. */
export interface CacheReader {
  get(key: string): Promise<unknown>;
}

/**
 * Reads a cached value only when it satisfies the supplied type guard.
 * Malformed or stale-shaped entries are treated as a cache miss.
 */
export async function readValidated<T>(
  cache: CacheReader,
  key: string,
  guard: (value: unknown) => value is T,
): Promise<T | undefined> {
  const value = await cache.get(key);
  return guard(value) ? value : undefined;
}
