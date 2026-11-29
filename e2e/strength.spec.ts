import { expect, test } from '@playwright/test';
import { dismissCelebration, onboard } from './helpers';

// Single heavy sets, so the estimated 1RM is the weight itself.
const STRONG = [
  'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
  '2026-11-02 18:30:00,Fuerza,3600,Squat (Barbell),1,90,1,0,0,,,',
  '2026-11-02 18:30:00,Fuerza,3600,Bench Press (Barbell),1,100,1,0,0,,,',
  '2026-11-02 18:30:00,Fuerza,3600,Deadlift (Barbell),1,160,1,0,0,,,',
  '2026-11-02 18:30:00,Fuerza,3600,Overhead Press (Barbell),1,65,1,0,0,,,',
].join('\n');

test('strength levels and the balance between lifts', async ({ page }) => {
  await onboard(page);
  await page.goto('/entreno?tab=historial');
  await page.getByRole('button', { name: 'Importar de Strong, Hevy o FitNotes' }).click();
  const sheet = page.getByRole('dialog', { name: 'Importar historial' });
  await sheet.locator('input[type=file]').setInputFiles({ name: 'strong.csv', mimeType: 'text/csv', buffer: Buffer.from(STRONG) });
  await page.getByRole('button', { name: 'Importar 1 sesión' }).click();
  await dismissCelebration(page);

  await page.goto('/entreno?tab=stats');
  const card = page.locator('.strength-card');
  // 85.4 kg body weight from onboarding, men's table.
  const bench = card.locator('.strength-row').filter({ hasText: 'Press banca' });
  await expect(bench.locator('.strength-badge')).toHaveText('Novato');
  await expect(bench).toContainText('1RM estimado 100 kg · 1,17 × tu peso · te faltan 7,5 kg para Intermedio');
  await expect(card.locator('.strength-row').filter({ hasText: 'Peso muerto' }).locator('.strength-badge')).toHaveText('Novato');
  // The squat is clearly behind the other three.
  await expect(card.getByText(/Tu sentadilla va un \d+ % por detrás/)).toBeVisible();
  await expect(card.getByText(/no se ha medido/)).toBeVisible();
});
