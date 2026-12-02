import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const VIEWPORTS = [
  { id: '360x800', width: 360, height: 800 },
  { id: '1280x800', width: 1280, height: 800 },
] as const;

async function expectHeadingVisible(page: Page, selector: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.locator(selector).evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return rect.top >= 0 && rect.bottom <= window.innerHeight;
        }),
      { timeout: 5_000 },
    )
    .toBe(true);
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort());
});

test('the header wordmark returns home from both legal pages', async ({ page }) => {
  for (const path of ['/privacy', '/terms']) {
    await page.goto(path);
    await page.getByRole('link', { name: 'Clearscan' }).click();
    await expect(page).toHaveURL((url) => url.pathname === '/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Check any file or URL for malware',
    );
  }
});

test('header section links navigate from the legal pages to the home sections', async ({
  page,
}) => {
  await page.goto('/privacy');
  await page.getByRole('link', { name: 'FAQ' }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/' && url.hash === '#faq');
  await expectHeadingVisible(page, '#faq-heading');

  await page.goto('/terms');
  await page.getByRole('link', { name: 'How it works' }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/' && url.hash === '#how-it-works');
  await expectHeadingVisible(page, '#how-it-works-heading');
});

test('the back-to-home link works from both legal pages', async ({ page }) => {
  for (const path of ['/privacy', '/terms']) {
    await page.goto(path);
    await page.getByRole('link', { name: 'Back to home' }).click();
    await expect(page).toHaveURL((url) => url.pathname === '/');
  }
});

test('the home page header links still work', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'FAQ' }).click();
  await expect(page).toHaveURL((url) => url.hash === '#faq');
  await expectHeadingVisible(page, '#faq-heading');

  await page.getByRole('link', { name: 'How it works' }).click();
  await expect(page).toHaveURL((url) => url.hash === '#how-it-works');
  await expectHeadingVisible(page, '#how-it-works-heading');

  await page.getByRole('link', { name: 'Clearscan' }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('the skip link moves focus to a real target on every page', async ({ page }) => {
  for (const path of ['/', '/privacy', '/terms', '/no-such-page']) {
    await page.goto(path);
    await expect(page.locator('main#main-content')).toHaveCount(1);
    await page.getByRole('link', { name: 'Skip to content' }).focus();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => document.activeElement?.id ?? ''), path).toBe('main-content');
  }
});

test('keyboard-only activation of Back to home lands on the home page', async ({ page }) => {
  await page.goto('/privacy');
  let reached = false;
  for (let index = 0; index < 12; index += 1) {
    await page.keyboard.press('Tab');
    const name = await page.evaluate(() => (document.activeElement?.textContent ?? '').trim());
    if (name === 'Back to home') {
      reached = true;
      break;
    }
  }
  expect(reached).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL((url) => url.pathname === '/');
});

test('the 404 page already links home', async ({ page }) => {
  await page.goto('/no-such-page');
  await expect(page.getByRole('link', { name: 'Return home' })).toHaveAttribute('href', '/');
});

test('legal page screenshots fit at 360x800 and 1280x800', async ({ page }) => {
  mkdirSync('tmp/screenshots', { recursive: true });
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const path of ['/privacy', '/terms']) {
      await page.goto(path);
      const sizes = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(sizes.scrollWidth, `${path} ${viewport.id}`).toBeLessThanOrEqual(sizes.innerWidth);
      await page.screenshot({
        path: `tmp/screenshots/nav-${path.slice(1)}-${viewport.id}.png`,
        fullPage: true,
      });
    }
  }
});
