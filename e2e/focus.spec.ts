import { expect, test } from '@playwright/test';
import { onboard } from './helpers';

test('focus mode shows one exercise at a time; swiping a set copies or deletes it', async ({ page }) => {
  await onboard(page);
  await page.goto('/entreno');
  await page.getByRole('button', { name: /Entrenamiento libre|Empezar sesión/ }).first().click();
  await page.getByRole('button', { name: 'Añadir ejercicio' }).first().click();
  await page.getByRole('button', { name: /^Press banca Pecho/ }).click();
  await page.getByRole('button', { name: /^Remo con barra Espalda/ }).click();
  await page.getByRole('button', { name: /^Añadir \(2\)/ }).click();

  await page.getByRole('switch', { name: 'Modo concentración' }).click();
  await expect(page.getByRole('region', { name: 'Press banca' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Remo con barra' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.getByRole('region', { name: 'Remo con barra' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Press banca' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Anterior' }).click();

  // Swipe right copies the set; swipe left deletes it, with undo.
  const bench = page.getByRole('region', { name: 'Press banca' });
  const rows = bench.locator('.set-row:not(.set-row--head)');
  const before = await rows.count();
  // A finger swipe (pointer events of type touch).
  const drag = async (dx: number) => {
    const row = rows.first();
    const box = (await row.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const ev = (clientX: number) => ({ pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientX, clientY: y, bubbles: true });
    await row.dispatchEvent('pointerdown', ev(x));
    for (let i = 1; i <= 6; i++) await row.dispatchEvent('pointermove', ev(x + (dx * i) / 6));
    await row.dispatchEvent('pointerup', ev(x + dx));
  };
  await drag(160);
  await expect(rows).toHaveCount(before + 1);
  await drag(-160);
  await expect(rows).toHaveCount(before);
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(rows).toHaveCount(before + 1);
});
