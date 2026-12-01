import { expect, test, type Page } from '@playwright/test';

const ORIGIN = 'https://clearscan.example';
const HASH = 'a'.repeat(64);

const EXPECTED = {
  'content-security-policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'cross-origin-opener-policy': 'same-origin',
  'x-frame-options': 'DENY',
} as const;

function fileResult() {
  return {
    analysisId: 'analysis-1',
    verdict: 'clean',
    detections: 0,
    suspiciousCount: 0,
    totalEngines: 2,
    engines: [],
    details: {
      kind: 'file',
      name: 'file',
      size: 3,
      mimeType: 'text/plain',
      sha256: HASH,
      sha1: null,
      md5: null,
    },
    permalink: null,
  };
}

function urlResult() {
  return {
    analysisId: 'analysis-1',
    verdict: 'clean',
    detections: 0,
    suspiciousCount: 0,
    totalEngines: 2,
    engines: [],
    details: { kind: 'url', url: 'https://example.com/', finalUrl: null },
    permalink: null,
  };
}

async function mockFlow(page: Page, flow: string): Promise<void> {
  if (flow === 'hash') {
    await page.route('**/api/files/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ kind: 'found', result: fileResult() }),
      }),
    );
    return;
  }
  await page.route('**/api/urls', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ kind: 'queued', analysisId: 'analysis-1', pollAfterSeconds: 1 }),
    }),
  );
  await page.route('**/api/files', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        kind: 'queued',
        analysisId: 'analysis-1',
        pollAfterSeconds: 1,
        sha256: HASH,
      }),
    }),
  );
  await page.route('**/api/files/**', (route) => {
    if (flow === 'file' || flow === 'too-large') {
      return route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'not_found', message: 'no report' } }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ kind: 'found', result: fileResult() }),
    });
  });
  await page.route('**/api/analysis/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ kind: 'completed', result: urlResult() }),
    }),
  );
}

test('production responses carry every security header', async ({ page }) => {
  const targets = ['/', '/privacy', '/terms', '/no-such-page', '/robots.txt'];
  for (const path of targets) {
    const response = await page.request.get(path);
    expect(response.status(), path).toBeGreaterThan(0);
    for (const [key, value] of Object.entries(EXPECTED)) {
      expect(response.headers()[key], `${path} ${key}`).toBe(value);
    }
  }

  const api = await page.request.get('/api/files/not-a-hash');
  expect(api.status()).toBe(400);
  expect(api.headers()['cache-control']).toBe('no-store');
  for (const [key, value] of Object.entries(EXPECTED)) {
    expect(api.headers()[key], `api ${key}`).toBe(value);
  }
});

test('CSP reports zero violations across all scan flows and pages', async ({ browser }) => {
  const flows = ['idle', 'url', 'hash', 'file', 'too-large', 'privacy', 'terms', 'not-found'];

  for (const flow of flows) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const consoleViolations: string[] = [];

    await page.addInitScript(() => {
      const target = window as unknown as { __cspViolations: string[] };
      target.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        target.__cspViolations.push(`${event.violatedDirective}: ${event.blockedURI}`);
      });
    });
    page.on('console', (message) => {
      if (message.text().toLowerCase().includes('content security policy')) {
        consoleViolations.push(message.text());
      }
    });
    await mockFlow(page, flow);

    if (flow === 'privacy' || flow === 'terms' || flow === 'not-found') {
      await page.goto(`/${flow === 'not-found' ? 'no-such-page' : flow}`);
    } else {
      await page.goto('/');
      if (flow === 'url') {
        await page.getByLabel('URL or file hash').fill('https://example.com/');
        await page.getByRole('button', { name: 'Check' }).click();
        await expect(page.locator('#results')).toBeVisible();
      } else if (flow === 'hash') {
        await page.getByLabel('URL or file hash').fill(HASH);
        await page.getByRole('button', { name: 'Check' }).click();
        await expect(page.locator('#results')).toBeVisible();
      } else if (flow === 'file') {
        await page.getByLabel('Choose a file').setInputFiles({
          name: 'sample.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from('abc'),
        });
        await page.getByRole('button', { name: 'Upload and scan' }).click();
        await expect(page.locator('#results')).toBeVisible();
      } else if (flow === 'too-large') {
        const UPLOAD_MAX = 4 * 1024 * 1024;
        await page.getByLabel('Choose a file').setInputFiles({
          name: 'big.bin',
          mimeType: 'application/octet-stream',
          buffer: Buffer.alloc(UPLOAD_MAX + 1),
        });
        await expect(page.getByText(/can't be uploaded here/)).toBeVisible();
      }
    }

    expect(
      await page.evaluate(
        () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
      ),
    ).toEqual([]);
    expect(consoleViolations).toEqual([]);
    await context.close();
  }
});

test('canonical and images still use SITE_URL in the production build', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
    'href',
    new RegExp(`^${ORIGIN.replace(/\./g, '\\.')}/?$`),
  );
  for (const selector of ['head meta[property="og:image"]', 'head meta[name="twitter:image"]']) {
    const href = await page.locator(selector).getAttribute('content');
    expect(href).toMatch(/^https:\/\/clearscan\.example\//);
  }
});
