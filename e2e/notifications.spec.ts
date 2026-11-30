import { expect, test, type Page } from '@playwright/test';
import { onboard } from './helpers';

/**
 * Rumbi's avisos. The browser's push service can't be reached from a test, so
 * PushManager.subscribe is replaced by a fake subscription and the server by a
 * route; the service worker, the permission and the notifications are real.
 */

interface Call {
  op: string;
  body: Record<string, unknown> | null;
}

async function fakePush(page: Page) {
  const calls: Call[] = [];
  await page.addInitScript(() => {
    let sub: PushSubscription | null = null;
    const make = () =>
      ({
        endpoint: 'https://fcm.googleapis.com/fcm/send/test-endpoint',
        toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/test-endpoint', keys: { p256dh: 'BPk', auth: 'auth-secret' } }),
        unsubscribe: async () => {
          sub = null;
          return true;
        },
      }) as unknown as PushSubscription;
    PushManager.prototype.subscribe = async function () {
      sub = make();
      return sub;
    };
    PushManager.prototype.getSubscription = async function () {
      return sub;
    };
  });
  await page.route('**/.netlify/functions/push?op=*', async (route) => {
    const url = new URL(route.request().url());
    const op = url.searchParams.get('op') ?? '';
    calls.push({ op, body: route.request().postDataJSON() as Record<string, unknown> | null });
    await route.fulfill({ json: op === 'key' ? { ok: true, publicKey: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U' } : { ok: true } });
  });
  return calls;
}

test('avisos de Rumbi: on iPhone, first add RUMBO to the Home Screen', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'iPhone only');
  await onboard(page);
  await page.goto('/perfil#notifs');
  const section = page.locator('#notifs');
  await expect(section.getByText('Añadir a pantalla de inicio')).toBeVisible();
  await expect(section.getByRole('switch')).toHaveCount(0);
});

test('avisos de Rumbi: turn on, choose hours, send a test and get real notifications', async ({ page, context, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', 'push needs a browser that is not an iPhone tab');
  await context.grantPermissions(['notifications'], { origin: baseURL });
  const calls = await fakePush(page);
  await onboard(page);
  await page.goto('/perfil#notifs');
  const section = page.locator('#notifs');

  await section.getByRole('switch', { name: 'Avisos de Rumbi' }).click();
  await expect(page.getByText('¡Avisos activados!')).toBeVisible();
  await expect(section.getByRole('switch', { name: 'Avisos de Rumbi' })).toHaveAttribute('aria-checked', 'true');

  // What reaches the server: the push address, the zone and the hours. Nothing else.
  const first = calls.find((c) => c.op === 'subscribe')!;
  expect(Object.keys(first.body!).sort()).toEqual(['reminders', 'subscription', 'tz']);
  const reminders = first.body!.reminders as { id: string; kind: string; time: string; days: number[] }[];
  expect(reminders.map((r) => r.id)).toEqual(['train', 'water-am', 'rumbi', 'coach-pm', 'review']);
  expect(reminders.find((r) => r.id === 'train')).toEqual({ id: 'train', kind: 'train', time: '18:00', days: [0, 2, 4] });
  expect(JSON.stringify(first.body)).not.toMatch(/Guille|85|78/);

  // New hour and the afternoon water reminder on: sent once, after the last change.
  const before = calls.length;
  await section.getByLabel('Hora de Entreno').fill('07:15');
  await section.getByRole('switch', { name: 'Agua · tarde' }).click();
  await expect.poll(() => calls.filter((c) => c.op === 'subscribe').length).toBe(2);
  expect(calls.length).toBe(before + 1);
  const last = calls.at(-1)!.body!.reminders as { id: string; time: string }[];
  expect(last.find((r) => r.id === 'train')!.time).toBe('07:15');
  expect(last.map((r) => r.id)).toContain('water-pm');

  // Kept on this device after a reload.
  await page.reload();
  await expect(section.getByLabel('Hora de Entreno')).toHaveValue('07:15');

  // A section switched off: its reminders go away from the list and the server.
  await page.locator('#modules').getByRole('switch', { name: 'Hábitos' }).click();
  await expect(section.getByRole('switch', { name: 'Agua · mañana' })).toHaveCount(0);
  await expect.poll(() => (calls.at(-1)!.body?.reminders as { kind: string }[] | undefined)?.some((r) => r.kind === 'water')).toBe(false);
  await page.locator('#modules').getByRole('switch', { name: 'Hábitos' }).click();

  await section.getByRole('button', { name: 'Probar un aviso ahora' }).click();
  await expect(page.getByText('Enviado. Te llegará en unos segundos.')).toBeVisible();
  expect(calls.at(-1)).toEqual({ op: 'test', body: { endpoint: 'https://fcm.googleapis.com/fcm/send/test-endpoint', auth: 'auth-secret' } });

  // The real service worker shows the notification, written on the device.
  const cdp = await context.newCDPSession(page);
  const registration = new Promise<string>((resolve) => {
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      const reg = registrations.find((r: { scopeURL: string; isDeleted: boolean }) => r.scopeURL.startsWith(baseURL!) && !r.isDeleted);
      if (reg) resolve(reg.registrationId);
    });
  });
  await cdp.send('ServiceWorker.enable');
  const registrationId = await registration;
  const deliver = (kind: string) => cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(baseURL!).origin, registrationId, data: JSON.stringify({ kind }) });
  const shown = (tag: string) =>
    page.evaluate(async (t) => {
      const reg = await navigator.serviceWorker.ready;
      return (await reg.getNotifications({ tag: t })).map((n) => ({ title: n.title, body: n.body, url: (n.data as { url: string }).url }));
    }, tag);

  await deliver('water');
  await expect.poll(() => shown('rumbo-water')).toEqual([{ title: '¿Un vaso de agua?', body: expect.stringMatching(/^Llevas 0 ml de [\d,]+ L hoy\.$/), url: '/habitos?tab=agua' }]);
  await deliver('test');
  await expect.poll(async () => (await shown('rumbo-test'))[0]?.title).toBe('¡Hola! Soy Rumbi');
  await deliver('train');
  await expect.poll(async () => (await shown('rumbo-train')).length).toBe(1);

  // Off: unsubscribed here and on the server.
  await section.getByRole('switch', { name: 'Avisos de Rumbi' }).click();
  await expect(section.getByRole('switch', { name: 'Avisos de Rumbi' })).toHaveAttribute('aria-checked', 'false');
  expect(calls.at(-1)).toEqual({ op: 'unsubscribe', body: { endpoint: 'https://fcm.googleapis.com/fcm/send/test-endpoint', auth: 'auth-secret' } });
  await expect(section.getByRole('button', { name: 'Probar un aviso ahora' })).toHaveCount(0);
});
