import { expect, test } from '@playwright/test';
import { dateKey, onboard } from './helpers';

// A tiny valid PNG: decoding and the on-device reduction run for real.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('progress photos: add two, compare before and after, delete one', async ({ page }) => {
  await onboard(page);
  await page.goto('/progresos?tab=fotos');
  await expect(page.getByText('Se guardan solo en este dispositivo')).toBeVisible();
  const input = page.locator('input[type=file][accept="image/*"]');
  await page.getByRole('textbox', { name: 'Fecha' }).fill(dateKey(-30));
  await input.setInputFiles({ name: 'antes.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByText('Foto de frente guardada')).toBeVisible();
  await page.getByRole('textbox', { name: 'Fecha' }).fill(dateKey(0));
  await input.setInputFiles({ name: 'despues.png', mimeType: 'image/png', buffer: PNG });
  const slider = page.getByRole('slider', { name: 'Deslizar para comparar antes y después' });
  await expect(slider).toBeVisible();
  await expect(page.getByText('30 días entre las dos fotos.')).toBeVisible();
  await slider.fill('20');
  await expect(page.locator('.photo-compare')).toHaveAttribute('style', /--split: 20%/);
  await page.getByRole('button', { name: /Ver la foto de frente del/ }).first().click();
  await page.getByRole('button', { name: 'Eliminar esta foto' }).click();
  await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
  await expect(page.getByText('Añade otra foto de frente para compararlas.')).toBeVisible();
});
