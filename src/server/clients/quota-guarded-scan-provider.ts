import 'server-only';
import type { AnalysisState, ScanResult } from '@/types';
import { VT_QUOTA, VT_UPSTREAM_COOLDOWN_SECONDS } from '@/lib/constants';
import { QuotaExceededError, RateLimitedError } from '@/server/errors';
import type { CooldownStore } from '@/server/cooldown/cooldown-store';
import type { RateLimiter } from '@/server/rate-limit/rate-limiter';
import type { ScanProvider } from './scan-provider';

export interface QuotaGuardOptions {
  readonly inner: ScanProvider;
  readonly minuteLimiter: RateLimiter;
  readonly dayLimiter: RateLimiter;
  readonly cooldown: CooldownStore;
  readonly cooldownSeconds?: number;
}

/** Decorates any ScanProvider with a global outbound budget and a cooldown. */
export class QuotaGuardedScanProvider implements ScanProvider {
  private readonly inner: ScanProvider;
  private readonly minuteLimiter: RateLimiter;
  private readonly dayLimiter: RateLimiter;
  private readonly cooldown: CooldownStore;
  private readonly cooldownSeconds: number;

  constructor(options: QuotaGuardOptions) {
    this.inner = options.inner;
    this.minuteLimiter = options.minuteLimiter;
    this.dayLimiter = options.dayLimiter;
    this.cooldown = options.cooldown;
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
    await this.assertNotCoolingDown();
    await this.enforceBudget();
    try {
      return await work();
    } catch (error: unknown) {
      if (error instanceof RateLimitedError || error instanceof QuotaExceededError) {
        const retryAfter = error instanceof RateLimitedError ? error.retryAfterSeconds : undefined;
        await this.cooldown.start(retryAfter ?? this.cooldownSeconds);
      }
      throw error;
    }
  }

  private async assertNotCoolingDown(): Promise<void> {
    const remaining = await this.cooldown.remainingSeconds();
    if (remaining > 0) {
      throw new RateLimitedError(remaining);
    }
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
