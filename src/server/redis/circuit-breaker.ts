import 'server-only';
import { REDIS_BREAKER_OPEN_SECONDS, REDIS_FAILURE_THRESHOLD } from '@/lib/constants';
import type { RedisErrorKind } from './redis-client';

export type CircuitState = 'closed' | 'open' | 'half-open';

export interface CircuitBreakerOptions {
  readonly now: () => number;
  readonly failureThreshold?: number;
  readonly openSeconds?: number;
}

/** Pure, injected-clock breaker. No timers, no ambient state. */
export class CircuitBreaker {
  private readonly now: () => number;
  private readonly threshold: number;
  private readonly openMs: number;
  private state: CircuitState = 'closed';
  private failures = 0;
  private openedAtMs = 0;
  private logger: (line: string) => void = () => undefined;

  constructor(options: CircuitBreakerOptions) {
    this.now = options.now;
    this.threshold = options.failureThreshold ?? REDIS_FAILURE_THRESHOLD;
    this.openMs = (options.openSeconds ?? REDIS_BREAKER_OPEN_SECONDS) * 1000;
  }

  /** One safe line per state change; no URL, token, header or key is included. */
  setLogger(logger: (line: string) => void): void {
    this.logger = logger;
  }

  get status(): CircuitState {
    // The clock is injected, so the open window ends lazily on inspection.
    this.isOpen();
    return this.state;
  }

  /** True while primary calls must be skipped; after the open window, one trial is allowed. */
  isOpen(): boolean {
    if (this.state === 'open' && this.now() - this.openedAtMs >= this.openMs) {
      this.state = 'half-open';
    }
    return this.state === 'open';
  }

  onSuccess(): void {
    if (this.state !== 'closed') {
      this.state = 'closed';
      this.failures = 0;
      this.logger('Redis circuit breaker closed.');
    } else {
      this.failures = 0;
    }
  }

  onFailure(kind: RedisErrorKind): void {
    this.failures += 1;
    if (
      this.state === 'half-open' ||
      (this.state === 'closed' && this.failures >= this.threshold)
    ) {
      this.state = 'open';
      this.openedAtMs = this.now();
      this.logger(`Redis circuit breaker opened (${kind}).`);
    }
  }
}
