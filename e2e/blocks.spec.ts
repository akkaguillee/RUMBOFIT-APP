import { expect, test } from '@playwright/test';
import { dismissCelebration, onboard } from './helpers';

test('a 5/3/1 block sets the week’s loads on its own and can be ended', async ({ page }) => {
  await onboard(page);
  await page.goto('/entreno');
  const card = page.locator('.blocks-card');
  await card.getByRole('button', { name: 'Empezar 5/3/1' }).click();

  const sheet = page.getByRole('dialog', { name: 'Empezar 5/3/1' });
  // Without records there is no suggestion: the person types their maxes.
  await expect(sheet.getByText(/Si no lo sabes, pon un peso que muevas 3–5 veces/)).toBeVisible();
  await sheet.getByRole('button', { name: 'Empezar el bloque' }).click();
  await expect(page.getByText('Indica tu máximo de trabajo en los cuatro levantamientos.')).toBeVisible();
  for (const [lift, kg] of [['Press militar', '50'], ['Peso muerto', '140'], ['Press banca', '80'], ['Sentadilla', '120']] as const) {
    await sheet.getByRole('textbox', { name: lift }).fill(kg);
  }
  await sheet.getByRole('button', { name: 'Empezar el bloque' }).click();
  await dismissCelebration(page);
  await expect(card.getByText('Ciclo 1 · Semana 1 de 4 · 5/5/5+')).toBeVisible();
  await expect(card.locator('.block-maxes li').filter({ hasText: 'Press banca' })).toContainText('80 kg');

  // The bench day starts with 65/75/85 % of 80 kg, then 5 × 10 at 40 kg.
  await page.goto('/entreno?tab=plantillas');
  await page.locator('.workout-card').filter({ hasText: '5/3/1 · Press banca' }).getByRole('button', { name: 'Empezar' }).click();
  await expect(page).toHaveURL(/\/entreno\/sesion/);
  const bench = page.getByRole('table', { name: 'Series de Press banca' }).first();
  await expect(bench.getByRole('textbox', { name: 'Peso en kg, serie 1' })).toHaveValue('52,5');
  await expect(bench.getByRole('textbox', { name: 'Peso en kg, serie 3' })).toHaveValue('67,5');
  await expect(page.getByText(/Semana 5\/5\/5\+: 65\/75\/85 % de tu máximo de trabajo \(80 kg\)/)).toBeVisible();
  const bbb = page.getByRole('table', { name: 'Series de Press banca' }).nth(1);
  await expect(bbb.getByRole('textbox', { name: /Peso en kg/ })).toHaveCount(5);
  await expect(bbb.getByRole('textbox', { name: 'Peso en kg, serie 5' })).toHaveValue('40');

  // Ending the block keeps the routines as ordinary ones.
  await page.goto('/entreno');
  await card.getByRole('button', { name: 'Terminar programa' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Terminar' }).click();
  await expect(card.getByRole('button', { name: 'Empezar 5/3/1' })).toBeVisible();
});
