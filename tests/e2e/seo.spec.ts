import { expect, test, type Page } from '@playwright/test';

const ORIGIN = 'https://clearscan.example';

async function headMeta(page: Page, selector: string): Promise<Array<string | null>> {
  return page
    .locator(`head ${selector}`)
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('content')));
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('home head has one title, description, canonical, OG and Twitter tags', async ({ page }) => {
  await expect(page.locator('head title')).toHaveCount(1);
  await expect(page.locator('head meta[name="description"]')).toHaveCount(1);
  await expect(page.locator('head link[rel="canonical"]')).toHaveCount(1);
  await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
    'href',
    /^https:\/\/clearscan\.example\/?$/,
  );
  await expect(page.locator('head meta[property="og:type"]')).toHaveAttribute('content', 'website');
  await expect(page.locator('head meta[property="og:site_name"]')).toHaveAttribute(
    'content',
    'Clearscan',
  );
  await expect(page.locator('head meta[name="twitter:card"]')).toHaveAttribute(
    'content',
    'summary_large_image',
  );
  await expect(page.locator('head meta[name="robots"]')).toHaveAttribute(
    'content',
    'index, follow',
  );
  expect(await headMeta(page, 'meta[name="description"]')).toHaveLength(1);

  const scripts = await page
    .locator('script[type="application/ld+json"]')
    .evaluateAll((nodes) => nodes.map((node) => JSON.parse(node.textContent)));
  expect(scripts.map((item) => item['@type'])).toEqual(['WebApplication', 'FAQPage']);
});

test('robots.txt and sitemap.xml are served', async ({ page }) => {
  const robots = await page.request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  const robotsBody = await robots.text();
  expect(robotsBody).toContain('Disallow: /api/');
  expect(robotsBody).toContain(`${ORIGIN}/sitemap.xml`);

  const sitemap = await page.request.get('/sitemap.xml');
  expect(sitemap.status()).toBe(200);
  const sitemapBody = await sitemap.text();
  for (const path of ['/', '/privacy', '/terms']) {
    expect(sitemapBody).toContain(`${ORIGIN}${path}`);
  }
});

test('og:image and twitter:image are absolute and serve a 1200x630 PNG', async ({ page }) => {
  const href = await page.locator('head meta[property="og:image"]').getAttribute('content');
  const twitterHref = await page.locator('head meta[name="twitter:image"]').getAttribute('content');
  expect(href).toMatch(/^https:\/\/clearscan\.example\//);
  expect(twitterHref).toMatch(/^https:\/\/clearscan\.example\//);

  const url = new URL(href ?? '', ORIGIN);
  const localUrl = new URL(url.pathname, new URL(page.url()).origin).toString();
  const response = await page.request.get(localUrl);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('image/png');
  const bytes = await response.body();
  expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(bytes.readUInt32BE(16)).toBe(1200);
  expect(bytes.readUInt32BE(20)).toBe(630);
});

test('legal pages render and a bogus path is noindex', async ({ page }) => {
  for (const path of ['/privacy', '/terms']) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.locator('h1')).toHaveCount(1);
  }

  const missing = await page.goto('/definitely-not-a-page');
  expect(missing?.status()).toBe(404);
  const robotsContents = await page
    .locator('head meta[name="robots"]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('content') ?? ''));
  expect(robotsContents.some((content) => content.includes('noindex'))).toBe(true);
});

test('privacy claims hold: no third-party requests and no cookies', async ({ page, context }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));

  await page.route('**/api/urls', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ kind: 'queued', analysisId: 'analysis-1', pollAfterSeconds: 1 }),
    }),
  );
  await page.route('**/api/analysis/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        kind: 'completed',
        result: {
          analysisId: 'analysis-1',
          verdict: 'clean',
          detections: 0,
          suspiciousCount: 0,
          totalEngines: 1,
          engines: [],
          details: { kind: 'url', url: 'https://example.com/', finalUrl: null },
          permalink: null,
        },
      }),
    }),
  );

  await page.getByLabel('URL or file hash').fill('https://example.com/');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.locator('#results')).toBeVisible();

  const localOrigin = new URL(page.url()).origin;
  const external = requests.filter((url) => !url.startsWith(localOrigin));
  expect(external).toEqual([]);
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => document.cookie)).toBe('');
});
