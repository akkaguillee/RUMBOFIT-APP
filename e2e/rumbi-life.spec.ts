import { expect, test } from '@playwright/test';
import { onboard } from './helpers';

/**
 * Rumbi's life: left alone, the floating Rumbi does things on his own (the
 * ball, a nap, jumps…); he stops as soon as the person uses the app, and
 * never moves with reduced motion.
 */

test('left alone, Rumbi gets up to something; scrolling stops him at once', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'once is enough');
  test.setTimeout(90_000);
  await onboard(page);
  const fab = page.getByRole('button', { name: /Abrir a Rumbi/ });
  await expect(fab).toBeVisible();
  // Nobody touches anything: within a few seconds he starts a pastime.
  const life = page.locator('.rumbi-life[data-moment]');
  await expect(life).toHaveCount(1, { timeout: 25_000 });
  const moment = await life.getAttribute('data-moment');
  expect(['ball', 'look', 'nap', 'jump', 'run', 'hum', 'low']).toContain(moment);
  // The person starts reading: he stops.
  await page.mouse.move(600, 400);
  await page.mouse.wheel(0, 300);
  await expect(life).toHaveCount(0);
  // And a tap on him still opens his panel, with an enthusiastic hello.
  await page.mouse.wheel(0, -300);
  await fab.click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('with reduced motion he stays still', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'once is enough');
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await onboard(page);
  await expect(page.getByRole('button', { name: /Abrir a Rumbi/ })).toBeVisible();
  await page.waitForTimeout(16_000);
  await expect(page.locator('.rumbi-life')).toHaveCount(0);
});
