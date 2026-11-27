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

const browser = await chromium.launch();
const viewports = [
  ['360x800', 360, 800],
  ['768x1024', 768, 1024],
  ['1280x800', 1280, 800],
];

for (const [name, width, height] of viewports) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const file = path.join(outputDir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });

  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    h1Count: document.querySelectorAll('h1').length,
    bodyFont: getComputedStyle(document.body).fontFamily,
  }));
  console.log(`${name}: ${JSON.stringify(metrics)} -> ${file}`);

  if (name === '1280x800') {
    const focusOrder = [];
    for (let index = 0; index < 7; index += 1) {
      await page.keyboard.press('Tab');
      focusOrder.push(
        await page.evaluate(() => {
          const element = document.activeElement;
          const style = element ? getComputedStyle(element) : null;
          return {
            tag: element?.tagName ?? '',
            text: element?.textContent?.trim().slice(0, 32) ?? '',
            href: element?.getAttribute('href') ?? '',
            outline: style ? `${style.outlineWidth} ${style.outlineColor}` : '',
          };
        }),
      );
    }
    console.log(`focus order: ${JSON.stringify(focusOrder)}`);
  }

  await context.close();
}

await browser.close();
