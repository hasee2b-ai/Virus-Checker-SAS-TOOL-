export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly limit: number;
  readonly remaining: number;
  readonly retryAfterSeconds: number;
}

/** Per-visitor quota contract; implementations may be local or distributed. */
export interface RateLimiter {
  consume(key: string): Promise<RateLimitDecision>;
}
