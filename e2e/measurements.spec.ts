import { expect, test } from '@playwright/test';
import { dateKey, onboard } from './helpers';

test('body measurements: log two days, see the change, set a goal', async ({ page }) => {
  await onboard(page);
  await page.goto('/progresos?tab=medidas');
  await page.getByRole('textbox', { name: 'Fecha' }).fill(dateKey(-14));
  await page.getByRole('textbox', { name: 'Cintura' }).fill('92');
  await page.getByRole('textbox', { name: 'Brazo' }).fill('35,5');
  await page.getByRole('button', { name: 'Guardar medidas' }).click();
  await expect(page.getByText('Medidas guardadas')).toBeVisible();
  await page.getByRole('textbox', { name: 'Fecha' }).fill(dateKey(0));
  await page.getByRole('textbox', { name: 'Cintura' }).fill('89,5');
  await page.getByRole('button', { name: 'Guardar medidas' }).click();
  await expect(page.locator('.measure-stats')).toContainText('89,5 cm');
  await expect(page.locator('.measure-stats')).toContainText('−2,5 cm');
  // Waist-to-height (height 180 cm in the onboarding helper).
  await expect(page.getByText('Tu cintura es el 50 % de tu altura')).toBeVisible();
  await page.getByRole('button', { name: 'Poner un objetivo de cintura' }).click();
  await page.getByRole('textbox', { name: 'Objetivo de cintura' }).fill('85');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.locator('.measure-stats')).toContainText('Faltan 4,5 cm');
  await expect(page.getByRole('listitem').filter({ hasText: 'Brazo 35,5 cm' })).toBeVisible();
});
