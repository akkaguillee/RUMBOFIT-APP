import { readFileSync } from 'node:fs';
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

test('evolution PDF: made on the device from the chosen dates, nothing uploaded', async ({ page, baseURL }) => {
  await onboard(page);
  await page.goto('/progresos?tab=fotos');
  const input = page.locator('input[type=file][accept="image/*"]');
  for (const days of [-14, 0]) {
    await page.getByRole('textbox', { name: 'Fecha' }).fill(dateKey(days));
    await input.setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByText('Foto de frente guardada').last()).toBeVisible();
  }
  const sent: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith(baseURL!) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) sent.push(r.url());
  });

  await page.getByRole('button', { name: 'Exportar PDF' }).click();
  const sheet = page.getByRole('dialog', { name: 'Tu evolución en PDF' });
  await expect(sheet.getByText(/páginas? · A4 · \d+ KB/)).toBeVisible({ timeout: 20_000 });
  const dates = sheet.getByRole('group', { name: 'Fechas en el PDF' }).getByRole('button');
  await expect(dates).toHaveCount(2);
  await expect(dates.first()).toHaveAttribute('aria-pressed', 'true');

  // Leaving a date out makes it again; the last date can't be left out.
  await dates.first().click();
  await expect(dates.first()).toHaveAttribute('aria-pressed', 'false');
  await expect(sheet.getByText(/^1 de 2 · 1 foto\./)).toBeVisible();
  await expect(dates.last()).toBeDisabled();
  await dates.first().click();
  await expect(sheet.getByText(/^Todas · 2 fotos\./)).toBeVisible();
  await expect(sheet.getByText(/páginas? · A4 · \d+ KB/)).toBeVisible({ timeout: 20_000 });

  const share = sheet.getByRole('button', { name: 'Descargar PDF' });
  const button = (await share.count()) ? share : sheet.getByRole('button', { name: 'Descargar', exact: true });
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toBe(`evolucion-${dateKey(0)}-rumbo.pdf`);
  const bytes = readFileSync((await download.path())!);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(20_000);
  expect(sent).toEqual([]);
});
