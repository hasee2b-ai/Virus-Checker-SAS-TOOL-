import 'server-only';
import { budgetKey } from '@/server/redis/keys';
import type { RedisClient } from '@/server/redis/redis-client';
import type { CooldownStore } from './cooldown-store';

/** Shared cooldown under an env-free budget key, with a TTL equal to its duration. */
export class RedisCooldownStore implements CooldownStore {
  private readonly client: RedisClient;
  private readonly now: () => number;
  private readonly key = budgetKey('cooldown');

  constructor(client: RedisClient, now: () => number) {
    this.client = client;
    this.now = now;
  }

  async remainingSeconds(): Promise<number> {
    const stored = await this.client.command(['GET', this.key]);
    if (typeof stored !== 'string') {
      return 0;
    }
    try {
      const parsed = JSON.parse(stored) as { readonly until?: unknown };
      if (typeof parsed.until !== 'number' || !Number.isFinite(parsed.until)) {
        return 0;
      }
      return Math.max(0, Math.ceil((parsed.until - this.now()) / 1000));
    } catch {
      return 0;
    }
  }

  async start(seconds: number): Promise<void> {
    const duration = Math.max(1, Math.ceil(seconds));
    const until = this.now() + duration * 1000;
    await this.client.command(['SET', this.key, JSON.stringify({ until }), 'EX', String(duration)]);
  }
}
