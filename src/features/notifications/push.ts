/**
 * Rumbi's notifications on this device: the service worker, the push
 * subscription and the reminders chosen. The choice is kept per device
 * (localStorage): each phone subscribes on its own.
 *
 * Nothing about the person's plan or records is sent: only the push address,
 * the time zone and, per reminder, its kind, hour and weekdays. The text is
 * written on the phone by the service worker (public/sw.js).
 */

import { db } from '@/db/db';
import { MODULES_KEY, normalizeModules, type ModuleSet } from '@/domain/modules';

export type ReminderKind = 'train' | 'water' | 'weigh' | 'rumbi' | 'review' | 'coach';

export interface Reminder {
  id: string;
  kind: ReminderKind;
  on: boolean;
  /** "HH:MM", local time. */
  time: string;
  /** Monday-based weekdays. */
  days: number[];
}

export interface NotifySettings {
  enabled: boolean;
  reminders: Reminder[];
}

const KEY = 'rumbo.notifications';
const BASE = '/.netlify/functions/push';
const STANDALONE = import.meta.env.MODE === 'standalone';

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

/** A reminder whose section is switched off (Perfil › Secciones) is neither shown nor sent. */
const MODULE_OF: Record<ReminderKind, keyof ModuleSet | null> = { train: 'training', water: 'habits', weigh: 'body', review: 'body', rumbi: null, coach: 'training' };

export function reminderAllowed(kind: ReminderKind, modules: ModuleSet): boolean {
  const m = MODULE_OF[kind];
  return m === null || modules[m];
}

export function defaultReminders(trainingDays: number[]): Reminder[] {
  return [
    { id: 'train', kind: 'train', on: true, time: '18:00', days: trainingDays.length ? trainingDays : [0, 2, 4] },
    { id: 'water-am', kind: 'water', on: true, time: '11:30', days: EVERY_DAY },
    { id: 'water-pm', kind: 'water', on: false, time: '17:00', days: EVERY_DAY },
    { id: 'weigh', kind: 'weigh', on: false, time: '08:00', days: [0] },
    { id: 'rumbi', kind: 'rumbi', on: true, time: '09:30', days: EVERY_DAY },
    // «Rumbi te escribe»: a question that opens the coach chat.
    { id: 'coach-am', kind: 'coach', on: false, time: '08:30', days: EVERY_DAY },
    { id: 'coach-pm', kind: 'coach', on: true, time: '20:30', days: EVERY_DAY },
    { id: 'review', kind: 'review', on: true, time: '19:00', days: [6] },
  ];
}

export function loadSettings(trainingDays: number[]): NotifySettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<NotifySettings> | null;
    if (raw && Array.isArray(raw.reminders)) {
      const known = defaultReminders(trainingDays);
      // Stored choices win; reminders added in a later version come with their defaults.
      const reminders = known.map((d) => ({ ...d, ...(raw.reminders!.find((r) => r && r.id === d.id) ?? {}) }));
      return { enabled: raw.enabled === true, reminders };
    }
  } catch {
    /* fall through */
  }
  return { enabled: false, reminders: defaultReminders(trainingDays) };
}

export function saveSettings(s: NotifySettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: the choice lasts this session */
  }
}

// ── What this device can do ──────────────────────────────────────────────

export type Support = 'ok' | 'install-ios' | 'unsupported' | 'standalone-file';

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function support(): Support {
  if (STANDALONE) return 'standalone-file';
  const apis = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  // On iPhone, web pushes only work in the app added to the Home Screen.
  if (isIOS() && !installed()) return 'install-ios';
  return apis ? 'ok' : 'unsupported';
}

export const permission = (): NotificationPermission | 'unsupported' => ('Notification' in window ? Notification.permission : 'unsupported');

// ── Server ───────────────────────────────────────────────────────────────

class PushError extends Error {}

async function call(op: string, body?: unknown): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(`${BASE}?op=${op}`, body === undefined ? { headers: { accept: 'application/json' } } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new PushError('Sin conexión. Vuelve a probar cuando tengas internet.');
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: { message?: string } } & Record<string, unknown>;
  if (!res.ok || !data.ok) throw new PushError(data.error?.message || 'No se pudo hablar con el servidor de avisos.');
  return data;
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  return reg;
}

async function subscription(create: boolean): Promise<PushSubscription | null> {
  const reg = await registration();
  const current = await reg.pushManager.getSubscription();
  if (current || !create) return current;
  const { publicKey } = await call('key');
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(String(publicKey)) });
}

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid';

async function sendSchedule(sub: PushSubscription, s: NotifySettings): Promise<void> {
  const modules = normalizeModules((await db.settings.get(MODULES_KEY))?.value);
  await call('subscribe', {
    subscription: sub.toJSON(),
    tz: zone(),
    reminders: s.reminders.filter((r) => r.on && r.days.length && reminderAllowed(r.kind, modules)).map(({ id, kind, time, days }) => ({ id, kind, time, days })),
  });
}

/** Asks for permission (from a tap), subscribes this device and sends the reminders. */
export async function enable(s: NotifySettings): Promise<NotifySettings> {
  const answer = await Notification.requestPermission();
  if (answer !== 'granted') throw new PushError(answer === 'denied' ? 'Has bloqueado los avisos. Actívalos en los ajustes del teléfono para RUMBO.' : 'Sin permiso no puedo avisarte.');
  const sub = await subscription(true);
  if (!sub) throw new PushError('Este navegador no deja recibir avisos.');
  const next = { ...s, enabled: true };
  await sendSchedule(sub, next);
  saveSettings(next);
  return next;
}

/** New hours or days: the server keeps the latest schedule. */
export async function update(s: NotifySettings): Promise<void> {
  saveSettings(s);
  if (!s.enabled) return;
  const sub = await subscription(false);
  if (sub) await sendSchedule(sub, s);
}

export async function disable(s: NotifySettings): Promise<NotifySettings> {
  const next = { ...s, enabled: false };
  saveSettings(next);
  const sub = await subscription(false).catch(() => null);
  if (sub) {
    const json = sub.toJSON();
    await call('unsubscribe', { endpoint: json.endpoint, auth: json.keys?.auth }).catch(() => undefined);
    await sub.unsubscribe().catch(() => undefined);
  }
  return next;
}

export async function sendTest(): Promise<void> {
  const sub = await subscription(false);
  if (!sub) throw new PushError('Activa primero los avisos.');
  const json = sub.toJSON();
  await call('test', { endpoint: json.endpoint, auth: json.keys?.auth });
}

/**
 * On start: if this device has the avisos on, keep the subscription and the
 * schedule up to date (a renewed subscription, a new time zone when
 * travelling). Once per launch; quiet on failure.
 */
let resynced = false;

export async function resync(trainingDays: number[]): Promise<void> {
  if (resynced) return;
  resynced = true;
  if (support() !== 'ok' || permission() !== 'granted') return;
  const s = loadSettings(trainingDays);
  if (!s.enabled) return;
  try {
    const sub = await subscription(true);
    if (sub) await sendSchedule(sub, s);
  } catch {
    /* next start */
  }
}
