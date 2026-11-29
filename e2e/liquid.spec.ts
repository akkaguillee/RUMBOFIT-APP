import { devices, expect, test } from '@playwright/test';
import { onboard } from './helpers';

/**
 * Liquid glass (liquid-glass-react): what is behind bent like through a drop
 * of water where the browser can draw it (Chromium), frosted elsewhere
 * (Safari / iPhone); always one rim and the morph.
 */

test('iPhone: the library glass, frosted instead of bent, with a single rim and the morph', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'the mobile project emulates an iPhone');
  await onboard(page);
  const panel = page.locator('.tabbar__panel');
  await expect(panel).toHaveAttribute('data-liquid', 'on');
  await expect(panel.locator('.lq-layer').first()).toHaveAttribute('data-bend', 'off');
  // Safari can't bend the backdrop: no SVG filter there, only the frost.
  const warp = panel.locator('.lq-layer > .lq-glass .glass__warp').first();
  expect(await warp.evaluate((e) => getComputedStyle(e).filter)).toBe('none');
  expect(await warp.evaluate((e) => getComputedStyle(e).backdropFilter)).toContain('blur');
  // One rim: the bar's own border and inner lines are gone.
  expect(await panel.evaluate((e) => getComputedStyle(e).boxShadow)).toBe('none');
  expect(await panel.evaluate((e) => getComputedStyle(e, '::before').content)).toBe('none');
});

test('morph: pressed with a finger the glass leans and stretches, then springs back', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'touch');
  await onboard(page);
  const btn = page.locator('.topbar .theme-toggle');
  await expect(btn).toHaveAttribute('data-liquid', 'on');
  const box = (await btn.boundingBox())!;
  await btn.evaluate((el, p) => el.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', clientX: p.x, clientY: p.y, bubbles: true })), { x: box.x + box.width - 4, y: box.y + box.height / 2 });
  await expect.poll(() => btn.evaluate((e) => (e as HTMLElement).style.scale)).not.toBe('');
  const [sx, sy] = (await btn.evaluate((e) => (e as HTMLElement).style.scale)).split(' ').map(Number);
  expect(sx).toBeGreaterThan(sy); // pressed on its right edge: wider than tall
  expect(await btn.evaluate((e) => parseFloat((e as HTMLElement).style.translate))).toBeGreaterThan(0);
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', bubbles: true })));
  await expect.poll(() => btn.evaluate((e) => (e as HTMLElement).style.scale), { timeout: 3000 }).toBe('');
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
