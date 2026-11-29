import { expect, test } from '@playwright/test';
import { dismissCelebration, onboard } from './helpers';

test('plate calculator with my bars and my plates', async ({ page }) => {
  await onboard(page);
  await page.goto('/entreno/coach');
  await page.getByRole('button', { name: /Planes de inicio/ }).first().click();
  await page.getByRole('button', { name: /Fuerza 5×5/ }).click();
  const card = page.locator('.coach-plan').last();
  await card.getByRole('button', { name: 'Guardar plan' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar plan' }).click();
  await dismissCelebration(page);
  await page.goto('/entreno?tab=plantillas');
  await page.locator('.workout-card').filter({ hasText: '5×5 · A' }).getByRole('button', { name: 'Empezar' }).click();
  await page.getByRole('button', { name: 'Discos' }).first().click();

  const sheet = page.getByRole('dialog', { name: 'Discos por lado' });
  await sheet.getByRole('textbox', { name: 'Peso total' }).fill('100');
  await expect(sheet.getByText('En cada lado:')).toBeVisible();
  await expect(sheet.locator('.plates__list')).toHaveText('25 kg15 kg');

  // A home setup: one pair of 20 and one of 10, nothing else.
  await sheet.getByRole('button', { name: /Mis discos/ }).click();
  for (const [plate, pairs] of [['25', 'No tengo'], ['20', '1 par'], ['15', 'No tengo'], ['10', '1 par'], ['5', 'No tengo'], ['2,5', 'No tengo'], ['1,25', 'No tengo']] as const) {
    await sheet.getByRole('combobox', { name: `Pares de discos de ${plate} kg` }).selectOption({ label: pairs });
  }
  await expect(sheet.getByText('Con tus discos no llegas a 100 kg justos. Lo más cercano:')).toBeVisible();
  await expect(sheet.getByRole('radio', { name: '80 kg' })).toBeChecked();
  await expect(sheet.locator('.plates__list')).toHaveText('20 kg10 kg');

  // An EZ bar that weighs 8 kg here: 48 kg is a 20 each side.
  await sheet.getByRole('radio', { name: /Barra Z/ }).click();
  const barKg = sheet.getByRole('textbox', { name: /Peso de la barra/ });
  await barKg.fill('8');
  await barKg.blur();
  await expect(sheet.getByRole('radio', { name: /Barra Z/ })).toContainText('8 kg');
  await sheet.getByRole('textbox', { name: 'Peso total' }).fill('48');
  await expect(sheet.locator('.plates__list')).toHaveText('20 kg');

  // Remembered next time.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Discos' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Discos por lado' }).getByRole('radio', { name: /Barra Z/ })).toHaveAttribute('aria-checked', 'true');
});
