import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const base = 'http://127.0.0.1:3000';
const output = path.resolve('tmp/screenshots');
fs.mkdirSync(output, { recursive: true });

for (let attempt = 0; attempt < 60; attempt += 1) {
  try {
    if ((await fetch(base)).ok) {
      break;
    }
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

const HASH = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

function result(verdict, detections, suspiciousCount, details) {
  return {
    analysisId: 'analysis-1',
    verdict,
    detections,
    suspiciousCount,
    totalEngines: 93,
    engines: [
      { engine: 'Avast', category: 'harmless', result: 'clean' },
      { engine: 'MaliciousEngine', category: 'malicious', result: 'phishing' },
      { engine: 'SuspiciousEngine', category: 'suspicious', result: 'Riskware' },
    ],
    details,
    permalink: null,
  };
}

async function configure(page, state) {
  if (state === 'suspicious-url') {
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
          result: result('suspicious', 0, 3, {
            kind: 'url',
            url: 'https://example.com/page',
            finalUrl: null,
          }),
        }),
      }),
    );
    return /Suspicious/;
  }
  await page.route('**/api/files/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        kind: 'found',
        result: result('malicious', 2, 0, {
          kind: 'file',
          name: 'sample.txt',
          size: 3,
          mimeType: 'text/plain',
          sha256: HASH,
          sha1: 'b'.repeat(40),
          md5: 'c'.repeat(32),
        }),
      }),
    }),
  );
  return /Malicious/;
}

const browser = await chromium.launch();
for (const [name, width, height] of [
  ['360x800', 360, 800],
  ['1280x800', 1280, 800],
]) {
  for (const state of ['suspicious-url', 'malicious-file']) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    const waitFor = await configure(page, state);
    await page.goto(base, { waitUntil: 'networkidle' });

    if (state === 'suspicious-url') {
      await page.getByLabel('URL or file hash').fill('https://example.com/page');
      await page.getByRole('button', { name: 'Check' }).click();
    } else {
      await page.getByLabel('Choose a file').setInputFiles({
        name: 'sample.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('abc'),
      });
    }
    await page.getByText(waitFor).first().waitFor({ timeout: 10_000 });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const file = path.join(output, `4f-${name}-${state}.png`);
    await page.screenshot({ path: file, fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    console.log(`${name} ${state}: overflow=${overflow} -> ${file}`);
    await context.close();
  }
}
await browser.close();
