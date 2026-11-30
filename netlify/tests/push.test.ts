import { describe, expect, it } from 'vitest';
import { memoryKV } from '../lib/cloud/store';
import { dueReminders, localParts, PushService, type PushSubscriptionJSON } from '../lib/push';
import { pushRoute } from '../lib/pushRoutes';

const sub = (n = 1, auth = 'c2VjcmV0LWF1dGg'): PushSubscriptionJSON => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/device-${n}`,
  keys: { p256dh: 'B'.repeat(87), auth },
});
const reminders = [
  { id: 'train', kind: 'train', time: '08:00', days: [0, 2, 4] },
  { id: 'water', kind: 'water', time: '17:30', days: [0, 1, 2, 3, 4, 5, 6] },
];

function setup(start = '2026-11-30T07:05:00Z') {
  const kv = memoryKV();
  const sent: { endpoint: string; payload: string }[] = [];
  let now = new Date(start);
  let fail: number | null = null;
  const service = new PushService(
    kv,
    async (s, payload) => {
      if (fail) throw Object.assign(new Error('push failed'), { statusCode: fail });
      sent.push({ endpoint: s.endpoint, payload });
    },
    () => now,
  );
  return { kv, service, sent, at: (iso: string) => (now = new Date(iso)), failWith: (code: number | null) => (fail = code) };
}

describe('push: time', () => {
  it('reads local date, weekday and minutes in the person’s time zone', () => {
    // 07:05 UTC on Monday 30 Nov 2026 is 08:05 in Madrid and 23:05 on Sunday in Los Angeles.
    expect(localParts(new Date('2026-11-30T07:05:00Z'), 'Europe/Madrid')).toEqual({ date: '2026-11-30', weekday: 0, minutes: 8 * 60 + 5 });
    expect(localParts(new Date('2026-11-30T07:05:00Z'), 'America/Los_Angeles')).toEqual({ date: '2026-11-29', weekday: 6, minutes: 23 * 60 + 5 });
  });

  it('is due from its time for a while, on its days, once a day', () => {
    const rec = { tz: 'Europe/Madrid', reminders: reminders as never, sent: {} as Record<string, string> };
    expect(dueReminders(rec, new Date('2026-11-30T06:55:00Z')).map((r) => r.id)).toEqual([]); // 07:55
    expect(dueReminders(rec, new Date('2026-11-30T07:05:00Z')).map((r) => r.id)).toEqual(['train']); // 08:05
    expect(dueReminders(rec, new Date('2026-11-30T08:00:00Z')).map((r) => r.id)).toEqual([]); // 09:00, window passed
    expect(dueReminders({ ...rec, sent: { train: '2026-11-30' } }, new Date('2026-11-30T07:05:00Z'))).toEqual([]);
    expect(dueReminders(rec, new Date('2026-12-01T07:05:00Z')).map((r) => r.id)).toEqual([]); // Tuesday: not a train day
  });
});

describe('push: service', () => {
  it('makes the VAPID keys once and keeps them', async () => {
    const { service } = setup();
    const a = await service.publicKey();
    expect(a).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    expect(await service.publicKey()).toBe(a);
  });

  it('only accepts real push services, valid zones and reminders', async () => {
    const { service } = setup();
    await expect(service.subscribe({ subscription: { ...sub(), endpoint: 'https://evil.example.com/x' }, tz: 'Europe/Madrid', reminders })).rejects.toThrow(/no admitido/);
    await expect(service.subscribe({ subscription: { ...sub(), endpoint: 'http://fcm.googleapis.com/x' }, tz: 'Europe/Madrid', reminders })).rejects.toThrow(/no admitido/);
    await expect(service.subscribe({ subscription: sub(), tz: 'Marte/Olympus', reminders })).rejects.toThrow(/Zona horaria/);
    await expect(service.subscribe({ subscription: sub(), tz: 'Europe/Madrid', reminders: [{ id: 'x', kind: 'spam', time: '08:00', days: [0] }] })).rejects.toThrow(/Recordatorios/);
    await expect(service.subscribe({ subscription: sub(), tz: 'Europe/Madrid', reminders: [{ id: 'x', kind: 'water', time: '25:00', days: [0] }] })).rejects.toThrow(/Hora/);
    expect(await service.subscribe({ subscription: { ...sub(), endpoint: 'https://web.push.apple.com/QGx' }, tz: 'Europe/Madrid', reminders })).toEqual({ reminders: 2 });
  });

  it('lets only the holder of the subscription change or remove it', async () => {
    const { service } = setup();
    await service.subscribe({ subscription: sub(), tz: 'Europe/Madrid', reminders });
    await expect(service.subscribe({ subscription: sub(1, 'b3Ryby1zZWNyZXRv'), tz: 'Europe/Madrid', reminders: [] })).rejects.toThrow(/no es tuya/);
    await expect(service.unsubscribe({ endpoint: sub().endpoint, auth: 'b3Ryby1zZWNyZXRv' })).rejects.toThrow(/No hay notificaciones/);
    await service.unsubscribe({ endpoint: sub().endpoint, auth: sub().keys.auth });
    await expect(service.test({ endpoint: sub().endpoint, auth: sub().keys.auth })).rejects.toThrow(/No hay notificaciones/);
  });

  it('sends what is due once, carries only the kind, and again the next week', async () => {
    const { service, sent, at } = setup('2026-11-30T07:05:00Z');
    await service.subscribe({ subscription: sub(), tz: 'Europe/Madrid', reminders });
    expect(await service.run()).toEqual({ checked: 1, sent: 1, removed: 0 });
    expect(JSON.parse(sent[0]!.payload)).toEqual({ kind: 'train', id: 'train' });
    expect((await service.run()).sent).toBe(0);
    at('2026-11-30T16:35:00Z'); // 17:35 in Madrid
    expect((await service.run()).sent).toBe(1);
    at('2026-12-02T07:01:00Z'); // Wednesday 08:01
    expect((await service.run()).sent).toBe(1);
    expect(sent).toHaveLength(3);
  });

  it('«Rumbi te escribe» is a reminder like the others: only its kind and id travel', async () => {
    const { service, sent } = setup('2026-11-30T19:31:00Z'); // 20:31 in Madrid
    await service.subscribe({ subscription: sub(), tz: 'Europe/Madrid', reminders: [{ id: 'coach-pm', kind: 'coach', time: '20:30', days: [0, 1, 2, 3, 4, 5, 6] }] });
    expect((await service.run()).sent).toBe(1);
    expect(JSON.parse(sent[0]!.payload)).toEqual({ kind: 'coach', id: 'coach-pm' });
  });

  it('forgets a device the push service says is gone, and keeps it on other errors', async () => {
    const { service, failWith, kv } = setup();
    await service.subscribe({ subscription: sub(), tz: 'Europe/Madrid', reminders });
    failWith(500);
    expect(await service.run()).toEqual({ checked: 1, sent: 0, removed: 0 });
    failWith(410);
    expect(await service.run()).toEqual({ checked: 1, sent: 0, removed: 1 });
    expect(await kv.list('sub/')).toEqual([]);
  });

  it('sends a test on request', async () => {
    const { service, sent } = setup();
    await service.subscribe({ subscription: sub(), tz: 'Europe/Madrid', reminders: [] });
    await service.test({ endpoint: sub().endpoint, auth: sub().keys.auth });
    expect(JSON.parse(sent[0]!.payload)).toEqual({ kind: 'test' });
  });
});

describe('push: routes', () => {
  const req = (op: string, method: string, body?: unknown) =>
    new Request(`https://myrumbo.netlify.app/.netlify/functions/push?op=${op}`, {
      method,
      headers: { origin: 'https://myrumbo.netlify.app', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  it('serves the key and subscribes from this site only', async () => {
    const kv = memoryKV();
    const key = await (await pushRoute(req('key', 'GET'), kv)).json();
    expect(key.ok).toBe(true);
    const ok = await pushRoute(req('subscribe', 'POST', { subscription: sub(), tz: 'Europe/Madrid', reminders }), kv);
    expect(ok.status).toBe(200);
    const other = new Request('https://myrumbo.netlify.app/.netlify/functions/push?op=key', { headers: { origin: 'https://evil.example.com' } });
    expect((await pushRoute(other, kv)).status).toBe(403);
    expect((await pushRoute(req('nope', 'POST', {}), kv)).status).toBe(404);
  });
});
