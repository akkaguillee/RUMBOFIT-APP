import { expect, test } from '@playwright/test';
import { onboard } from './helpers';

/*
 * The progress-photo camera against Chromium's fake camera: the four poses
 * with the silhouette, one retaken, and all four saved on the device.
 */

test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }, permissions: ['camera'] });

test('the camera guides the 4 poses with a silhouette and saves them on the device', async ({ page }) => {
  await onboard(page);
  await page.goto('/progresos?tab=fotos');
  await page.getByRole('button', { name: 'Hacer las fotos con la cámara' }).click();

  const cam = page.getByRole('dialog', { name: /Fotos de progreso/ });
  await expect(cam).toHaveAttribute('aria-label', 'Fotos de progreso: Frente, 1 de 4');
  await expect(cam.locator('.pcam__sil')).toHaveCount(1);
  await expect(cam.getByText('Cabeza aquí')).toBeVisible();
  await expect(cam.getByText('Pies aquí')).toBeVisible();
  const shutter = cam.getByRole('button', { name: 'Hacer la foto' });
  await expect(shutter).toBeEnabled({ timeout: 10_000 });

  // Front: taken, retaken, kept.
  await shutter.click();
  await cam.getByRole('button', { name: 'Repetir' }).click();
  await shutter.click();
  await cam.getByRole('button', { name: 'Siguiente' }).click();

  // Side, back and the other side: the same silhouette, turned.
  for (const [n, label] of [
    [2, 'Lado'],
    [3, 'Espalda'],
    [4, 'Otro lado'],
  ] as const) {
    await expect(cam).toHaveAttribute('aria-label', `Fotos de progreso: ${label}, ${n} de 4`);
    await expect(shutter).toBeEnabled();
    await shutter.click();
    await cam.getByRole('button', { name: n < 4 ? 'Siguiente' : 'Guardar las fotos' }).click();
  }

  await expect(page.getByText('¡Las 4 fotos guardadas!')).toBeVisible();
  await expect(cam).toHaveCount(0);
  // The four of today, ready to compare.
  for (const pose of ['frente', 'lado', 'espalda', 'otro lado']) {
    await expect(page.getByRole('button', { name: new RegExp(`^Ver la foto de ${pose} del`) })).toHaveCount(1);
  }
});
