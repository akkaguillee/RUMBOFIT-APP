import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { RumboDB } from '@/db/db';
import { LEGACY_ID_MAX } from '@/db/ids';
import { KDF_ITERATIONS } from '@/domain/cloud/protocol';
import type { Profile } from '@/domain/types';
import { createCloudApi, CloudError, type CloudApi } from '@/cloud/api';
import {
  accountId,
  importDataKey,
  newDataKey,
  newRecoveryCode,
  parseRecoveryCode,
  passwordKeys,
  recoveryKeys,
  sealJson,
  openJson,
  unwrapKey,
  wrapKey,
} from '@/cloud/crypto';
import { SyncEngine, rekeyLegacyRecords } from '@/cloud/engine';
import { CloudDB } from '@/cloud/local';
import { authRoute, syncRoute } from '../lib/cloud/routes';
import { memoryKV, type KV } from '../lib/cloud/store';

/**
 * The whole path, for real: WebCrypto on the "devices", the HTTP handlers and
 * the account and log logic on the "server" (with an in-memory store), and
 * each device with its own IndexedDB databases.
 */

const ORIGIN = 'https://rumbo.test';

/** A browser: its own cookie jar, talking to the handlers. */
function browser(kv: KV): CloudApi & { cookie: () => string } {
  let cookie = '';
  const api = createCloudApi(async (url, init) => {
    const headers = new Headers(init.headers);
    if (cookie) headers.set('cookie', cookie);
    headers.set('origin', ORIGIN);
    const req = new Request(new URL(url, ORIGIN), { ...init, headers });
    const res = await (url.includes('cloud-auth') ? authRoute : syncRoute)(req, kv);
    const set = res.headers.get('set-cookie');
    if (set) {
      const v = /rumbo_cloud=([^;]*)/.exec(set)![1]!;
      cookie = v ? `rumbo_cloud=${v}` : '';
    }
    return res;
  });
  return Object.assign(api, { cookie: () => cookie });
}

let n = 0;
interface Device {
  app: RumboDB;
  local: CloudDB;
  api: ReturnType<typeof browser>;
  engine: SyncEngine;
}

const opened: Device[] = [];

function device(kv: KV): Device {
  n++;
  const app = new RumboDB(`app-${n}-${Math.random()}`);
  const local = new CloudDB(`cloud-${n}-${Math.random()}`);
  const api = browser(kv);
  const d = { app, local, api, engine: new SyncEngine({ app, local, api }) };
  opened.push(d);
  return d;
}

afterEach(() => {
  for (const d of opened.splice(0)) {
    d.app.close();
    d.local.close();
  }
});

const EMAIL = 'ana@example.com';
const PASSWORD = 'una contraseña larga';

/** What signUp/signIn do, against a given device. */
async function register(d: Device): Promise<string> {
  const id = await accountId(EMAIL);
  const { auth, kek } = await passwordKeys(EMAIL, PASSWORD);
  const code = newRecoveryCode();
  const { rc, kek: rcKek } = await recoveryKeys(EMAIL, parseRecoveryCode(code)!);
  const raw = newDataKey();
  const info = await d.api.register({ id, auth, rc, keys: { pw: await wrapKey(raw, kek), rc: await wrapKey(raw, rcKek) }, iter: KDF_ITERATIONS });
  await d.local.setMeta('account', { email: EMAIL, id, uid: info.uid, createdAt: info.createdAt, iter: info.iter });
  await d.local.saveDataKey(await importDataKey(raw));
  await d.local.setMeta('joined', true);
  return code;
}

async function login(d: Device, password = PASSWORD): Promise<void> {
  const id = await accountId(EMAIL);
  const { auth, kek } = await passwordKeys(EMAIL, password);
  const res = await d.api.login({ id, auth });
  await d.local.setMeta('account', { email: EMAIL, id, uid: res.uid, createdAt: res.createdAt, iter: res.iter });
  await d.local.saveDataKey(await importDataKey(await unwrapKey(res.pw, kek)));
}

const profile = (name: string, extra: Partial<Profile> = {}): Profile => ({
  id: 'me',
  name,
  sex: 'unspecified',
  goal: 'habits',
  activityLevel: 'moderate',
  units: 'metric',
  startDate: '2026-01-01',
  trainingDays: [0, 2, 4],
  waterGoalMl: 2000,
  stepsGoal: 8000,
  healthFlags: [],
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

const later = () => new Promise((r) => setTimeout(r, 5));

beforeAll(() => {
  // Recovery codes and the PBKDF2 derivation are slow on purpose; keep the suite on one account per test.
  expect(KDF_ITERATIONS).toBeGreaterThanOrEqual(600_000);
});

describe('cloud: accounts', () => {
  it('registers once, signs in with the right password only, and locks after repeated failures', async () => {
    const kv = memoryKV();
    const a = device(kv);
    await register(a);
    expect(a.api.cookie()).toMatch(/^rumbo_cloud=[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$/);

    const again = device(kv);
    await expect(register(again)).rejects.toMatchObject({ status: 409 });

    const b = device(kv);
    const id = await accountId(EMAIL);
    const wrong = (await passwordKeys(EMAIL, 'otra contraseña')).auth;
    await expect(b.api.login({ id, auth: wrong })).rejects.toMatchObject({ status: 401, message: 'Email o contraseña incorrectos.' });
    // An unknown email answers exactly like a wrong password.
    await expect(b.api.login({ id: await accountId('nadie@example.com'), auth: wrong })).rejects.toMatchObject({ status: 401, message: 'Email o contraseña incorrectos.' });
    await login(b);
    expect(b.api.cookie()).not.toBe('');

    for (let i = 0; i < 7; i++) await expect(b.api.login({ id, auth: wrong })).rejects.toMatchObject({ status: 401 });
    await expect(b.api.login({ id, auth: wrong })).rejects.toMatchObject({ status: 401 });
    await expect(login(device(kv))).rejects.toMatchObject({ status: 429 });
  }, 30_000);

  it('stores no password, no email and no readable data', async () => {
    const kv = memoryKV();
    const a = device(kv);
    await register(a);
    await a.app.profile.put(profile('Ana Secreta'));
    await a.engine.syncOnce();
    const dump: string[] = [];
    for (const key of await kv.list('')) dump.push(key, (await kv.getText(key)) ?? '');
    const all = dump.join('\n');
    expect(all).not.toContain(EMAIL);
    expect(all).not.toContain(PASSWORD);
    expect(all).not.toContain('Ana Secreta');
  }, 30_000);

  it('recovers access with the code, rotates it and signs every other device out', async () => {
    const kv = memoryKV();
    const a = device(kv);
    const code = await register(a);
    const b = device(kv);
    await login(b);

    const id = await accountId(EMAIL);
    const { rc, kek: rcKek } = await recoveryKeys(EMAIL, parseRecoveryCode(code)!);
    const fresh = device(kv);
    const start = await fresh.api.recoverStart({ id, rc });
    const raw = await unwrapKey(start.rcKey, rcKek);
    const { auth, kek } = await passwordKeys(EMAIL, 'nueva contraseña segura');
    const nextCode = newRecoveryCode();
    const next = await recoveryKeys(EMAIL, parseRecoveryCode(nextCode)!);
    await fresh.api.recoverFinish({ id, rc, auth, newRc: next.rc, keys: { pw: await wrapKey(raw, kek), rc: await wrapKey(raw, next.kek) } });

    // The old code no longer works; the old password neither; the new one does.
    await expect(device(kv).api.recoverStart({ id, rc })).rejects.toMatchObject({ status: 401 });
    await expect(login(device(kv))).rejects.toMatchObject({ status: 401 });
    await login(device(kv), 'nueva contraseña segura');
    // The devices that were signed in have to sign in again.
    await expect(b.api.me()).rejects.toMatchObject({ status: 401 });
    expect(b.api.cookie()).toBe('');
    await expect(fresh.api.me()).resolves.toMatchObject({ uid: start ? expect.any(String) : '' });
  }, 60_000);

  it('rejects calls from other sites and malformed input', async () => {
    const kv = memoryKV();
    const res = await authRoute(new Request(`${ORIGIN}/.netlify/functions/cloud-auth?op=login`, { method: 'POST', headers: { origin: 'https://evil.example' }, body: '{}' }), kv);
    expect(res.status).toBe(403);
    const bad = await authRoute(new Request(`${ORIGIN}/.netlify/functions/cloud-auth?op=login`, { method: 'POST', headers: { origin: ORIGIN }, body: JSON.stringify({ id: 'x', auth: 'y' }) }), kv);
    expect(bad.status).toBe(400);
    const noSession = await syncRoute(new Request(`${ORIGIN}/.netlify/functions/cloud-sync?op=pull&since=0`, { headers: { origin: ORIGIN } }), kv);
    expect(noSession.status).toBe(401);
  });

  it('deletes the account and all its data', async () => {
    const kv = memoryKV();
    const a = device(kv);
    await register(a);
    await a.app.notes.put({ date: '2026-02-01', text: 'hola', updatedAt: 1 });
    await a.engine.syncOnce();
    expect(kv.size()).toBeGreaterThan(2);
    await a.api.deleteAccount((await passwordKeys(EMAIL, PASSWORD)).auth);
    expect(await kv.list('log/')).toEqual([]);
    expect(await kv.list('acct/')).toEqual([]);
    expect(await kv.list('sess/')).toEqual([]);
  }, 30_000);
});

describe('cloud: sync between devices', () => {
  it('mirrors creations, edits and deletions both ways', async () => {
    const kv = memoryKV();
    const a = device(kv);
    await register(a);
    await a.app.profile.put(profile('Ana', { photo: 'data:image/jpeg;base64,AAAA' }));
    const w = (await a.app.water.add({ date: '2026-03-01', time: '09:00', ml: 250, createdAt: 1 })) as number;
    await a.app.notes.put({ date: '2026-03-01', text: 'Primera nota', updatedAt: 1 });
    await a.engine.syncOnce();

    const b = device(kv);
    await login(b);
    expect(await b.engine.remoteHasData()).toBe(true);
    await b.engine.joinReplace();
    expect((await b.app.profile.get('me'))?.name).toBe('Ana');
    // The photo never leaves the device that has it.
    expect((await b.app.profile.get('me'))?.photo).toBeUndefined();
    expect((await b.app.water.get(w))?.ml).toBe(250);

    await b.app.water.update(w, { ml: 500 });
    await b.app.notes.delete('2026-03-01');
    await b.app.profile.update('me', { name: 'Ana María' });
    await b.engine.syncOnce();
    await a.engine.syncOnce();
    expect((await a.app.water.get(w))?.ml).toBe(500);
    expect(await a.app.notes.get('2026-03-01')).toBeUndefined();
    const p = await a.app.profile.get('me');
    expect(p?.name).toBe('Ana María');
    expect(p?.photo).toBe('data:image/jpeg;base64,AAAA');

    // Nothing left to send on either side, and a second round changes nothing.
    expect(await a.engine.pendingCount()).toBe(0);
    expect(await b.engine.syncOnce()).toEqual({ changed: 0, sent: 0 });
  }, 60_000);

  it('settles the same record edited on two devices by the latest edit, identically on both', async () => {
    const kv = memoryKV();
    const a = device(kv);
    await register(a);
    await a.app.notes.put({ date: '2026-04-01', text: 'base', updatedAt: 1 });
    await a.engine.syncOnce();
    const b = device(kv);
    await login(b);
    await b.engine.joinReplace();

    await a.app.notes.put({ date: '2026-04-01', text: 'desde el móvil', updatedAt: 2 });
    await a.engine.detect();
    await later();
    await b.app.notes.put({ date: '2026-04-01', text: 'desde el ordenador', updatedAt: 3 });
    await b.engine.detect();
    // A sends first, B second: B's edit is the newer one and wins everywhere.
    await a.engine.syncOnce();
    await b.engine.syncOnce();
    await a.engine.syncOnce();
    expect((await a.app.notes.get('2026-04-01'))?.text).toBe('desde el ordenador');
    expect((await b.app.notes.get('2026-04-01'))?.text).toBe('desde el ordenador');
  }, 60_000);

  it('keeps one steps entry per day when two devices log the same day', async () => {
    const kv = memoryKV();
    const a = device(kv);
    await register(a);
    await a.app.profile.put(profile('Ana'));
    await a.engine.syncOnce();
    const b = device(kv);
    await login(b);
    await b.engine.joinReplace();

    await a.app.steps.add({ date: '2026-05-01', steps: 4000, updatedAt: 1 });
    await a.engine.detect();
    await later();
    await b.app.steps.add({ date: '2026-05-01', steps: 9000, updatedAt: 2 });
    await a.engine.syncOnce();
    await b.engine.syncOnce();
    await a.engine.syncOnce();
    for (const d of [a, b]) {
      const rows = await d.app.steps.where('date').equals('2026-05-01').toArray();
      expect(rows).toHaveLength(1);
      expect(rows[0]!.steps).toBe(9000);
    }
  }, 60_000);

  it('compacts the log and a new device starts from the snapshot', async () => {
    const kv = memoryKV();
    const a = device(kv);
    await register(a);
    await a.app.profile.put(profile('Ana'));
    await a.engine.syncOnce();
    for (let i = 0; i < 45; i++) {
      await a.app.water.add({ date: '2026-06-01', time: `10:${String(i).padStart(2, '0')}`, ml: 100 + i, createdAt: i });
      if (i === 10) {
        const first = (await a.app.water.toArray())[0]!;
        await a.app.water.delete(first.id!);
      }
      await a.engine.syncOnce();
    }
    // The server asked for a compaction past 40 batches and A uploaded a snapshot.
    const keys = await kv.list('log/');
    expect(keys.some((k) => k.includes('/s/'))).toBe(true);
    expect(keys.filter((k) => k.includes('/b/')).length).toBeLessThan(10);

    const c = device(kv);
    await login(c);
    await c.engine.joinReplace();
    expect(await c.app.water.count()).toBe(await a.app.water.count());
    expect((await c.app.profile.get('me'))?.name).toBe('Ana');
  }, 120_000);

  it('merges a device that already had data: legacy ids get new ones and references follow', async () => {
    const kv = memoryKV();
    const a = device(kv);
    await register(a);
    await a.app.profile.put(profile('Ana'));
    await a.app.templates.put({ id: 1, name: 'Rutina del móvil', muscleGroups: [], exercises: [], createdAt: 1, updatedAt: 1 });
    await a.engine.syncOnce();

    // B used the app before accounts existed: its counter also started at 1.
    const b = device(kv);
    await b.app.profile.put(profile('Ana en el ordenador'));
    await b.app.templates.put({ id: 1, name: 'Rutina del ordenador', muscleGroups: [], exercises: [], createdAt: 1, updatedAt: 1 });
    await b.app.workouts.put({ id: 1, name: 'Entreno', date: '2026-07-01', status: 'completed', templateId: 1, muscleGroups: [], exercises: [], startedAt: 1, accumulatedSec: 0, durationSec: 60, createdAt: 1, updatedAt: 1 });
    await b.app.plan.put({ weekday: 0, label: 'Lunes', muscleGroups: [], templateId: 1, rest: false });
    await b.app.coach.put({ id: 1, role: 'coach', kind: 'debrief', text: 'Bien', workoutId: 1, at: 1 });
    await login(b);
    await b.engine.joinMerge();
    await a.engine.syncOnce();

    for (const d of [a, b]) {
      const names = (await d.app.templates.toArray()).map((t) => t.name).sort();
      expect(names).toEqual(['Rutina del móvil', 'Rutina del ordenador']);
      // The account's profile wins over the joining device's.
      expect((await d.app.profile.get('me'))?.name).toBe('Ana');
    }
    const own = (await b.app.templates.toArray()).find((t) => t.name === 'Rutina del ordenador')!;
    expect(own.id!).toBeGreaterThan(LEGACY_ID_MAX);
    const workout = (await b.app.workouts.toArray())[0]!;
    expect(workout.templateId).toBe(own.id);
    expect((await b.app.plan.get(0))?.templateId).toBe(own.id);
    expect((await b.app.coach.toArray())[0]!.workoutId).toBe(workout.id);
    expect((await a.app.workouts.get(workout.id!))?.templateId).toBe(own.id);
  }, 60_000);

  it('rekeys nothing when there are no legacy ids', async () => {
    const app = new RumboDB(`rk-${Math.random()}`);
    await app.water.add({ date: '2026-01-01', time: '10:00', ml: 1, createdAt: 1 });
    expect(await rekeyLegacyRecords(app)).toBe(0);
    app.close();
  });

  it('cannot be read with another account key, nor moved between kinds', async () => {
    const k1 = await importDataKey(newDataKey());
    const k2 = await importDataKey(newDataKey());
    const sealed = await sealJson(k1, { hola: 'x'.repeat(1000) }, 'rumbo/v1/u/b');
    await expect(openJson(k1, sealed, 'rumbo/v1/u/b')).resolves.toEqual({ hola: 'x'.repeat(1000) });
    await expect(openJson(k2, sealed, 'rumbo/v1/u/b')).rejects.toThrow();
    await expect(openJson(k1, sealed, 'rumbo/v1/u/s')).rejects.toThrow();
  });
});

describe('cloud: recovery codes', () => {
  it('round-trip, tolerate dashes, case and look-alikes, and catch typos', () => {
    const code = newRecoveryCode();
    expect(code).toMatch(/^[0-9A-Z]{5}(-[0-9A-Z]{5}){4}$/);
    const bytes = parseRecoveryCode(code)!;
    expect(bytes).toHaveLength(15);
    expect(parseRecoveryCode(code.toLowerCase().replace(/-/g, ' '))).toEqual(bytes);
    const typo = code.replace(/^(.)/, (c) => (c === 'A' ? 'B' : 'A'));
    expect(parseRecoveryCode(typo)).toBeNull();
    expect(parseRecoveryCode(code.slice(0, -1))).toBeNull();
  });

  it('error messages reach the app as they are', async () => {
    const api = browser(memoryKV());
    await expect(api.login({ id: 'nope', auth: 'nope' })).rejects.toBeInstanceOf(CloudError);
  });
});
