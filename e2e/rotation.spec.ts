import { expect, test } from '@playwright/test';
import { dismissCelebration, onboard } from './helpers';

test('rotation A/B, moving today, favourites and folders', async ({ page }) => {
  await onboard(page);
  // Two real routines from a starter plan.
  await page.goto('/entreno/coach');
  await page.getByRole('button', { name: /Planes de inicio/ }).first().click();
  await page.getByRole('button', { name: /Fuerza 5×5/ }).click();
  const card = page.locator('.coach-plan').last();
  await card.getByRole('button', { name: 'Guardar plan' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar plan' }).click();
  await dismissCelebration(page);
  await expect(card.getByText('Guardado en tu entreno')).toBeVisible();

  // Weekly plan: move today's session if today is a training day.
  await page.goto('/entreno');
  const move = page.getByRole('button', { name: 'Mover a otro día' });
  if (await move.isVisible()) {
    await move.click();
    await page.getByRole('dialog', { name: 'Mover la sesión de hoy' }).getByRole('button').nth(1).click();
    await expect(page.getByText(/Sesión movida al/)).toBeVisible();
    await expect(page.getByText('Día de descanso')).toBeVisible();
  }

  // Rotation: A then B, whatever the day.
  await page.getByRole('radio', { name: 'Rotación A, B, C…' }).click();
  await expect(page.getByRole('heading', { name: 'Rotación de rutinas' })).toBeVisible();
  for (const name of ['5×5 · A', '5×5 · B']) {
    await page.getByRole('combobox', { name: 'Añadir una rutina' }).selectOption({ label: name });
    await page.getByRole('button', { name: 'Añadir a la rotación' }).click();
  }
  const items = page.locator('.rotation__item');
  await expect(items).toHaveCount(2);
  await expect(items.first()).toHaveAttribute('data-next', 'true');
  await expect(page.locator('.today').getByText('5×5 · A').first()).toBeVisible();
  await page.getByRole('button', { name: 'Bajar 5×5 · A' }).click();
  await expect(items.first()).toContainText('5×5 · B');

  // Plantillas: favourite and folder.
  await page.goto('/entreno?tab=plantillas');
  await page.getByRole('button', { name: 'Marcar 5×5 · B como favorita' }).click();
  await page.getByRole('button', { name: 'Carpeta de 5×5 · A' }).click();
  await page.getByRole('combobox', { name: 'Nombre de la carpeta' }).fill('Fuerza');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await page.getByRole('radio', { name: 'Favoritas' }).click();
  await expect(page.locator('.workout-card')).toHaveCount(1);
  await expect(page.locator('.workout-card')).toContainText('5×5 · B');
  await page.getByRole('radio', { name: 'Fuerza' }).click();
  await expect(page.locator('.workout-card')).toHaveCount(1);
  await expect(page.locator('.workout-card')).toContainText('5×5 · A');
});
