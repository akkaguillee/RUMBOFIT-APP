import { expect, test } from '@playwright/test';
import { dateKey, dismissCelebration, onboard } from './helpers';

test('training diary: notes by session and week, with search', async ({ page }) => {
  await onboard(page);
  const csv = [
    'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
    `${dateKey(-1)} 07:00:00,Pierna,3600,Squat (Barbell),1,100,5,0,0,,,`,
    `${dateKey(-9)} 07:00:00,Torso,3000,Bench Press (Barbell),1,80,5,0,0,,,`,
  ].join('\n');
  await page.goto('/entreno?tab=historial');
  await page.getByRole('button', { name: 'Importar de Strong, Hevy o FitNotes' }).click();
  await page.getByRole('dialog', { name: 'Importar historial' }).locator('input[type=file]').setInputFiles({ name: 's.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('button', { name: 'Importar 2 sesiones' }).click();
  await dismissCelebration(page);

  await page.goto('/entreno?tab=diario');
  await expect(page.locator('.journal-week')).toHaveCount(2);
  const pierna = page.locator('.journal-session').filter({ hasText: 'Pierna' });
  await pierna.getByRole('button', { name: 'Añadir nota' }).click();
  await pierna.getByRole('textbox', { name: 'Nota de la sesión' }).fill('La rodilla bien, por fin sin molestias');
  await pierna.getByRole('button', { name: 'Guardar' }).click();
  await expect(pierna.getByText('«La rodilla bien, por fin sin molestias»')).toBeVisible();

  await page.getByRole('searchbox', { name: 'Buscar en el diario' }).fill('rodilla');
  await expect(page.locator('.journal-session')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Buscar en el diario' }).fill('natación');
  await expect(page.getByText('Nada en el diario menciona «natación».')).toBeVisible();
});
