import 'server-only';
import type { AnalysisState, ScanResult } from '@/types';
import { VT_QUOTA, VT_UPSTREAM_COOLDOWN_SECONDS } from '@/lib/constants';
import { QuotaExceededError, RateLimitedError } from '@/server/errors';
import type { RateLimiter } from '@/server/rate-limit/rate-limiter';
import type { ScanProvider } from './scan-provider';

export interface QuotaGuardOptions {
  readonly inner: ScanProvider;
  readonly minuteLimiter: RateLimiter;
  readonly dayLimiter: RateLimiter;
  readonly now?: () => number;
  readonly cooldownSeconds?: number;
}

/**
 * Decorates any ScanProvider with a global outbound budget.
 *
 * The in-memory rate-limiter state is per serverless instance, so this guard is
 * best-effort on Vercel; the RateLimiter interface exists so an Upstash/Redis
 * implementation can be substituted without touching this class or its callers.
 */
export class QuotaGuardedScanProvider implements ScanProvider {
  private readonly inner: ScanProvider;
  private readonly minuteLimiter: RateLimiter;
  private readonly dayLimiter: RateLimiter;
  private readonly now: () => number;
  private readonly cooldownSeconds: number;
  private cooldownUntilMs = 0;

  constructor(options: QuotaGuardOptions) {
    this.inner = options.inner;
    this.minuteLimiter = options.minuteLimiter;
    this.dayLimiter = options.dayLimiter;
    this.now = options.now ?? (() => Date.now());
    this.cooldownSeconds = options.cooldownSeconds ?? VT_UPSTREAM_COOLDOWN_SECONDS;
  }

  async getFileReport(sha256: string): Promise<ScanResult> {
    return this.callGuarded(() => this.inner.getFileReport(sha256));
  }

  async submitUrl(url: string): Promise<AnalysisState> {
    return this.callGuarded(() => this.inner.submitUrl(url));
  }

  async getAnalysis(id: string, submittedUrl?: string): Promise<AnalysisState> {
    return this.callGuarded(() => this.inner.getAnalysis(id, submittedUrl));
  }

  async submitFile(input: {
    readonly fileName: string;
    readonly bytes: Uint8Array;
  }): Promise<{ readonly analysisId: string }> {
    return this.callGuarded(() => this.inner.submitFile(input));
  }

  private async callGuarded<T>(work: () => Promise<T>): Promise<T> {
    this.assertNotCoolingDown();
    await this.enforceBudget();
    try {
      return await work();
    } catch (error: unknown) {
      if (error instanceof RateLimitedError || error instanceof QuotaExceededError) {
        const retryAfter = error instanceof RateLimitedError ? error.retryAfterSeconds : undefined;
        this.cooldownUntilMs = this.now() + (retryAfter ?? this.cooldownSeconds) * 1000;
      }
      throw error;
    }
  }

  private assertNotCoolingDown(): void {
    if (this.cooldownUntilMs <= this.now()) {
      return;
    }
    const seconds = Math.ceil((this.cooldownUntilMs - this.now()) / 1000);
    throw new RateLimitedError(seconds);
  }

  private async enforceBudget(): Promise<void> {
    const day = await this.dayLimiter.consume(VT_QUOTA.keys.day);
    if (!day.allowed) {
      throw new RateLimitedError(day.retryAfterSeconds);
    }
    const minute = await this.minuteLimiter.consume(VT_QUOTA.keys.minute);
    if (!minute.allowed) {
      throw new RateLimitedError(minute.retryAfterSeconds);
    }
  }
}
