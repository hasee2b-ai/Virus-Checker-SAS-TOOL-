import 'server-only';
import type { CircuitBreaker } from '@/server/redis/circuit-breaker';
import { RedisError } from '@/server/redis/redis-client';
import type { CooldownStore } from './cooldown-store';

/**
 * Write-through plus read-max: an instance that started a cooldown still honours
 * it if Redis later fails. Fallback state is per instance (old best-effort
 * behaviour); a Redis problem never surfaces as an error.
 */
export class SharedCooldownStore implements CooldownStore {
  private readonly local: CooldownStore;
  private readonly shared: CooldownStore;
  private readonly breaker: CircuitBreaker;

  constructor(
    local: CooldownStore,
    shared: CooldownStore,
    breaker: CircuitBreaker,
    log: (line: string) => void,
  ) {
    this.local = local;
    this.shared = shared;
    this.breaker = breaker;
    breaker.setLogger(log);
  }

  async remainingSeconds(): Promise<number> {
    const local = await this.local.remainingSeconds();
    if (this.breaker.isOpen()) {
      return local;
    }
    try {
      const shared = await this.shared.remainingSeconds();
      this.breaker.onSuccess();
      return Math.max(local, shared);
    } catch (error: unknown) {
      this.fail(error);
      return local;
    }
  }

  async start(seconds: number): Promise<void> {
    await this.local.start(seconds);
    if (this.breaker.isOpen()) {
      return;
    }
    try {
      await this.shared.start(seconds);
      this.breaker.onSuccess();
    } catch (error: unknown) {
      this.fail(error);
    }
  }

  private fail(error: unknown): void {
    if (error instanceof RedisError) {
      this.breaker.onFailure(error.kind);
      return;
    }
    throw error;
  }
}
