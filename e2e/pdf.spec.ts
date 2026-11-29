import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { dismissCelebration, onboard } from './helpers';

/** Waits for the sheet to finish the PDF, downloads it and checks it is a real PDF. */
async function downloadPdf(page: Page, sheetName: string) {
  const sheet = page.getByRole('dialog', { name: sheetName });
  await expect(sheet.getByText(/páginas? · A4 · \d+ KB/)).toBeVisible({ timeout: 20_000 });
  const share = sheet.getByRole('button', { name: 'Descargar PDF' });
  const button = (await share.count()) ? share : sheet.getByRole('button', { name: 'Descargar', exact: true });
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toMatch(/-rumbo\.pdf$/);
  const bytes = readFileSync((await download.path())!);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(20_000);
  await expect(sheet).toHaveCount(0);
  return download.suggestedFilename();
}

test('plan and routine PDFs are made on the device and downloaded', async ({ page }) => {
  await onboard(page);
  await page.goto('/entreno/coach');
  await page.getByRole('button', { name: /Planes de inicio/ }).first().click();
  await page.getByRole('button', { name: /Fuerza 5×5/ }).click();
  const card = page.locator('.coach-plan').last();

  // The coach's proposal, before saving it.
  await card.getByRole('button', { name: 'Guardar en PDF' }).click();
  expect(await downloadPdf(page, 'Plan en PDF')).toBe('fuerza-5x5-rumbo.pdf');

  await card.getByRole('button', { name: 'Guardar plan' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar plan' }).click();
  await dismissCelebration(page);
  await expect(card.getByText('Guardado en tu entreno')).toBeVisible();

  // The saved plan, from Entreno › Plan.
  await page.goto('/entreno');
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  await downloadPdf(page, 'Plan en PDF');

  // One routine, without the boxes to tick.
  await page.goto('/entreno?tab=plantillas');
  await page.getByRole('button', { name: 'PDF de 5×5 · A' }).click();
  const sheet = page.getByRole('dialog', { name: 'Rutina en PDF' });
  await expect(sheet.getByText(/páginas? · A4/)).toBeVisible({ timeout: 20_000 });
  await sheet.getByRole('switch', { name: 'Casillas para marcar series' }).click();
  await expect(sheet.getByRole('switch', { name: 'Casillas para marcar series' })).toHaveAttribute('aria-checked', 'false');
  expect(await downloadPdf(page, 'Rutina en PDF')).toBe('5x5-a-rumbo.pdf');
});
