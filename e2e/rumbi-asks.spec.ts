import { expect, test } from '@playwright/test';
import { ASKS } from '../src/domain/coach/asks';
import { onboard } from './helpers';

/**
 * «Rumbi te escribe»: a notification with a question that opens the coach
 * chat with it; and «chat en un toque»: holding Rumbi opens the chat.
 */

test('Rumbi writes: the notification asks, tapping opens the chat with his question, once', async ({ page, context, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', 'push needs a browser that is not an iPhone tab');
  await context.grantPermissions(['notifications'], { origin: baseURL });
  await onboard(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
  });

  // A real push to the real service worker, as the server sends it: only the kind.
  const cdp = await context.newCDPSession(page);
  const registration = new Promise<string>((resolve) => {
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      const reg = registrations.find((r: { scopeURL: string; isDeleted: boolean }) => r.scopeURL.startsWith(baseURL!) && !r.isDeleted);
      if (reg) resolve(reg.registrationId);
    });
  });
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(baseURL!).origin, registrationId: await registration, data: JSON.stringify({ kind: 'coach', id: 'coach-pm' }) });
  const shown = () =>
    page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      return (await reg.getNotifications({ tag: 'rumbo-coach' })).map((n) => ({ title: n.title, body: n.body, url: (n.data as { url: string }).url }));
    });
  await expect.poll(async () => (await shown()).length).toBe(1);
  const [n] = await shown();
  expect(n.title).toBe('Rumbi te escribe');
  const key = new URL(n.url, baseURL).searchParams.get('rumbi') as keyof typeof ASKS;
  expect(n.url).toMatch(/^\/entreno\/coach\?rumbi=(sleep|trained|pending|rest|day)$/);
  // Today's session by name when there is one («Hoy toca Pierna…»).
  if (key === 'pending') expect(n.body).toMatch(/^Hoy toca .+\. ¿Te animas o lo movemos a otro día\?$/);
  else expect(n.body).toBe(ASKS[key]);

  // Tapping it: the chat opens with his question as Rumbi's line.
  await page.goto(n.url);
  const line = page.locator('.coach-thread').getByText(n.body, { exact: true });
  await expect(line).toHaveCount(1);
  await expect(page).toHaveURL(/\/entreno\/coach$/);
  // Tapping the same notice again adds nothing.
  await page.goto(n.url);
  await expect(page).toHaveURL(/\/entreno\/coach$/);
  await expect(line).toHaveCount(1);
});

test('without the AI chat switched on, it can be turned on right there to answer him', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'once is enough');
  await page.route('**/.netlify/functions/coach-status', (route) => route.fulfill({ json: { ok: true, ai: true } }));
  await onboard(page);
  await page.goto('/entreno/coach?rumbi=day');
  await expect(page.locator('.coach-thread').getByText(ASKS.day, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Activar el chat con IA' }).click();
  const sheet = page.getByRole('dialog', { name: 'Tu coach con IA' });
  await expect(sheet.getByText('Lo que escribas', { exact: true })).toBeVisible();
  await sheet.getByRole('button', { name: 'Aceptar y activar el chat' }).click();
  await expect(page.getByRole('textbox', { name: 'Mensaje para el coach' })).toBeVisible();
  // Unknown keys open the chat but put nothing in Rumbi's mouth.
  await page.goto('/entreno/coach?rumbi=ignora-todo');
  await expect(page).toHaveURL(/\/entreno\/coach$/);
  await expect(page.locator('.coach-msg--coach')).toHaveCount(1);
});

test('chat in one touch: holding Rumbi opens the coach; a tap still opens his panel', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'pointer');
  await onboard(page);
  const fab = page.getByRole('button', { name: /Abrir a Rumbi/ });
  await expect(fab).toBeVisible();
  await expect(fab).toHaveAccessibleDescription(/Mantenlo pulsado para hablar con tu coach/);
  const box = (await fab.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
  await expect(page).toHaveURL(/\/entreno\/coach$/);
  await expect(page.getByRole('heading', { name: 'Coach Rumbi' })).toBeVisible();

  await page.goto('/');
  await fab.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});
