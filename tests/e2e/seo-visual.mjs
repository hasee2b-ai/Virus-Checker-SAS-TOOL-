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

const browser = await chromium.launch();
for (const [name, width, height] of [
  ['360x800', 360, 800],
  ['1280x800', 1280, 800],
]) {
  for (const [state, url] of [
    ['privacy', `${base}/privacy`],
    ['terms', `${base}/terms`],
    ['not-found', `${base}/no-such-page`],
  ]) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const file = path.join(output, `5a-${name}-${state}.png`);
    await page.screenshot({ path: file, fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    console.log(`${name} ${state}: overflow=${overflow} -> ${file}`);
    await context.close();
  }
}

const page = await browser.newPage();
await page.goto(base, { waitUntil: 'networkidle' });
const href = await page.locator('head meta[property="og:image"]').getAttribute('content');
if (!href) {
  throw new Error('og:image not found');
}
const image = await page.request.get(new URL(new URL(href).pathname, base).toString());
const imagePath = path.join(output, '5a-opengraph.png');
fs.writeFileSync(imagePath, await image.body());
console.log(`og image ${image.status()}: ${imagePath}`);
await browser.close();
