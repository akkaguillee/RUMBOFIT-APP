import { expect, test } from '@playwright/test';
import { onboard } from './helpers';

test('supersets rest after the round; set menu: kind, RIR, copy and delete; per side and pyramid', async ({ page }) => {
  await onboard(page);
  await page.goto('/entreno');
  await page.getByRole('button', { name: /Entrenamiento libre|Empezar sesión/ }).first().click();
  await page.getByRole('button', { name: 'Añadir ejercicio' }).first().click();
  await page.getByRole('button', { name: /^Press banca Pecho/ }).click();
  await page.getByRole('button', { name: /^Remo con barra Espalda/ }).click();
  await page.getByRole('button', { name: /^Añadir \(2\)/ }).click();
  const bench = page.getByRole('region', { name: 'Press banca' });
  const row = page.getByRole('region', { name: 'Remo con barra' });

  // Superset: bench + row.
  await bench.getByRole('button', { name: 'Editar ejercicio' }).click();
  await bench.getByRole('button', { name: 'Superserie con el siguiente' }).click();
  await bench.getByRole('button', { name: 'Terminar edición' }).click();
  await expect(bench.getByText('Superserie A · 1/2')).toBeVisible();
  await expect(row.getByText('Superserie A · 2/2')).toBeVisible();

  // No rest after the first exercise of the round; rest after the last one.
  await bench.getByRole('textbox', { name: 'Peso en kg, serie 1' }).fill('40');
  await bench.getByRole('textbox', { name: 'Repeticiones, serie 1' }).fill('10');
  await bench.getByRole('button', { name: 'Completar serie 1' }).click();
  await expect(page.getByRole('timer')).toHaveCount(0);
  await row.getByRole('textbox', { name: 'Peso en kg, serie 1' }).fill('40');
  await row.getByRole('textbox', { name: 'Repeticiones, serie 1' }).fill('10');
  await row.getByRole('button', { name: 'Completar serie 1' }).click();
  await expect(page.getByRole('timer')).toBeVisible();

  // The set number opens its menu: warm-up, effort as RIR, copy, delete with undo.
  await bench.getByRole('button', { name: /^Serie 1\. Tipo, esfuerzo y opciones/ }).click();
  const menu = page.getByRole('dialog', { name: 'Serie 1' });
  await menu.getByRole('radio', { name: /Calentamiento/ }).click();
  await menu.getByRole('button', { name: /Usar RIR/ }).click();
  await menu.getByRole('radio', { name: 'RIR 2' }).click();
  await expect(menu.getByText('Te quedaban 2 repeticiones.')).toBeVisible();
  await menu.getByRole('button', { name: 'Copiar serie' }).click();
  await expect(bench.getByRole('button', { name: /^Serie 1, calentamiento, RIR 2/ })).toBeVisible();
  await expect(bench.getByRole('button', { name: /^Serie 2, calentamiento/ })).toBeVisible();
  await bench.getByRole('button', { name: /^Serie 2, calentamiento/ }).click();
  await page.getByRole('dialog', { name: 'Serie 2' }).getByRole('button', { name: 'Eliminar serie' }).click();
  await expect(bench.getByRole('button', { name: /^Serie 2/ })).toHaveCount(1); // the original second set remains
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(bench.getByRole('button', { name: /^Serie 2, calentamiento/ })).toBeVisible();

  // Per side and a pyramid on the row.
  await row.getByRole('button', { name: 'Editar ejercicio' }).click();
  await row.getByRole('button', { name: 'Por lado' }).click();
  await expect(row.getByText('Reps/lado')).toBeVisible();
  await row.getByRole('button', { name: 'Pirámide' }).click();
  await expect(row.getByRole('textbox', { name: 'Repeticiones, serie 2' })).toHaveCount(1); // old rows animate out
  await expect(row.getByRole('textbox', { name: 'Repeticiones, serie 2' })).toHaveValue('12');
  await expect(row.getByRole('textbox', { name: 'Repeticiones, serie 3' })).toHaveValue('10');
});
