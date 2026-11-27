import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const base = 'http://127.0.0.1:3000';
const outputDir = path.resolve('tmp/screenshots');
fs.mkdirSync(outputDir, { recursive: true });

let ready = false;
for (let attempt = 0; attempt < 60; attempt += 1) {
  try {
    const response = await fetch(base);
    if (response.ok) {
      ready = true;
      break;
    }
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}
if (!ready) {
  throw new Error(`Dev server did not become ready at ${base}`);
}

function makeResult(verdict, detections, suspiciousCount, engines) {
  return {
    analysisId: 'analysis-1',
    verdict,
    detections,
    suspiciousCount,
    totalEngines: 3,
    engines,
    details: { kind: 'url', url: 'https://example.com/page', finalUrl: null },
    permalink: null,
  };
}

const cleanResult = makeResult('clean', 0, 0, [
  { engine: 'Avast', category: 'harmless', result: 'clean' },
  { engine: 'ClamAV', category: 'harmless', result: 'unrated' },
]);
const maliciousResult = makeResult('malicious', 2, 1, [
  { engine: 'Avast', category: 'harmless', result: 'clean' },
  { engine: 'MaliciousEngine', category: 'malicious', result: 'phishing' },
  { engine: 'SuspiciousEngine', category: 'suspicious', result: 'Riskware' },
]);
const suspiciousResult = makeResult('suspicious', 0, 1, [
  { engine: 'Avast', category: 'harmless', result: 'clean' },
  { engine: 'SuspiciousEngine', category: 'suspicious', result: 'phishing' },
  { engine: 'ClamAV', category: 'undetected', result: 'unrated' },
]);

async function configure(page, state) {
  await page.route('**/api/**', (route) => route.abort());
  if (state === 'busy') {
    await page.route('**/api/urls', (route) =>
      route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'rate_limited', message: 'busy', retryAfterSeconds: 30 },
        }),
      }),
    );
    return /The service is busy/;
  }
  if (state === 'error') {
    await page.route('**/api/urls', (route) =>
      route.fulfill({
        status: 502,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'provider_error', message: 'upstream text' } }),
      }),
    );
    return /The scan service is unavailable/;
  }
  if (state === 'done-clean' || state === 'done-suspicious') {
    const result = state === 'done-clean' ? cleanResult : suspiciousResult;
    await page.route('**/api/urls', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ kind: 'result', result }),
      }),
    );
    return state === 'done-clean' ? /Clean/ : /Suspicious/;
  }
  await page.route('**/api/urls', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ kind: 'queued', analysisId: 'analysis-1', pollAfterSeconds: 1 }),
    }),
  );
  if (state === 'scanning') {
    await page.route('**/api/analysis/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ kind: 'pending', status: 'in-progress', pollAfterSeconds: 1 }),
      }),
    );
    return /Scanning\. This can take longer/;
  }
  await page.route('**/api/analysis/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ kind: 'completed', result: maliciousResult }),
    }),
  );
  return /Malicious/;
}

const browser = await chromium.launch();
for (const [name, width, height] of [
  ['360x800', 360, 800],
  ['1280x800', 1280, 800],
]) {
  for (const state of [
    'scanning',
    'done-clean',
    'done-suspicious',
    'done-malicious',
    'busy',
    'error',
  ]) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    const waitFor = await configure(page, state);
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    await page.getByLabel('URL to scan').fill('https://example.com/page');
    await page.getByRole('button', { name: 'Scan URL' }).click();
    await page.getByText(waitFor).first().waitFor({ timeout: 10_000 });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const file = path.join(outputDir, `3b-${name}-${state}.png`);
    await page.screenshot({ path: file, fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    console.log(`${name} ${state}: overflow=${overflow} -> ${file}`);
    await context.close();
  }
}
await browser.close();
