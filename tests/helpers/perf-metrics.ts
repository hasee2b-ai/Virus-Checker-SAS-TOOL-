import type { Page } from '@playwright/test';

export interface ScriptResponse {
  readonly url: string;
  readonly body: string;
}

export interface PerfMetrics {
  readonly requestCount: number;
  readonly bytesByType: Readonly<Record<string, number>>;
  readonly totalBytes: number;
  readonly fcp: number;
  readonly lcp: number;
  readonly cls: number;
  readonly longTaskMs: number;
  readonly scriptResponses: readonly ScriptResponse[];
  readonly cssBodies: readonly string[];
  readonly fontBytes: Readonly<Record<string, number>>;
  readonly bytesByUrl: Readonly<Record<string, number>>;
  readonly urls: readonly string[];
}

interface BrowserPerf {
  fcp: number;
  lcp: number;
  cls: number;
  longTaskMs: number;
}

function installObservers(): void {
  const store = window as unknown as { __perf: BrowserPerf };
  store.__perf = { fcp: 0, lcp: 0, cls: 0, longTaskMs: 0 };

  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      store.__perf.fcp = entry.startTime;
    }
  }).observe({ type: 'paint', buffered: true });

  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      store.__perf.lcp = entry.startTime;
    }
  }).observe({ type: 'largest-contentful-paint', buffered: true });

  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const shift = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
      if (!shift.hadRecentInput) {
        store.__perf.cls += shift.value ?? 0;
      }
    }
  }).observe({ type: 'layout-shift', buffered: true });

  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      store.__perf.longTaskMs += entry.duration;
    }
  }).observe({ type: 'longtask' });
}

export async function readBrowserPerf(page: Page): Promise<BrowserPerf> {
  return page.evaluate(() => (window as unknown as { __perf: BrowserPerf }).__perf);
}

export interface MetricsCollector {
  readonly finish: () => Promise<PerfMetrics>;
  readonly scriptResponses: () => readonly ScriptResponse[];
}

/** Cold-load CDP throttling roughly matching a mid-range phone. */
export async function startMetrics(page: Page): Promise<MetricsCollector> {
  await page.addInitScript(installObservers);
  const session = await page.context().newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: Math.round((1.6 * 1024 * 1024) / 8),
    uploadThroughput: Math.round((750 * 1024) / 8),
  });
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  const requested = new Map<string, { url: string; type: string }>();
  const bytesByType: Record<string, number> = {};
  const bytesByUrl: Record<string, number> = {};
  const fontBytes: Record<string, number> = {};
  const urls: string[] = [];
  let requestCount = 0;
  session.on('Network.requestWillBeSent', (event) => {
    requestCount += 1;
    urls.push(event.request.url);
    requested.set(event.requestId, { url: event.request.url, type: event.type ?? 'Other' });
  });
  session.on('Network.loadingFinished', (event) => {
    const request = requested.get(event.requestId);
    if (!request) {
      return;
    }
    const bytes = Math.max(0, event.encodedDataLength);
    bytesByType[request.type] = (bytesByType[request.type] ?? 0) + bytes;
    bytesByUrl[request.url] = (bytesByUrl[request.url] ?? 0) + bytes;
    if (/\/_next\/static\/media\/[^/]+\.woff2(?:\?|$)/.test(request.url)) {
      fontBytes[request.url] = (fontBytes[request.url] ?? 0) + bytes;
    }
  });

  const scriptResponses: ScriptResponse[] = [];
  const cssBodies: string[] = [];
  const pending: Promise<void>[] = [];
  page.on('response', (response) => {
    const type = response.request().resourceType();
    if (type !== 'script' && type !== 'stylesheet') {
      return;
    }
    pending.push(
      response
        .text()
        .then((body) => {
          if (type === 'script') {
            scriptResponses.push({ url: response.url(), body });
          } else {
            cssBodies.push(body);
          }
        })
        .catch(() => undefined),
    );
  });

  return {
    scriptResponses: () => scriptResponses,
    async finish(): Promise<PerfMetrics> {
      await Promise.all(pending);
      const browser = await readBrowserPerf(page);
      return {
        requestCount,
        bytesByType,
        totalBytes: Object.values(bytesByType).reduce((sum, value) => sum + value, 0),
        fcp: browser.fcp,
        lcp: browser.lcp,
        cls: browser.cls,
        longTaskMs: browser.longTaskMs,
        scriptResponses,
        cssBodies,
        fontBytes,
        bytesByUrl,
        urls,
      };
    },
  };
}
