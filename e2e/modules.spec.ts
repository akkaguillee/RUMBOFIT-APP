import { expect, test } from '@playwright/test';
import { onboard } from './helpers';

test('modules: a preset hides sections from the navigation and Inicio, nothing is lost', async ({ page }, info) => {
  await onboard(page);
  const nav = info.project.name === 'mobile' ? page.locator('nav.tabbar') : page.getByRole('navigation', { name: 'Secciones' });
  await expect(nav.getByRole('link', { name: /Hábitos/ })).toBeVisible();

  await page.goto('/perfil#modules');
  const section = page.locator('#modules');
  await section.getByRole('radio', { name: /Solo entrenar/ }).click();
  await expect(section.getByRole('radio', { name: /Solo entrenar/ })).toHaveAttribute('aria-checked', 'true');
  await expect(nav.getByRole('link', { name: /Hábitos/ })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: /Progreso/ })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: /Hitos/ })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: /Entren/ })).toBeVisible();

  // Inicio keeps only what's on.
  await page.goto('/');
  const quick = page.getByRole('navigation', { name: 'Registro rápido' });
  await expect(quick.getByRole('button', { name: 'Entrenar' })).toBeVisible();
  await expect(quick.getByRole('button', { name: 'Agua' })).toHaveCount(0);
  await expect(page.getByText('Tu rumbo hacia el objetivo')).toHaveCount(0);

  // One module back on.
  await page.goto('/perfil#modules');
  await section.getByRole('switch', { name: 'Hábitos' }).click();
  await expect(nav.getByRole('link', { name: /Hábitos/ })).toBeVisible();
  await expect(section.getByRole('radio', { name: /Solo entrenar/ })).toHaveAttribute('aria-checked', 'false');

  // At least one stays on.
  for (const name of ['Entreno', 'Hábitos']) await section.getByRole('switch', { name }).click();
  await expect(page.getByText('Deja al menos una sección encendida')).toBeVisible();
  await expect(section.getByRole('switch', { name: 'Hábitos' })).toHaveAttribute('aria-checked', 'true');

  await section.getByRole('radio', { name: /Todo/ }).click();
  await expect(nav.getByRole('link', { name: /Progreso/ })).toBeVisible();
  await page.goto('/');
  await expect(page.getByText('Tu rumbo hacia el objetivo')).toBeVisible();
});
