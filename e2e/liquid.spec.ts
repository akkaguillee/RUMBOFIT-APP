import { devices, expect, test } from '@playwright/test';
import { onboard } from './helpers';

/**
 * Liquid glass (liquid-glass-react): real refraction where the browser can
 * draw it (Chromium), RUMBO's CSS glass elsewhere (Safari / iPhone).
 */

test('iPhone: no refraction layer, the bars keep their CSS glass', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'the mobile project emulates an iPhone');
  await onboard(page);
  const panel = page.locator('.tabbar__panel');
  await expect(panel).toBeVisible();
  await page.waitForTimeout(400);
  await expect(page.locator('.lq-glass')).toHaveCount(0);
  await expect(panel).not.toHaveAttribute('data-liquid', 'on');
  expect(await panel.evaluate((e) => getComputedStyle(e).backdropFilter)).toContain('blur');
});

test.describe('Android Chrome', () => {
  const { defaultBrowserType: _ignored, ...pixel } = devices['Pixel 7'];
  test.use({ ...pixel });

  test('tab bar, top buttons and Rumbi are liquid glass; the lens glides and stretches', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'once is enough');
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await onboard(page);
    const panel = page.locator('.tabbar__panel');
    await expect(panel).toHaveAttribute('data-liquid', 'on');
    await expect(page.locator('.topbar .theme-toggle')).toHaveAttribute('data-liquid', 'on');
    await expect(page.locator('.rumbi-fab__disc')).toHaveAttribute('data-liquid', 'on');
    // The glass really bends what is behind: an SVG displacement filter on a backdrop that reaches the page.
    const warp = panel.locator('.lq-layer > .lq-glass .glass__warp').first();
    expect(await warp.evaluate((e) => getComputedStyle(e).filter)).toMatch(/^url\(/);
    expect(await panel.evaluate((e) => getComputedStyle(e).isolation)).toBe('auto');

    const lens = page.locator('.tab-lens');
    await expect(lens).toHaveAttribute('style', /--i: 0/);
    await page.locator('nav.tabbar').getByRole('link', { name: /Hábitos/ }).click();
    await expect(page).toHaveURL(/\/habitos/);
    await expect(lens).toHaveAttribute('style', /--i: 3/);
    // Stretched on the way (a drop, not a sliding block).
    expect(await page.locator('.tab-lens__drop').evaluate((e) => e.getAnimations().length)).toBeGreaterThan(0);

    // The glass sits behind the content: taps still land.
    await page.locator('.topbar .theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(errors).toEqual([]);
  });

  test('«Efectos ligeros» turns the refraction off', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'once is enough');
    await onboard(page);
    await expect(page.locator('.tabbar__panel')).toHaveAttribute('data-liquid', 'on');
    await page.evaluate(() => document.documentElement.classList.add('lite'));
    await expect(page.locator('.tabbar__panel')).not.toHaveAttribute('data-liquid', 'on');
    await expect(page.locator('.lq-glass')).toHaveCount(0);
  });
});

test('desktop Chrome: side panel and top buttons are liquid glass', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'desktop layout');
  await onboard(page);
  await expect(page.locator('.sidebar__panel')).toHaveAttribute('data-liquid', 'on');
  await expect(page.locator('.topbar .accent-btn')).toHaveAttribute('data-liquid', 'on');
  await page.locator('.sidebar').getByRole('link', { name: 'Hábitos' }).click();
  await expect(page).toHaveURL(/\/habitos/);
});
