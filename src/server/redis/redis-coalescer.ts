import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import type { Coalescer } from '@/lib/coalesce';
import type { RedisClient } from './redis-client';
import { ScanProviderError } from '../errors';

/** No memory fallback: an unverifiable lease must never cause duplicate submissions. */
export function redisCoalescer(client: RedisClient): Coalescer {
  return async <T>(key: string, work: () => Promise<T>): Promise<T> => {
    const alias = `cs:v2:work:${createHash('sha256').update(key).digest('hex')}`;
    const owner = randomUUID();
    const deadline = Date.now() + 45000;
    try {
      while (Date.now() < deadline) {
        const cached = await client.command(['GET', `${alias}:result`]);
        if (typeof cached === 'string') return JSON.parse(cached) as T;
        if ((await client.command(['SET', alias, owner, 'NX', 'PX', '120000'])) === 'OK') {
          try {
            const result = await work();
            await client.command(['SET', `${alias}:result`, JSON.stringify(result), 'EX', '15']);
            return result;
          } finally {
            await client.command([
              'EVAL',
              "if redis.call('GET',KEYS[1]) == ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",
              '1',
              alias,
              owner,
            ]);
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    } catch (error) {
      if (error instanceof ScanProviderError) throw error;
    }
    throw new ScanProviderError(
      'upstream_error',
      'Shared scan coordination is temporarily unavailable.',
      { retryAfterSeconds: 60 },
    );
  };
}
