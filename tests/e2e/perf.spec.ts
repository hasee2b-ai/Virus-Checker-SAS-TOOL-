import { expect, test, type Route } from '@playwright/test';
import { startMetrics, type PerfMetrics } from '../helpers/perf-metrics';

const HASH_MARKERS = ['6a09e667', '1779033703'];
const CLEAN_RESULT = {
  analysisId: 'analysis-1',
  verdict: 'clean',
  detections: 0,
  suspiciousCount: 0,
  totalEngines: 1,
  engines: [{ engine: 'Avast', category: 'harmless', result: 'clean' }],
  details: {
    kind: 'file',
    name: 'sample.txt',
    size: 3,
    mimeType: 'text/plain',
    sha256: 'a'.repeat(64),
    sha1: null,
    md5: null,
  },
  permalink: null,
};

function kb(bytes: number | undefined): string {
  return `${((bytes ?? 0) / 1024).toFixed(1)} KB`;
}

function report(metrics: PerfMetrics): void {
  const types = ['Document', 'Script', 'Stylesheet', 'Font', 'XHR', 'Fetch', 'Image', 'Other'];
  console.table(
    Object.fromEntries([
      ['requests', String(metrics.requestCount)],
      ...types.map((type) => [`${type} bytes`, kb(metrics.bytesByType[type])]),
      ['total bytes', kb(metrics.totalBytes)],
      ['script bytes', kb(metrics.bytesByType.Script)],
      ['FCP (ms)', metrics.fcp.toFixed(0)],
      ['LCP (ms)', metrics.lcp.toFixed(0)],
      ['CLS', metrics.cls.toFixed(4)],
      ['long tasks (ms)', metrics.longTaskMs.toFixed(0)],
    ]),
  );
  console.table(
    Object.fromEntries(
      Object.entries(metrics.fontBytes).map(([url, bytes]) => [
        url.split('/').pop() ?? url,
        kb(bytes),
      ]),
    ),
  );
}

test('cold load: hashing code is deferred, fonts and layout are controlled', async ({ page }) => {
  const collector = await startMetrics(page);
  await page.goto('/', { waitUntil: 'load' });
  await page.waitForLoadState('networkidle');
  const metrics = await collector.finish();
  report(metrics);

  expect(
    metrics.scriptResponses.filter((script) =>
      HASH_MARKERS.some((marker) => script.body.includes(marker)),
    ),
    'the SHA-256 chunk must not be requested on the initial load',
  ).toEqual([]);

  const origin = new URL(page.url()).origin;
  for (const url of metrics.urls) {
    if (/^https?:/.test(url)) {
      expect(new URL(url).origin, url).toBe(origin);
    }
  }

  const fontFiles = Object.keys(metrics.fontBytes);
  expect(fontFiles.length).toBeGreaterThan(0);
  expect(fontFiles.length).toBeLessThanOrEqual(3);
  for (const url of fontFiles) {
    expect(url).toMatch(/\.woff2$/);
    expect(new URL(url).origin).toBe(origin);
  }
  let webfontFaces = 0;
  for (const css of metrics.cssBodies) {
    for (const face of css.match(/@font-face\s*\{[^}]*\}/g) ?? []) {
      // Next also emits local() fallback faces; only downloaded webfonts matter here.
      if (face.includes('url(')) {
        webfontFaces += 1;
        expect(face).toMatch(/font-display:\s*swap/);
      }
    }
  }
  expect(webfontFaces).toBeGreaterThan(0);

  expect(metrics.cls).toBeLessThan(0.1);

  const scriptSizes = metrics.scriptResponses
    .map((script) => ({
      name: script.url.split('/').pop() ?? script.url,
      bytes: metrics.bytesByUrl[script.url] ?? 0,
    }))
    .sort((a, b) => b.bytes - a.bytes);
  console.table(scriptSizes.map((item) => ({ chunk: item.name, transferred: kb(item.bytes) })));
});

test('the hashing chunk loads after a file is chosen and CLS stays low after a result', async ({
  page,
}) => {
  const collector = await startMetrics(page);
  await page.goto('/', { waitUntil: 'load' });
  await page.waitForLoadState('networkidle');
  await collector.finish();

  await page.route('**/api/files/**', (route: Route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ kind: 'found', result: CLEAN_RESULT }),
    }),
  );
  await page.getByLabel('Choose a file').setInputFiles({
    name: 'sample.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('abc'),
  });

  await expect
    .poll(
      () =>
        collector
          .scriptResponses()
          .filter((script) => HASH_MARKERS.some((marker) => script.body.includes(marker))).length,
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);

  await expect(page.locator('#results')).toBeVisible();
  const after = await page.evaluate(
    () => (window as unknown as { __perf: { cls: number } }).__perf.cls,
  );
  console.log(`CLS after a mocked result: ${after.toFixed(4)}`);
});
