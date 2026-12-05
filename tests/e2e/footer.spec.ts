import { expect, test } from '@playwright/test';

interface CanvasSnapshot {
  readonly width: number;
  readonly height: number;
  readonly data: string;
  readonly scrollWidth: number;
  readonly innerWidth: number;
}

test('the footer wordmark draws and animates without horizontal overflow', async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort());
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');

  const mark = page.getByRole('img', { name: 'CLEARSCAN' });
  const canvas = mark.locator('canvas');
  await expect(mark).toBeVisible();
  await expect(canvas).toBeVisible();
  await mark.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);

  const read = (): Promise<CanvasSnapshot> =>
    canvas.evaluate((element) => {
      const drawing = element as HTMLCanvasElement;
      const box = drawing.getBoundingClientRect();
      return {
        width: Math.round(box.width),
        height: Math.round(box.height),
        data: drawing.toDataURL(),
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      };
    });

  const initial = await read();
  const expectedHeight = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    probe.style.height = 'var(--footer-mark-height)';
    document.body.append(probe);
    const height = probe.getBoundingClientRect().height;
    probe.remove();
    return height;
  });
  expect(initial.width).toBeGreaterThan(200);
  expect(initial.height).toBeGreaterThan(30);
  expect(expectedHeight).toBeGreaterThan(30);
  expect(Math.abs(initial.height - expectedHeight)).toBeLessThanOrEqual(2);
  expect(initial.scrollWidth).toBeLessThanOrEqual(initial.innerWidth);

  await page.waitForTimeout(600);
  const swept = await read();
  expect(swept.data).not.toBe(initial.data);

  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(250);
    const hovered = await read();
    expect(hovered.data).not.toBe(swept.data);
  }
});
