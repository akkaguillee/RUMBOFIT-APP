import { expect, test } from '@playwright/test';
import { dismissCelebration, onboard } from './helpers';

test('weekly review with Rumbi', async ({ page }) => {
  await onboard(page);
  // From Friday to Monday the review is waiting on Inicio.
  const weekday = (new Date().getDay() + 6) % 7;
  if ([4, 5, 6, 0].includes(weekday)) {
    await page.goto('/');
    await page.getByRole('link', { name: /Revisión semanal/ }).click();
    await expect(page).toHaveURL(/tab=semana/);
  } else {
    await page.goto('/progresos?tab=semana');
  }
  const card = page.locator('.checkin-card');
  await expect(card.getByText('Sesiones')).toBeVisible();
  const save = card.getByRole('button', { name: 'Guardar y ver qué dice Rumbi' });
  await expect(save).toBeDisabled();
  await card.getByRole('radiogroup', { name: '¿Cómo has dormido?' }).getByRole('radio', { name: /Fatal/ }).click();
  await card.getByRole('radiogroup', { name: '¿Qué tal de energía?' }).getByRole('radio', { name: /Baja/ }).click();
  await card.getByRole('radiogroup', { name: '¿Y de estrés?' }).getByRole('radio', { name: /Mucho/ }).click();
  await card.getByRole('textbox', { name: /Algo que destacar/ }).fill('Semana de exámenes');
  await save.click();
  await dismissCelebration(page);
  await expect(card.getByText(/Has dormido poco/)).toBeVisible();
  await expect(card.getByText(/más suave/)).toBeVisible();
  await expect(card.getByText('«Semana de exámenes»', { exact: false })).toBeVisible();
  await expect(page.locator('.checkin-history li')).toHaveCount(1);

  // Editing keeps one review per week.
  await card.getByRole('button', { name: 'Editar la revisión' }).click();
  await card.getByRole('radiogroup', { name: '¿Cómo has dormido?' }).getByRole('radio', { name: /Genial/ }).click();
  await card.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(card.getByText(/Sueño: Genial/)).toBeVisible();
  await expect(page.locator('.checkin-history li')).toHaveCount(1);

  // Done: no more reminder on Inicio.
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Revisión semanal/ })).toHaveCount(0);
});
