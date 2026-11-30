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

const HASH = 'a'.repeat(64);
const found = {
  kind: 'found',
  result: {
    analysisId: HASH,
    verdict: 'clean',
    detections: 0,
    suspiciousCount: 0,
    totalEngines: 3,
    engines: [
      { engine: 'Avast', category: 'harmless', result: 'clean' },
      { engine: 'ClamAV', category: 'undetected', result: null },
    ],
    details: {
      kind: 'file',
      name: 'file',
      size: 2048,
      mimeType: 'text/plain',
      sha256: HASH,
      sha1: null,
      md5: null,
    },
    permalink: null,
  },
};

async function configure(page, state) {
  if (state === 'invalid') {
    return;
  }
  await page.route('**/api/files/**', (route) =>
    route.fulfill({
      status: state === 'hash-not-found' ? 404 : 200,
      contentType: 'application/json',
      body: JSON.stringify(
        state === 'hash-not-found' ? { error: { code: 'not_found', message: 'no report' } } : found,
      ),
    }),
  );
}

const browser = await chromium.launch();
for (const [name, width, height] of [
  ['360x800', 360, 800],
  ['1280x800', 1280, 800],
]) {
  for (const state of ['idle', 'done-hash', 'hash-not-found', 'invalid']) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    await configure(page, state);
    await page.goto(base, { waitUntil: 'networkidle' });

    if (state !== 'idle') {
      await page.getByLabel('URL or file hash').fill(state === 'invalid' ? 'example.com' : HASH);
      await page.getByRole('button', { name: 'Check' }).click();
      if (state === 'done-hash') {
        await page.getByText(/Found by hash lookup/).waitFor({ timeout: 10_000 });
      } else if (state === 'hash-not-found') {
        await page.getByText(/VirusTotal has no report for this hash/).waitFor({ timeout: 10_000 });
      } else {
        await page.locator('#scan-query-error').waitFor({ timeout: 10_000 });
      }
    }
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const file = path.join(output, `4e-${name}-${state}.png`);
    await page.screenshot({ path: file, fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    console.log(`${name} ${state}: overflow=${overflow} -> ${file}`);
    await context.close();
  }
}
await browser.close();
