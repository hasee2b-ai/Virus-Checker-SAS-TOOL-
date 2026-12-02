import { mkdirSync } from 'node:fs';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page, type Route } from '@playwright/test';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const VIEWPORTS = [
  { id: '1280x800', width: 1280, height: 800 },
  { id: '360x800', width: 360, height: 800 },
] as const;
const HASH = 'a'.repeat(64);
const UPLOAD_MAX = 4 * 1024 * 1024;
// Next.js App Router always injects its own route announcer with role="alert"
// and aria-live="assertive". It is framework-owned, not application status UI.
// Application role="alert" is allowed only for hard errors and the inline
// user-input error; there must never be more than one at a time.
const OWN_ALERT = '[role="alert"]:not(#__next-route-announcer__)';
const OWN_LIVE = '[aria-live]:not(#__next-route-announcer__)';

interface Gate {
  readonly promise: Promise<void>;
  readonly open: () => void;
}

function gate(): Gate {
  let open: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

function json(route: Route, body: unknown, status = 200): Promise<void> {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

function notFound(route: Route): Promise<void> {
  return json(route, { error: { code: 'not_found', message: 'no report' } }, 404);
}

function result(
  verdict: 'clean' | 'suspicious' | 'malicious',
  name = 'sample.txt',
  extraEngines: readonly { engine: string; category: string; result: string }[] = [],
) {
  return {
    analysisId: 'analysis-1',
    verdict,
    detections: verdict === 'malicious' ? 2 : 0,
    suspiciousCount: verdict === 'suspicious' ? 1 : 0,
    totalEngines: extraEngines.length + 1,
    engines: extraEngines,
    details: {
      kind: 'file',
      name,
      size: 3,
      mimeType: 'text/plain',
      sha256: HASH,
      sha1: null,
      md5: null,
    },
    permalink: null,
  };
}

function urlResult(verdict: 'clean' | 'suspicious') {
  return {
    analysisId: 'analysis-1',
    verdict,
    detections: 0,
    suspiciousCount: verdict === 'suspicious' ? 1 : 0,
    totalEngines: 2,
    engines: [
      { engine: 'HarmlessEngine', category: 'harmless', result: 'clean' },
      ...(verdict === 'suspicious'
        ? [{ engine: 'SuspiciousEngine', category: 'suspicious', result: 'Riskware' }]
        : []),
    ],
    details: { kind: 'url', url: 'https://example.com/page', finalUrl: null },
    permalink: null,
  };
}

function mockFound(page: Page, body: ReturnType<typeof result>): Promise<unknown> {
  return page.route('**/api/files/**', (route) => json(route, { kind: 'found', result: body }));
}

function mockMissing(page: Page): Promise<unknown> {
  return page.route('**/api/files/**', (route) => notFound(route));
}

function mockUrlResult(page: Page, body: ReturnType<typeof urlResult>): Promise<unknown> {
  return page.route('**/api/urls', (route) => json(route, { kind: 'result', result: body }));
}

function mockUpload(page: Page): Promise<unknown> {
  return page.route('**/api/files', (route) => {
    if (route.request().method() !== 'POST') {
      return route.continue();
    }
    return json(route, {
      kind: 'queued',
      analysisId: 'analysis-1',
      pollAfterSeconds: 1,
      sha256: HASH,
    });
  });
}

function choose(
  page: Page,
  name = 'sample.txt',
  bytes: Buffer = Buffer.from('abc'),
): Promise<void> {
  return page.getByLabel('Choose a file').setInputFiles({
    name,
    mimeType: 'text/plain',
    buffer: bytes,
  });
}

function submitUrl(page: Page): Promise<void> {
  return page.getByLabel('URL or file hash').fill('https://example.com/page');
}

async function checkQuery(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Check' }).click();
}

async function openHome(page: Page, init?: () => void): Promise<void> {
  if (init) {
    await page.addInitScript(init);
  }
  await page.goto('/');
}

function holdFileRead(): void {
  const slice: (this: Blob, start?: number, end?: number, contentType?: string) => Blob =
    Reflect.get<Blob, 'slice'>(Blob.prototype, 'slice');
  File.prototype.slice = function (start?: number, end?: number, contentType?: string): Blob {
    const blob = slice.call(this, start, end, contentType);
    Object.defineProperty(blob, 'arrayBuffer', {
      configurable: true,
      value: () => new Promise<ArrayBuffer>(() => undefined),
    });
    return blob;
  };
}

function failFileRead(): void {
  const slice: (this: Blob, start?: number, end?: number, contentType?: string) => Blob =
    Reflect.get<Blob, 'slice'>(Blob.prototype, 'slice');
  File.prototype.slice = function (start?: number, end?: number, contentType?: string): Blob {
    const blob = slice.call(this, start, end, contentType);
    Object.defineProperty(blob, 'arrayBuffer', {
      configurable: true,
      value: () => Promise.reject(new Error('simulated unreadable file')),
    });
    return blob;
  };
}

function fakeHugeFile(): void {
  Object.defineProperty(File.prototype, 'size', {
    configurable: true,
    get: () => 2 * 1024 * 1024 * 1024,
  });
}

interface DropItem {
  readonly name: string;
  readonly bytes: number;
}

async function drop(page: Page, items: readonly DropItem[], folder = false): Promise<void> {
  await page.evaluate(
    ({ items: incoming, folder: isFolder }) => {
      const zone = document.querySelector('#scan div.border-dashed, #scan div.border-solid');
      if (!zone) {
        throw new Error('drop zone not found');
      }
      if (isFolder) {
        // DataTransferItemList returns fresh wrappers on each access, so patch the prototype.
        Object.defineProperty(DataTransferItem.prototype, 'webkitGetAsEntry', {
          configurable: true,
          value: () => ({ isDirectory: true }),
        });
      }
      const transfer = new DataTransfer();
      for (const item of incoming) {
        transfer.items.add(
          new File([new Uint8Array(item.bytes)], item.name, { type: 'application/octet-stream' }),
        );
      }
      zone.dispatchEvent(
        new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
      );
    },
    { items, folder },
  );
}

interface State {
  readonly name: string;
  readonly setup: (page: Page) => Promise<void>;
}

const states: readonly State[] = [
  {
    name: 'home idle',
    setup: async (page) => {
      await openHome(page);
    },
  },
  {
    name: 'hashing',
    setup: async (page) => {
      await openHome(page, holdFileRead);
      await choose(page);
      await expect(page.getByText('Reading sample.txt...')).toBeVisible();
    },
  },
  {
    name: 'submitting',
    setup: async (page) => {
      const held = gate();
      await openHome(page);
      await page.route('**/api/urls', (route) =>
        held.promise.then(() =>
          json(route, { kind: 'queued', analysisId: 'a', pollAfterSeconds: 1 }),
        ),
      );
      await submitUrl(page);
      await checkQuery(page);
      await expect(page.getByText('Submitting...')).toBeVisible();
    },
  },
  {
    name: 'checking (file)',
    setup: async (page) => {
      const held = gate();
      await openHome(page);
      await page.route('**/api/files/**', (route) =>
        held.promise.then(() => json(route, { kind: 'found', result: result('clean') })),
      );
      await choose(page);
      await expect(page.getByText('Checking VirusTotal for an existing report...')).toBeVisible();
    },
  },
  {
    name: 'checking (hash)',
    setup: async (page) => {
      const held = gate();
      await openHome(page);
      await page.route('**/api/files/**', (route) =>
        held.promise.then(() => json(route, { kind: 'found', result: result('clean') })),
      );
      await page.getByLabel('URL or file hash').fill(HASH);
      await checkQuery(page);
      await expect(page.getByText('Checking VirusTotal for an existing report...')).toBeVisible();
    },
  },
  {
    name: 'confirm_upload',
    setup: async (page) => {
      await openHome(page);
      await mockMissing(page);
      await choose(page);
      await expect(page.getByText(/VirusTotal has no report for sample.txt/)).toBeVisible();
    },
  },
  {
    name: 'uploading',
    setup: async (page) => {
      const held = gate();
      await openHome(page);
      await mockMissing(page);
      await page.route('**/api/files', (route) =>
        held.promise.then(() =>
          json(route, {
            kind: 'queued',
            analysisId: 'analysis-1',
            pollAfterSeconds: 1,
            sha256: HASH,
          }),
        ),
      );
      await choose(page);
      await expect(page.getByText(/VirusTotal has no report for sample.txt/)).toBeVisible();
      await page.getByRole('button', { name: 'Upload and scan' }).click();
      await expect(page.getByText('Sending sample.txt to VirusTotal...')).toBeVisible();
    },
  },
  {
    name: 'scanning',
    setup: async (page) => {
      const held = gate();
      await openHome(page);
      await page.route('**/api/urls', (route) =>
        json(route, { kind: 'queued', analysisId: 'analysis-1', pollAfterSeconds: 1 }),
      );
      await page.route('**/api/analysis/**', (route) =>
        held.promise.then(() =>
          json(route, { kind: 'pending', status: 'in-progress', pollAfterSeconds: 1 }),
        ),
      );
      await submitUrl(page);
      await checkQuery(page);
      await expect(page.getByText(/Scanning\. This can take longer/)).toBeVisible();
    },
  },
  {
    name: 'busy',
    setup: async (page) => {
      await openHome(page);
      await page.route('**/api/urls', (route) =>
        json(
          route,
          { error: { code: 'rate_limited', message: 'raw', retryAfterSeconds: 60 } },
          429,
        ),
      );
      await submitUrl(page);
      await checkQuery(page);
      await expect(page.getByText(/The service is busy/)).toBeVisible();
    },
  },
  {
    name: 'error: empty file',
    setup: async (page) => {
      await openHome(page);
      await choose(page, 'empty.txt', Buffer.alloc(0));
      await expect(page.getByText('That file is empty.')).toBeVisible();
    },
  },
  {
    name: 'error: unreadable file',
    setup: async (page) => {
      await openHome(page, failFileRead);
      await choose(page);
      await expect(page.getByText(/couldn’t be read/)).toBeVisible();
    },
  },
  {
    name: 'error: over hashing limit',
    setup: async (page) => {
      await openHome(page, fakeHugeFile);
      await choose(page);
      await expect(page.getByText(/too large to check here/)).toBeVisible();
    },
  },
  {
    name: 'error: several files',
    setup: async (page) => {
      await openHome(page);
      await drop(page, [
        { name: 'one.txt', bytes: 1 },
        { name: 'two.txt', bytes: 1 },
      ]);
      await expect(page.getByText('Please choose one file.')).toBeVisible();
    },
  },
  {
    name: 'error: folder',
    setup: async (page) => {
      await openHome(page);
      await drop(page, [{ name: 'folder', bytes: 0 }], true);
      await expect(page.getByText('Please choose a file, not a folder.')).toBeVisible();
    },
  },
  {
    name: 'error: unavailable',
    setup: async (page) => {
      await openHome(page);
      await page.route('**/api/urls', (route) =>
        json(route, { error: { code: 'service_unavailable', message: 'raw' } }, 503),
      );
      await submitUrl(page);
      await checkQuery(page);
      await expect(
        page.getByText('The scan service is unavailable. Please try again later.'),
      ).toBeVisible();
    },
  },
  {
    name: 'error: timeout',
    setup: async (page) => {
      await page.clock.install();
      await openHome(page);
      await page.route('**/api/urls', (route) =>
        json(route, { kind: 'queued', analysisId: 'analysis-1', pollAfterSeconds: 15 }),
      );
      await page.route('**/api/analysis/**', (route) =>
        json(route, { kind: 'pending', status: 'in-progress', pollAfterSeconds: 15 }),
      );
      await submitUrl(page);
      await checkQuery(page);
      await expect(page.getByText(/Scanning\. This can take longer/)).toBeVisible();
      await page.clock.fastForward(181_000);
      await expect(page.getByText('This scan is taking longer than expected.')).toBeVisible();
    },
  },
  {
    name: 'inline invalid input',
    setup: async (page) => {
      await openHome(page);
      await page.getByLabel('URL or file hash').fill('example.com');
      await checkQuery(page);
      await expect(page.locator('#scan-query-error')).toBeVisible();
    },
  },
  {
    name: 'too_large',
    setup: async (page) => {
      await openHome(page);
      await mockMissing(page);
      await choose(page, 'big.bin', Buffer.alloc(UPLOAD_MAX + 1));
      await expect(page.getByText(/can't be uploaded here/)).toBeVisible();
    },
  },
  {
    name: 'hash_not_found',
    setup: async (page) => {
      await openHome(page);
      await mockMissing(page);
      await page.getByLabel('URL or file hash').fill(HASH);
      await checkQuery(page);
      await expect(page.getByText(/VirusTotal has no report for this hash/)).toBeVisible();
    },
  },
  {
    name: 'done: URL clean',
    setup: async (page) => {
      await openHome(page);
      await mockUrlResult(page, urlResult('clean'));
      await submitUrl(page);
      await checkQuery(page);
      await expect(page.locator('#results')).toBeVisible();
    },
  },
  {
    name: 'done: URL suspicious only',
    setup: async (page) => {
      await openHome(page);
      await mockUrlResult(page, urlResult('suspicious'));
      await submitUrl(page);
      await checkQuery(page);
      await expect(page.locator('#results').getByText('Suspicious', { exact: true })).toBeVisible();
    },
  },
  {
    name: 'done: file malicious with engines open',
    setup: async (page) => {
      await openHome(page);
      await mockFound(
        page,
        result('malicious', 'sample.txt', [
          { engine: 'Avast', category: 'harmless', result: 'clean' },
          { engine: 'MaliciousEngine', category: 'malicious', result: 'Trojan' },
          { engine: 'SuspiciousEngine', category: 'suspicious', result: 'Riskware' },
        ]),
      );
      await choose(page);
      await expect(page.locator('#results')).toBeVisible();
      await page.locator('#results summary').click();
      await expect(page.getByRole('table', { name: 'All remaining engine results' })).toBeVisible();
    },
  },
  {
    name: 'done: file found',
    setup: async (page) => {
      await openHome(page);
      await mockFound(page, result('clean'));
      await choose(page);
      await expect(page.locator('#results')).toBeVisible();
    },
  },
  {
    name: 'done: file uploaded',
    setup: async (page) => {
      await openHome(page);
      await mockMissing(page);
      await mockUpload(page);
      await page.route('**/api/analysis/**', (route) =>
        json(route, { kind: 'completed', result: result('malicious') }),
      );
      await choose(page);
      await expect(page.getByText(/VirusTotal has no report for sample.txt/)).toBeVisible();
      await page.getByRole('button', { name: 'Upload and scan' }).click();
      await expect(page.locator('#results')).toBeVisible();
    },
  },
  {
    name: 'done: hash found',
    setup: async (page) => {
      await openHome(page);
      await mockFound(page, result('clean'));
      await page.getByLabel('URL or file hash').fill(HASH);
      await checkQuery(page);
      await expect(page.locator('#results')).toBeVisible();
    },
  },
  {
    name: '/privacy',
    setup: async (page) => {
      await page.goto('/privacy');
    },
  },
  {
    name: '/terms',
    setup: async (page) => {
      await page.goto('/terms');
    },
  },
  {
    name: '404 page',
    setup: async (page) => {
      await page.goto('/no-such-page');
    },
  },
];

function describe(
  violations: readonly { id: string; impact?: string | null; nodes: unknown }[],
): string {
  return violations
    .map((item) => `${item.id} (${item.impact ?? 'n/a'}): ${JSON.stringify(item.nodes)}`)
    .join('\n');
}

for (const state of states) {
  for (const viewport of VIEWPORTS) {
    test(`axe: ${state.name} at ${viewport.id}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await state.setup(page);
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      expect(results.violations, describe(results.violations)).toEqual([]);
    });
  }
}

test('reflow: 320x640 has no horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ['/', '/privacy', '/terms', '/no-such-page']) {
    await page.goto(path);
    const sizes = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(sizes.scrollWidth, path).toBeLessThanOrEqual(sizes.innerWidth);
  }

  const longName = 'x'.repeat(120);
  await page.goto('/');
  await mockFound(page, result('clean', longName));
  await choose(page, 'sample.txt');
  await expect(page.locator('#results')).toBeVisible();
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.innerWidth);
});

test('reduced motion: no transitions and no smooth scrolling', async ({ page }) => {
  await page.addInitScript(() => {
    const store = window as unknown as { __scrollArgs: unknown[] };
    store.__scrollArgs = [];
    Element.prototype.scrollIntoView = function (
      this: Element,
      arg?: boolean | ScrollIntoViewOptions,
    ): void {
      store.__scrollArgs.push(arg);
    };
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');

  const durations = await page.evaluate(() =>
    Array.from(document.querySelectorAll('a, button, input')).map((element) => ({
      tag: element.tagName,
      label: element.textContent.trim().slice(0, 30),
      duration: getComputedStyle(element).transitionDuration,
    })),
  );
  for (const item of durations) {
    const seconds = item.duration
      .split(',')
      .map((value) => Number.parseFloat(value.trim()))
      .reduce((max, value) => Math.max(max, value), 0);
    expect(seconds, `${item.tag} ${item.label}`).toBeLessThanOrEqual(0.01);
  }

  await mockUrlResult(page, urlResult('clean'));
  await submitUrl(page);
  await checkQuery(page);
  await expect(page.locator('#results')).toBeVisible();
  const args = await page.evaluate(
    () => (window as unknown as { __scrollArgs: unknown[] }).__scrollArgs,
  );
  expect(args.length).toBeGreaterThan(0);
  expect(args.at(-1)).toEqual({ behavior: 'auto', block: 'start' });
});

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';

const focusDescriptor = (): string => {
  const element = document.activeElement;
  if (!element) {
    return '';
  }
  const byLabel = element.id
    ? (document.querySelector(`label[for="${element.id}"]`)?.textContent ?? '').trim()
    : '';
  return byLabel || element.getAttribute('aria-label') || element.textContent.trim() || element.id;
};

async function assertFocusOutlines(page: Page): Promise<void> {
  await page.keyboard.press('Tab');
  const elements: Locator[] = await page.locator(FOCUSABLE).all();
  for (const element of elements) {
    await element.focus();
    const style = await element.evaluate((node) => {
      const computed = getComputedStyle(node);
      return { outlineStyle: computed.outlineStyle, outlineWidth: computed.outlineWidth };
    });
    const marker = await element.evaluate((node) => node.outerHTML.slice(0, 100));
    expect(style.outlineStyle, marker).not.toBe('none');
    expect(Number.parseFloat(style.outlineWidth), marker).toBeGreaterThanOrEqual(2);
  }
}

test('focus visibility: every focusable element has a visible outline', async ({ page }) => {
  await page.goto('/');
  await assertFocusOutlines(page);

  await page.keyboard.press('Tab');
  await page.locator('#scan-file').focus();
  const labelOutline = await page.locator('label[for="scan-file"]').evaluate((node) => {
    const computed = getComputedStyle(node);
    return { style: computed.outlineStyle, width: Number.parseFloat(computed.outlineWidth) };
  });
  expect(labelOutline.style).not.toBe('none');
  expect(labelOutline.width).toBeGreaterThanOrEqual(2);

  await mockMissing(page);
  await choose(page);
  await expect(page.getByText(/VirusTotal has no report for sample.txt/)).toBeVisible();
  await assertFocusOutlines(page);
});

test('target size: controls are at least 24x24 CSS px', async ({ page }) => {
  await page.goto('/');
  const inspect = async (): Promise<{ name: string; width: number; height: number }[]> =>
    page.evaluate(() =>
      Array.from(
        document.querySelectorAll('button, #scan-query, label[for="scan-file"], main a[href="/"]'),
      ).map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          name: element.textContent.trim() || element.id || element.tagName,
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        };
      }),
    );

  for (const size of await inspect()) {
    expect(size.name).toBeTruthy();
    expect(size.width, `${size.name} width`).toBeGreaterThanOrEqual(24);
    expect(size.height, `${size.name} height`).toBeGreaterThanOrEqual(24);
  }

  await mockMissing(page);
  await choose(page);
  await expect(page.getByText(/VirusTotal has no report for sample.txt/)).toBeVisible();
  const confirmSizes = await inspect();
  for (const size of confirmSizes) {
    expect(size.width, `${size.name} width`).toBeGreaterThanOrEqual(24);
    expect(size.height, `${size.name} height`).toBeGreaterThanOrEqual(24);
  }
  console.table([...confirmSizes].filter((size) => size.width < 44 || size.height < 44));

  await page.goto('/privacy');
  const legalSizes = await inspect();
  for (const size of legalSizes) {
    expect(size.width, `${size.name} width`).toBeGreaterThanOrEqual(24);
    expect(size.height, `${size.name} height`).toBeGreaterThanOrEqual(24);
  }
  const back = legalSizes.find((size) => size.name === 'Back to home');
  expect(back).toBeDefined();
  expect(back?.height).toBeGreaterThanOrEqual(44);
  console.log('Back to home target:', back?.width, 'x', back?.height, 'CSS px');
});

test('names and structure: title, lang, h1, live region and alert usage', async ({ page }) => {
  const paths = ['/', '/privacy', '/terms', '/no-such-page'];
  const titles: string[] = [];
  for (const path of paths) {
    await page.goto(path);
    const title = await page.title();
    expect(title, path).not.toBe('');
    titles.push(title);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('h1')).toHaveCount(1);
    expect(await page.locator(OWN_ALERT).count(), path).toBe(0);
    const live = await page.locator(OWN_LIVE).count();
    expect(live, path).toBe(path === '/' ? 1 : 0);
  }
  expect(new Set(titles).size).toBe(titles.length);

  await page.goto('/');
  await mockUrlResult(page, urlResult('clean'));
  await submitUrl(page);
  await checkQuery(page);
  await expect(page.locator('#results')).toBeVisible();
  expect(await page.locator(OWN_LIVE).count()).toBe(1);
  expect(await page.locator(OWN_ALERT).count()).toBe(0);

  await page.goto('/');
  await page.route('**/api/urls', (route) =>
    json(route, { error: { code: 'service_unavailable', message: 'raw' } }, 503),
  );
  await submitUrl(page);
  await checkQuery(page);
  await expect(
    page.getByText('The scan service is unavailable. Please try again later.'),
  ).toBeVisible();
  expect(await page.locator(OWN_ALERT).count()).toBe(1);

  // User-input errors are the one non-hard-error exception (WCAG 4.1.3).
  await page.goto('/');
  await page.getByLabel('URL or file hash').fill('example.com');
  await checkQuery(page);
  await expect(page.locator('#scan-query-error')).toBeVisible();
  expect(await page.locator(OWN_ALERT).count()).toBe(1);
});

test('keyboard: focus order is logical and no state traps focus', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const store = window as unknown as { __focusLog: string[] };
    store.__focusLog = [];
  });
  const readFocus = async (): Promise<string> => page.evaluate(focusDescriptor);

  const expected = [
    'Skip to content',
    'Clearscan',
    'How it works',
    'FAQ',
    'URL or file hash',
    'Check',
    'Choose a file',
    'Scan a large file on VirusTotal',
  ];
  for (const label of expected) {
    await page.keyboard.press('Tab');
    expect(await readFocus()).toContain(label);
  }
  await page.keyboard.press('Tab');
  expect(await readFocus()).toContain('What does Clearscan check?');

  for (let index = 0; index < 30; index += 1) {
    await page.keyboard.press('Tab');
    expect(await readFocus()).not.toBe('');
  }

  await mockMissing(page);
  await choose(page);
  await expect(page.getByText(/VirusTotal has no report for sample.txt/)).toBeVisible();
  await page.locator('body').click({ position: { x: 2, y: 2 } });
  const seen: string[] = [];
  for (let index = 0; index < 20; index += 1) {
    await page.keyboard.press('Tab');
    seen.push(await readFocus());
  }
  expect(seen).toContain('Upload and scan');
  expect(seen).toContain('Cancel');
});

test('forced colors: idle and result states remain visible', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/');
  mkdirSync('tmp/screenshots', { recursive: true });
  await page.screenshot({ path: 'tmp/screenshots/a11y-forced-colors-idle.png' });

  const idle = await page.evaluate(() => {
    const zone = document.querySelector('#scan div.border-dashed, #scan div.border-solid');
    const input = document.querySelector('#scan-query');
    return {
      borderStyle: zone ? getComputedStyle(zone).borderStyle : '',
      borderColor: zone ? getComputedStyle(zone).borderColor : '',
      background: getComputedStyle(document.body).backgroundColor,
      inputBorder: input ? getComputedStyle(input).borderStyle : '',
    };
  });
  expect(idle.borderStyle).not.toBe('none');
  expect(idle.borderColor).not.toBe(idle.background);
  expect(idle.inputBorder).not.toBe('none');

  await page.keyboard.press('Tab');
  await page.getByRole('button', { name: 'Check' }).focus();
  const focusOutline = await page.getByRole('button', { name: 'Check' }).evaluate((node) => {
    const computed = getComputedStyle(node);
    return { style: computed.outlineStyle, width: Number.parseFloat(computed.outlineWidth) };
  });
  expect(focusOutline.style).not.toBe('none');
  expect(focusOutline.width).toBeGreaterThanOrEqual(2);

  await mockFound(
    page,
    result('malicious', 'sample.txt', [
      { engine: 'Avast', category: 'harmless', result: 'clean' },
      { engine: 'MaliciousEngine', category: 'malicious', result: 'Trojan' },
    ]),
  );
  await choose(page);
  await expect(page.locator('#results')).toBeVisible();
  await page.screenshot({ path: 'tmp/screenshots/a11y-forced-colors-done.png' });
  const verdict = await page.evaluate(() => {
    const heading = document.querySelector('#results p');
    if (!heading) {
      return { color: '', background: '' };
    }
    return {
      color: getComputedStyle(heading).color,
      background: getComputedStyle(document.body).backgroundColor,
    };
  });
  expect(verdict.color).not.toBe(verdict.background);
});
