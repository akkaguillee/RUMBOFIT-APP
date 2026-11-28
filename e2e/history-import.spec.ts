import { expect, test } from '@playwright/test';
import { dismissCelebration, onboard } from './helpers';

const STRONG = [
  'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
  '2026-01-05 18:30:00,Pecho y tríceps,3720,Bench Press (Barbell),W,40,10,0,0,,,',
  '2026-01-05 18:30:00,Pecho y tríceps,3720,Bench Press (Barbell),1,80,5,0,0,,,8',
  '2026-01-05 18:30:00,Pecho y tríceps,3720,Bench Press (Barbell),Rest Timer,0,0,0,90,,,',
  '2026-01-05 18:30:00,Pecho y tríceps,3720,Zercher Pogo Hops,1,0,12,0,0,,,',
  '2026-01-08 07:00:00,Pierna,1h 5m,Squat (Barbell),1,100,5,0,0,,,',
].join('\n');

test('imports the history exported from Strong, once', async ({ page }) => {
  await onboard(page);
  await page.goto('/entreno?tab=historial');
  await page.getByRole('button', { name: 'Importar de Strong, Hevy o FitNotes' }).click();
  const sheet = page.getByRole('dialog', { name: 'Importar historial' });
  await expect(sheet.getByText('El archivo se lee en este dispositivo')).toBeVisible();
  await sheet.locator('input[type=file]').setInputFiles({ name: 'strong.csv', mimeType: 'text/csv', buffer: Buffer.from(STRONG) });
  await expect(sheet.getByText('2 sesiones', { exact: true })).toBeVisible();
  await expect(sheet.getByText('Se creará 1 ejercicio propio')).toBeVisible();
  await sheet.getByRole('radio', { name: 'Libras (lb)' }).click();
  await sheet.getByRole('radio', { name: 'Kilos (kg)' }).click();
  await page.getByRole('button', { name: 'Importar 2 sesiones' }).click();
  await expect(page.getByText('2 sesiones importadas · 1 ejercicio nuevo')).toBeVisible();
  await dismissCelebration(page);
  await expect(page.getByRole('button', { name: /Pecho y tríceps/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Pierna/ })).toBeVisible();

  // The same file again adds nothing.
  await page.getByRole('button', { name: 'Importar historial' }).click();
  await page.getByRole('dialog', { name: 'Importar historial' }).locator('input[type=file]').setInputFiles({ name: 'strong.csv', mimeType: 'text/csv', buffer: Buffer.from(STRONG) });
  await expect(page.getByRole('button', { name: 'Ya está todo importado' })).toBeDisabled();
});
