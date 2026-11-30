import { createHash, timingSafeEqual } from 'node:crypto';
import webpush from 'web-push';
import { HttpError } from './http';
import type { KV } from './cloud/store';

/**
 * Rumbi's notifications on the phone (Web Push). The server keeps only what
 * it needs to knock on the device at the right time: the push address, the
 * person's time zone and the reminders they chose (kind, hour, weekdays).
 * The text is written on the phone by the service worker, from the data
 * stored there, so the plan, the water or the weight never reach the server.
 *
 * The VAPID keys that sign the pushes are made here the first time and kept
 * in the store (or come from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY): the
 * private one never leaves the server.
 */

export const REMINDER_KINDS = ['train', 'water', 'weigh', 'rumbi', 'review', 'coach'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

export interface Reminder {
  id: string;
  kind: ReminderKind;
  /** Local time, "HH:MM". */
  time: string;
  /** Monday-based weekdays (0 = lunes). */
  days: number[];
}

export interface PushSubscriptionJSON {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushRecord {
  subscription: PushSubscriptionJSON;
  tz: string;
  reminders: Reminder[];
  /** Local date each reminder was last sent, so it goes once a day. */
  sent: Record<string, string>;
  createdAt: number;
  updatedAt: number;
}

export const LIMITS = { reminders: 12, window: 40 } as const;
const VAPID_KEY = 'vapid';
const SUB_PREFIX = 'sub/';

/** Push services of the browsers; any other address is refused (no requests to arbitrary hosts). */
const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'updates.push.services.mozilla.com', 'push.services.mozilla.com', 'web.push.apple.com'];
const PUSH_SUFFIXES = ['.push.apple.com', '.notify.windows.com', '.push.services.mozilla.com'];

export function pushStoreName(deployContext: string | undefined): string {
  const ctx = (deployContext ?? 'production').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40);
  return ctx === 'production' ? 'rumbo-push' : `rumbo-push-${ctx}`;
}

const subKey = (endpoint: string) => SUB_PREFIX + createHash('sha256').update(endpoint).digest('hex').slice(0, 40);

export async function vapidKeys(kv: KV): Promise<{ publicKey: string; privateKey: string }> {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = process.env;
  if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) return { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY };
  const current = await kv.getJSON<{ publicKey: string; privateKey: string }>(VAPID_KEY);
  if (current) return current.value;
  const fresh = webpush.generateVAPIDKeys();
  if (await kv.setJSON(VAPID_KEY, fresh, { onlyIfNew: true })) return fresh;
  return (await kv.getJSON<{ publicKey: string; privateKey: string }>(VAPID_KEY))!.value;
}

// ── Validation ───────────────────────────────────────────────────────────

const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const b64url = (s: unknown, min: number, max: number): s is string => typeof s === 'string' && s.length >= min && s.length <= max && /^[A-Za-z0-9_-]+=*$/.test(s);

export function readSubscription(raw: unknown): PushSubscriptionJSON {
  if (!obj(raw) || typeof raw.endpoint !== 'string' || raw.endpoint.length > 1000 || !obj(raw.keys)) throw new HttpError('bad_request', 'Suscripción no válida.', 400);
  let url: URL;
  try {
    url = new URL(raw.endpoint);
  } catch {
    throw new HttpError('bad_request', 'Suscripción no válida.', 400);
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || !(PUSH_HOSTS.includes(host) || PUSH_SUFFIXES.some((s) => host.endsWith(s)))) throw new HttpError('bad_request', 'Servicio de notificaciones no admitido.', 400);
  const { p256dh, auth } = raw.keys;
  if (!b64url(p256dh, 40, 200) || !b64url(auth, 8, 64)) throw new HttpError('bad_request', 'Suscripción no válida.', 400);
  return { endpoint: raw.endpoint, keys: { p256dh, auth } };
}

export function readTimeZone(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length > 64) throw new HttpError('bad_request', 'Zona horaria no válida.', 400);
  try {
    new Intl.DateTimeFormat('es-ES', { timeZone: raw });
  } catch {
    throw new HttpError('bad_request', 'Zona horaria no válida.', 400);
  }
  return raw;
}

export function readReminders(raw: unknown): Reminder[] {
  if (!Array.isArray(raw) || raw.length > LIMITS.reminders) throw new HttpError('bad_request', 'Recordatorios no válidos.', 400);
  const seen = new Set<string>();
  return raw.map((r) => {
    if (!obj(r) || typeof r.id !== 'string' || !/^[a-z0-9-]{1,24}$/.test(r.id) || seen.has(r.id)) throw new HttpError('bad_request', 'Recordatorios no válidos.', 400);
    seen.add(r.id);
    if (!REMINDER_KINDS.includes(r.kind as ReminderKind)) throw new HttpError('bad_request', 'Recordatorios no válidos.', 400);
    if (typeof r.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)) throw new HttpError('bad_request', 'Hora no válida.', 400);
    if (!Array.isArray(r.days) || !r.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) throw new HttpError('bad_request', 'Días no válidos.', 400);
    return { id: r.id, kind: r.kind as ReminderKind, time: r.time, days: [...new Set(r.days as number[])].sort() };
  });
}

// ── Time ────────────────────────────────────────────────────────────────

const WEEKDAYS: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

/** Date, Monday-based weekday and minutes since midnight in a time zone. */
export function localParts(now: Date, tz: string): { date: string; weekday: number; minutes: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday: WEEKDAYS[parts.weekday!] ?? 0, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** Reminders whose time came in the last LIMITS.window minutes today and that haven't gone yet today. */
export function dueReminders(rec: Pick<PushRecord, 'tz' | 'reminders' | 'sent'>, now: Date): Reminder[] {
  const { date, weekday, minutes } = localParts(now, rec.tz);
  return rec.reminders.filter((r) => {
    const [h, m] = r.time.split(':').map(Number) as [number, number];
    const at = h * 60 + m;
    return r.days.includes(weekday) && minutes >= at && minutes < at + LIMITS.window && rec.sent[r.id] !== date;
  });
}

// ── Service ─────────────────────────────────────────────────────────────

export type Sender = (sub: PushSubscriptionJSON, payload: string, keys: { publicKey: string; privateKey: string }) => Promise<void>;

const SUBJECT = () => process.env.URL || 'https://myrumbo.netlify.app';

export const webPushSender: Sender = async (sub, payload, keys) => {
  await webpush.sendNotification(sub, payload, {
    TTL: 4 * 3600,
    urgency: 'normal',
    vapidDetails: { subject: SUBJECT(), publicKey: keys.publicKey, privateKey: keys.privateKey },
  });
};

/** The push service said the address is gone: forget it. */
const gone = (e: unknown) => {
  const code = (e as { statusCode?: number })?.statusCode;
  return code === 404 || code === 410;
};

const sameSecret = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export class PushService {
  constructor(
    private kv: KV,
    private send: Sender = webPushSender,
    private now: () => Date = () => new Date(),
  ) {}

  publicKey = async () => (await vapidKeys(this.kv)).publicKey;

  async subscribe(body: unknown): Promise<{ reminders: number }> {
    if (!obj(body)) throw new HttpError('bad_request', 'Petición no válida.', 400);
    const subscription = readSubscription(body.subscription);
    const tz = readTimeZone(body.tz);
    const reminders = readReminders(body.reminders);
    const key = subKey(subscription.endpoint);
    const current = await this.kv.getJSON<PushRecord>(key);
    // The same address may only be changed by whoever holds its secret.
    if (current && !sameSecret(current.value.subscription.keys.auth, subscription.keys.auth)) throw new HttpError('forbidden', 'Esta suscripción no es tuya.', 403);
    const t = this.now().getTime();
    const record: PushRecord = {
      subscription,
      tz,
      reminders,
      // Keep "already sent today" for reminders that stay, so a change of time doesn't repeat one.
      sent: Object.fromEntries(Object.entries(current?.value.sent ?? {}).filter(([id]) => reminders.some((r) => r.id === id))),
      createdAt: current?.value.createdAt ?? t,
      updatedAt: t,
    };
    await this.kv.setJSON(key, record);
    return { reminders: reminders.length };
  }

  private async owned(body: unknown): Promise<{ key: string; record: PushRecord }> {
    if (!obj(body) || typeof body.endpoint !== 'string' || typeof body.auth !== 'string') throw new HttpError('bad_request', 'Petición no válida.', 400);
    const key = subKey(body.endpoint);
    const cur = await this.kv.getJSON<PushRecord>(key);
    if (!cur || !sameSecret(cur.value.subscription.keys.auth, body.auth)) throw new HttpError('not_found', 'No hay notificaciones activas en este dispositivo.', 404);
    return { key, record: cur.value };
  }

  async unsubscribe(body: unknown): Promise<void> {
    const { key } = await this.owned(body);
    await this.kv.delete(key);
  }

  /** Sends a notification now, so the person sees how they look. */
  async test(body: unknown): Promise<void> {
    const { key, record } = await this.owned(body);
    try {
      await this.send(record.subscription, JSON.stringify({ kind: 'test' }), await vapidKeys(this.kv));
    } catch (e) {
      if (gone(e)) {
        await this.kv.delete(key);
        throw new HttpError('not_found', 'El teléfono ya no acepta estos avisos. Vuelve a activarlos.', 404);
      }
      throw new HttpError('upstream', 'No se pudo enviar el aviso de prueba. Inténtalo en un momento.', 502);
    }
  }

  /** Sends whatever is due now. Run every few minutes by the scheduled function. */
  async run(): Promise<{ checked: number; sent: number; removed: number }> {
    const keys = await this.kv.list(SUB_PREFIX);
    const vapid = await vapidKeys(this.kv);
    const now = this.now();
    let sent = 0;
    let removed = 0;
    for (const key of keys) {
      const entry = await this.kv.getJSON<PushRecord>(key);
      if (!entry) continue;
      const rec = entry.value;
      const due = dueReminders(rec, now);
      if (!due.length) continue;
      const today = localParts(now, rec.tz).date;
      const done: string[] = [];
      let dead = false;
      for (const r of due) {
        try {
          await this.send(rec.subscription, JSON.stringify({ kind: r.kind, id: r.id }), vapid);
          done.push(r.id);
          sent++;
        } catch (e) {
          if (gone(e)) {
            dead = true;
            break;
          }
          // Anything else: try again on the next run, while still in the window.
        }
      }
      if (dead) {
        await this.kv.delete(key);
        removed++;
        continue;
      }
      if (done.length) {
        const mark = (r: PushRecord): PushRecord => ({ ...r, sent: { ...r.sent, ...Object.fromEntries(done.filter((id) => r.reminders.some((x) => x.id === id)).map((id) => [id, today])) } });
        // If the record changed meanwhile (new reminders), read it again and mark on top of the change.
        if (!(await this.kv.setJSON(key, mark(rec), { onlyIfMatch: entry.etag }))) {
          const fresh = await this.kv.getJSON<PushRecord>(key);
          if (fresh) await this.kv.setJSON(key, mark(fresh.value), { onlyIfMatch: fresh.etag });
        }
      }
    }
    return { checked: keys.length, sent, removed };
  }
}
