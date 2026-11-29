import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { dateKey, dismissCelebration, onboard } from './helpers';

test('monthly recap with an image and an animated video to share', async ({ page }) => {
  test.setTimeout(90_000);
  await onboard(page);
  const csv = [
    'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
    `${dateKey(-45)} 18:00:00,Torso,3600,Bench Press (Barbell),1,80,5,0,0,,,`,
    `${dateKey(0)} 07:00:00,Torso,3600,Bench Press (Barbell),1,85,5,0,0,,,`,
    `${dateKey(0)} 07:00:00,Torso,3600,Bench Press (Barbell),2,85,5,0,0,,,`,
    `${dateKey(0)} 07:00:00,Torso,3600,Squat (Barbell),1,100,5,0,0,,,`,
  ].join('\n');
  await page.goto('/entreno?tab=historial');
  await page.getByRole('button', { name: 'Importar de Strong, Hevy o FitNotes' }).click();
  await page.getByRole('dialog', { name: 'Importar historial' }).locator('input[type=file]').setInputFiles({ name: 's.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('button', { name: 'Importar 2 sesiones' }).click();
  await dismissCelebration(page);

  await page.goto('/progresos');
  await page.getByRole('link', { name: 'Tu resumen' }).click();
  await expect(page).toHaveURL(/\/resumen/);
  const tiles = page.locator('.stat-tiles');
  await expect(tiles.locator('.stat-tile').filter({ hasText: 'Sesiones' })).toContainText('1');
  await expect(tiles.locator('.stat-tile').filter({ hasText: 'Volumen' })).toContainText('1.350 kg');
  await expect(page.getByRole('heading', { name: 'Récords del periodo' })).toBeVisible();
  await expect(page.locator('.recap-list').getByText('85 kg × 5')).toBeVisible();

  const img = page.getByRole('img', { name: /Resumen de .* para compartir/ });
  await expect(img).toBeVisible({ timeout: 15_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Descargar imagen' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^rumbo-resumen-.*\.png$/);
  const bytes = readFileSync((await download.path())!);
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  expect(bytes.length).toBeGreaterThan(50_000);

  // The animated video, recorded on the device while it plays.
  await page.getByRole('button', { name: 'Crear vídeo animado' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Creando tu vídeo' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Compartir vídeo' })).toBeVisible({ timeout: 25_000 });
  const [clip] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Descargar vídeo' }).click()]);
  expect(clip.suggestedFilename()).toMatch(/^rumbo-resumen-.*\.(mp4|webm)$/);
  expect(readFileSync((await clip.path())!).length).toBeGreaterThan(100_000);

  // The year, and an empty month.
  await page.getByRole('radio', { name: 'Año' }).click();
  await expect(page.locator('.recap-nav__label')).toHaveText(String(new Date().getFullYear()));
  await page.getByRole('radio', { name: 'Mes' }).click();
  await page.getByRole('button', { name: 'Mes anterior' }).click();
  await page.getByRole('button', { name: 'Mes anterior' }).click();
  await page.getByRole('button', { name: 'Mes anterior' }).click();
  await expect(page.getByText('Aquí aún no hay entrenos')).toBeVisible();
});
