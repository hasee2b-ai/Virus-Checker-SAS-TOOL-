import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getClientIp } from '@/server/client-ip';
import { InMemoryCacheStore } from '@/server/cache/in-memory-cache-store';
import { CircuitBreaker } from '@/server/redis/circuit-breaker';
import { RedisError } from '@/server/redis/redis-client';
import { ResilientCacheStore } from '@/server/redis/resilient-cache-store';
import { ResultsView } from '@/features/scan/results-view';
import { logApiFailure } from '@/server/logging';
import type { ScanResult } from '@/types';

describe('client IP selection', () => {
  it('requires explicit trust before using a forwarded address', () => {
    const headers = new Headers({ 'x-forwarded-for': '203.0.113.7' });
    expect(getClientIp(headers, false)).toBeNull();
    expect(getClientIp(headers, true)).toBe('203.0.113.7');
  });
});

describe('resilient cache while the breaker is open', () => {
  it('uses the fallback without touching the primary', async () => {
    const breaker = new CircuitBreaker({ now: () => 0 });
    breaker.onFailure('timeout');
    breaker.onFailure('timeout');
    breaker.onFailure('timeout');
    expect(breaker.isOpen()).toBe(true);

    const primaryGet = vi.fn();
    const primary = {
      get: primaryGet,
      set: () => Promise.resolve(),
      delete: () => Promise.resolve(),
    };
    const fallback = new InMemoryCacheStore({ now: () => 0, maxEntries: 5 });
    await fallback.set('k', { fromFallback: true }, 10);
    const cache = new ResilientCacheStore(primary, fallback, {
      breaker,
      log: () => undefined,
    });
    await expect(cache.get('k')).resolves.toEqual({ fromFallback: true });
    expect(primaryGet).not.toHaveBeenCalled();
  });
});

describe('safe failure logging', () => {
  it('never logs a request URL', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    logApiFailure({ route: 'POST /api/urls', error: new RedisError('http') });
    const output = error.mock.calls.flat().join(' ');
    expect(output).not.toContain('url=');
    expect(output).not.toContain('http://');
    expect(output).not.toContain('https://');
  });
});

describe('final URL rendering', () => {
  it('renders the final URL as text, not as a clickable link', () => {
    const result: ScanResult = {
      analysisId: 'analysis-1',
      verdict: 'clean',
      detections: 0,
      suspiciousCount: 0,
      totalEngines: 1,
      engines: [],
      details: { kind: 'url', url: 'https://example.com/', finalUrl: 'https://example.org/final' },
      permalink: null,
    };
    const { container } = render(
      <ResultsView
        result={result}
        subject={{ kind: 'url', url: 'https://example.com/' }}
        uploaded={false}
      />,
    );
    expect(container).toHaveTextContent('https://example.org/final');
    expect(container.querySelector('a[href="https://example.org/final"]')).toBeNull();
  });
});
