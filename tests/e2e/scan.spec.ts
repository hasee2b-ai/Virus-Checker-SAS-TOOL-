import { expect, test, type Page } from '@playwright/test';

const maliciousResult = {
  analysisId: 'analysis-1',
  verdict: 'malicious',
  detections: 2,
  suspiciousCount: 1,
  totalEngines: 3,
  engines: [
    { engine: 'Avast', category: 'harmless', result: 'clean' },
    { engine: 'MaliciousEngine', category: 'malicious', result: 'Trojan' },
    { engine: 'SuspiciousEngine', category: 'suspicious', result: 'Riskware' },
  ],
  details: {
    kind: 'url',
    url: 'https://example.com/page',
    finalUrl: null,
  },
  permalink: null,
};

async function submit(page: Page): Promise<void> {
  await page.getByLabel('URL or file hash').fill('https://example.com/page');
  await page.getByRole('button', { name: 'Check' }).click();
}

test('submit, poll and render the verdict with engines', async ({ page }) => {
  await page.route('**/api/urls', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ kind: 'queued', analysisId: 'analysis-1', pollAfterSeconds: 1 }),
    }),
  );
  let polls = 0;
  await page.route('**/api/analysis/**', (route) => {
    polls += 1;
    const body =
      polls === 1
        ? { kind: 'pending', status: 'in-progress', pollAfterSeconds: 1 }
        : { kind: 'completed', result: maliciousResult };
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });

  await page.goto('/');
  await submit(page);
  await expect(page.getByText(/Scanning\. This can take longer/)).toBeVisible();
  await expect(page.getByText('Malicious', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(
    page.getByText('2 of 3 engines flagged this URL as malicious and 1 as suspicious.'),
  ).toBeVisible();
  await expect(page.getByRole('table', { name: 'Engine results' })).toContainText(
    'MaliciousEngine',
  );
  await expect(page.getByRole('table', { name: 'Engine results' })).toContainText(
    'SuspiciousEngine',
  );
  expect(polls).toBe(2);
});

test('a submit 429 shows the busy countdown without auto-retrying', async ({ page }) => {
  let submits = 0;
  await page.route('**/api/urls', (route) => {
    submits += 1;
    return route.fulfill({
      status: 429,
      contentType: 'application/json',
      headers: { 'retry-after': '2' },
      body: JSON.stringify({
        error: { code: 'rate_limited', message: 'raw upstream text', retryAfterSeconds: 2 },
      }),
    });
  });

  await page.goto('/');
  await submit(page);
  await expect(page.getByText(/The service is busy/)).toBeVisible();
  await expect(page.getByText('You can try again now.')).toBeVisible({ timeout: 6_000 });
  expect(submits).toBe(1);
  await expect(page.getByText('raw upstream text')).toHaveCount(0);
});

test('daily exhaustion shows a retry time and does not resubmit', async ({ page }) => {
  let submits = 0;
  await page.route('**/api/urls', (route) => {
    submits += 1;
    return route.fulfill({
      status: 429,
      contentType: 'application/json',
      headers: { 'retry-after': '3600' },
      body: JSON.stringify({
        error: {
          code: 'provider_quota_exceeded',
          message: 'raw upstream text',
          retryAfterSeconds: 3600,
        },
      }),
    });
  });
  await page.goto('/');
  await submit(page);
  const status = page.locator('#scan [role="alert"]');
  await expect(status).toContainText('shared daily scan allowance is exhausted');
  await expect(status).toContainText('You can retry after');
  await expect(page.getByText('raw upstream text')).toHaveCount(0);
  expect(submits).toBe(1);
});
