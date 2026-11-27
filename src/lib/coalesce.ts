/** Coalesces concurrent work with the same key into a single upstream call. */
export type Coalescer = <T>(key: string, work: () => Promise<T>) => Promise<T>;

export function createCoalescer(): Coalescer {
  const inFlight = new Map<string, Promise<unknown>>();

  return async <T>(key: string, work: () => Promise<T>): Promise<T> => {
    const pending = inFlight.get(key);
    if (pending) {
      // A key always maps to one work shape; this is the helper's only cast.
      return (await pending) as T;
    }

    const promise = work();
    inFlight.set(key, promise);
    try {
      return await promise;
    } finally {
      if (inFlight.get(key) === promise) {
        inFlight.delete(key);
      }
    }
  };
}
