import { expect, test } from '@playwright/test';
import { dateKey, dismissCelebration, onboard } from './helpers';

test('muscle map: recovering and neglected muscles', async ({ page }) => {
  await onboard(page);
  // A bench session yesterday, imported like any other history.
  const csv = [
    'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
    ...[1, 2, 3, 4].map((n) => `${dateKey(-1)} 07:00:00,Pecho,3600,Bench Press (Barbell),${n},60,8,0,0,,,`),
  ].join('\n');
  await page.goto('/entreno?tab=historial');
  await page.getByRole('button', { name: 'Importar de Strong, Hevy o FitNotes' }).click();
  await page.getByRole('dialog', { name: 'Importar historial' }).locator('input[type=file]').setInputFiles({ name: 's.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('button', { name: 'Importar 1 sesión' }).click();
  await expect(page.getByText('1 sesión importada')).toBeVisible();
  await dismissCelebration(page);
  await page.goto('/entreno?tab=stats');
  await page.getByRole('radio', { name: 'Recuperación' }).click();
  await expect(page.locator('.state-list').getByRole('button', { name: 'Pectorales' })).toBeVisible();
  await page.locator('.state-list').getByRole('button', { name: 'Pectorales' }).click();
  await expect(page.getByText(/Pectorales: se recupera, unas \d+ h más/)).toBeVisible();
  await page.getByRole('radio', { name: 'Olvidados' }).click();
  await expect(page.locator('.state-list').getByRole('button', { name: 'Gemelos y sóleo' })).toBeVisible();
  await expect(page.locator('.state-list').getByRole('button', { name: 'Pectorales' })).toHaveCount(0);
});
