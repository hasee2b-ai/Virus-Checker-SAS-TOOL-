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
const ID = 'file-analysis-1';

function result(verdict, detections) {
  return {
    analysisId: ID,
    verdict,
    detections,
    suspiciousCount: 0,
    totalEngines: 3,
    engines: [
      { engine: 'Avast', category: 'harmless', result: 'clean' },
      { engine: 'MaliciousEngine', category: 'malicious', result: 'phishing' },
    ],
    details: {
      kind: 'file',
      name: 'server-name.txt',
      size: 3,
      mimeType: 'text/plain',
      sha256: HASH,
      sha1: null,
      md5: null,
    },
    permalink: null,
  };
}

async function configure(page, state) {
  if (state === 'hashing') {
    await page.route('**/api/files/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 10_000));
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    return { wait: /Reading big.bin/, content: Buffer.alloc(12 * 1024 * 1024), name: 'big.bin' };
  }
  if (state === 'done-found') {
    await page.route('**/api/files/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ kind: 'found', result: result('clean', 0) }),
      }),
    );
    return { wait: /Clean/, content: 'abc', name: 'sample.txt' };
  }
  await page.route('**/api/files/**', (route) =>
    route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'not_found', message: 'no report' } }),
    }),
  );
  if (state === 'confirm' || state === 'too-large' || state === 'cancel') {
    return {
      wait: state === 'too-large' ? /can't be uploaded here/ : /no report for/,
      content: state === 'too-large' ? Buffer.alloc(4 * 1024 * 1024 + 1) : 'abc',
      name: state === 'too-large' ? 'big.bin' : 'sample.txt',
    };
  }
  await page.route('**/api/files', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ kind: 'queued', analysisId: ID, pollAfterSeconds: 1, sha256: HASH }),
    }),
  );
  let polls = 0;
  await page.route('**/api/analysis/**', (route) => {
    polls += 1;
    const body =
      polls === 1
        ? { kind: 'pending', status: 'in-progress', pollAfterSeconds: 1 }
        : { kind: 'completed', result: result('malicious', 1) };
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });
  return { wait: /no report for/, content: 'abc', name: 'sample.txt' };
}

const browser = await chromium.launch();
for (const [name, width, height] of [
  ['360x800', 360, 800],
  ['1280x800', 1280, 800],
]) {
  for (const state of ['idle', 'hashing', 'confirm', 'too-large', 'done-found', 'done-uploaded']) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    const setup = await configure(page, state);
    await page.goto(base, { waitUntil: 'networkidle' });

    if (state !== 'idle') {
      await page.getByLabel('Choose a file').setInputFiles({
        name: setup.name,
        mimeType: 'text/plain',
        buffer: typeof setup.content === 'string' ? Buffer.from(setup.content) : setup.content,
      });
      await page.getByText(setup.wait).first().waitFor({ timeout: 15_000 });
      if (state === 'done-uploaded') {
        await page.getByRole('button', { name: 'Upload and scan' }).click();
        await page
          .getByText(/Malicious/)
          .first()
          .waitFor({ timeout: 15_000 });
      }
    }
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const file = path.join(output, `4d-${name}-${state}.png`);
    await page.screenshot({ path: file, fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    console.log(`${name} ${state}: overflow=${overflow} -> ${file}`);
    await context.close();
  }
}
await browser.close();
