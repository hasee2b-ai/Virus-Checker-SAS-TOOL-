import { describe, expect, it } from 'vitest';
import { InMemoryCacheStore } from '@/server/cache/in-memory-cache-store';

describe('InMemoryCacheStore', () => {
  it('returns stored values until the injected clock passes the TTL', async () => {
    let now = 1_000;
    const cache = new InMemoryCacheStore({ now: () => now, maxEntries: 10 });

    await cache.set('a', { value: 1 }, 10);
    expect(await cache.get('a')).toEqual({ value: 1 });

    now += 9_000;
    expect(await cache.get('a')).toEqual({ value: 1 });

    now += 1_000;
    expect(await cache.get('a')).toBeUndefined();
  });

  it('evicts the oldest entry when the cap is exceeded', async () => {
    const cache = new InMemoryCacheStore({ now: () => 0, maxEntries: 2 });

    await cache.set('a', 1, 60);
    await cache.set('b', 2, 60);
    await cache.set('c', 3, 60);

    expect(await cache.get('a')).toBeUndefined();
    expect(await cache.get('b')).toBe(2);
    expect(await cache.get('c')).toBe(3);
  });

  it('deletes entries on request', async () => {
    const cache = new InMemoryCacheStore({ now: () => 0, maxEntries: 10 });
    await cache.set('a', 1, 60);
    await cache.delete('a');
    expect(await cache.get('a')).toBeUndefined();
  });
});
