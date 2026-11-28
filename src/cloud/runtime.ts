import Dexie, { type ObservabilitySet } from 'dexie';
import { db } from '@/db/db';
import { CloudError, cloudApi, isMissing, OfflineError } from './api';
import { WrongKeyError } from './crypto';
import { LockedError, SyncEngine } from './engine';
import { cloudDb, type Account } from './local';
import { isSyncedTable } from './records';
import { getCloudStatus, setCloudHint, setCloudStatus } from './status';

/**
 * When this device syncs: a moment after anything changes here, when the app
 * comes back to the screen or the connection returns, and every 15 seconds
 * while it is open and in use (every minute when nothing has happened for a
 * while). Hidden tabs do not poll, and with several tabs open only one does.
 */

export const engine = new SyncEngine({ app: db, local: cloudDb, api: cloudApi });

const LOCAL_DEBOUNCE_MS = 1200;
const POLL_ACTIVE_MS = 15_000;
const POLL_IDLE_MS = 60_000;
const ACTIVE_WINDOW_MS = 5 * 60_000;
const MAX_BACKOFF_MS = 5 * 60_000;

let active = false;
let listening = false;
let leader = false;
let localTimer: ReturnType<typeof setTimeout> | undefined;
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | null = null;
let again = false;
let failures = 0;
let lastActivity = Date.now();

const PART = new RegExp(`^idb://${db.name}/([^/]+)/`);

function onMutated(parts: ObservabilitySet): void {
  if (!active) return;
  for (const part of Object.keys(parts)) {
    const m = PART.exec(part);
    if (m && isSyncedTable(m[1])) {
      clearTimeout(localTimer);
      localTimer = setTimeout(() => void localCheck(), LOCAL_DEBOUNCE_MS);
      return;
    }
  }
}

const onVisibility = () => {
  if (!active) return;
  if (document.visibilityState === 'visible') void runSync();
  // Leaving the app: send what is waiting, if there is anything.
  else if (getCloudStatus().pending > 0) void runSync({ keepalive: true });
};
const onOnline = () => active && void runSync();

function listen(): void {
  if (listening) return;
  listening = true;
  Dexie.on('storagemutated', onMutated);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  // Only one tab polls: the one holding this lock (held until the tab closes).
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (locks?.request) {
    void locks.request('rumbo-cloud-poll', () => {
      leader = true;
      schedulePoll();
      return new Promise<void>(() => undefined);
    });
  } else {
    leader = true;
  }
}

function unlisten(): void {
  if (!listening) return;
  listening = false;
  Dexie.on('storagemutated').unsubscribe(onMutated);
  document.removeEventListener('visibilitychange', onVisibility);
  window.removeEventListener('online', onOnline);
}

function schedulePoll(delay?: number): void {
  clearTimeout(pollTimer);
  if (!active || !leader) return;
  const s = getCloudStatus().state;
  if (s === 'expired' || s === 'locked' || s === 'choice' || s === 'off') return;
  const wait = delay ?? (Date.now() - lastActivity < ACTIVE_WINDOW_MS ? POLL_ACTIVE_MS : POLL_IDLE_MS);
  pollTimer = setTimeout(() => {
    if (document.visibilityState === 'hidden') return;
    void runSync();
  }, wait);
}

async function refreshPending(): Promise<void> {
  setCloudStatus({ pending: await engine.pendingCount() });
}

/** A change on this device: scan first (no network) and only sync when something really changed. */
async function localCheck(): Promise<void> {
  if (!active || !(await cloudDb.getMeta<boolean>('joined'))) return;
  try {
    const n = await engine.exclusive(() => engine.detect());
    if (n > 0) {
      lastActivity = Date.now();
      await refreshPending();
      void runSync();
    }
  } catch (e) {
    console.warn('[cloud] scan failed', e);
  }
}

export function runSync(opts: { keepalive?: boolean } = {}): Promise<void> {
  if (!active) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let retryIn: number | undefined;
    try {
      if (!(await cloudDb.getMeta<boolean>('joined'))) return;
      setCloudStatus({ state: 'syncing' });
      const { changed, sent } = await engine.syncOnce(opts);
      failures = 0;
      if (changed || sent) lastActivity = Date.now();
      setCloudStatus({ state: 'idle', lastSync: Date.now(), error: undefined, pending: await engine.pendingCount() });
    } catch (e) {
      retryIn = handleError(e);
    } finally {
      running = null;
      if (again && active) {
        again = false;
        schedulePoll(300);
      } else {
        schedulePoll(retryIn);
      }
    }
  })();
  return running;
}

/** Shows what went wrong and returns when to try again (undefined: the normal rhythm, or never). */
function handleError(e: unknown): number | undefined {
  void refreshPending();
  if (e instanceof OfflineError) {
    setCloudStatus({ state: 'offline', error: undefined });
    return POLL_IDLE_MS;
  }
  if (e instanceof LockedError) {
    setCloudStatus({ state: 'locked', error: e.message });
    return undefined;
  }
  if (e instanceof CloudError && e.status === 401) {
    setCloudStatus({ state: 'expired', error: e.message });
    return undefined;
  }
  failures++;
  const message = isMissing(e)
    ? 'La sincronización no está disponible en esta versión de RUMBO.'
    : e instanceof WrongKeyError
      ? 'No se han podido descifrar los datos de tu cuenta. Cierra sesión y vuelve a entrar.'
      : e instanceof CloudError
        ? e.message
        : 'No se ha podido sincronizar. Lo volveremos a intentar.';
  if (!(e instanceof CloudError)) console.error('[cloud]', e);
  setCloudStatus({ state: 'error', error: message });
  return Math.min(MAX_BACKOFF_MS, 5000 * 2 ** Math.min(failures, 6));
}

let starting: Promise<void> | null = null;

/** Starts syncing if this device has an account (called at start-up). Safe to call again. */
export function startCloud(opts: { join?: boolean } = {}): Promise<void> {
  if (active) return Promise.resolve();
  starting ??= boot(opts).finally(() => (starting = null));
  return starting;
}

async function boot(opts: { join?: boolean }): Promise<void> {
  const account = await cloudDb.getMeta<Account>('account');
  if (!account) {
    setCloudHint(false);
    setCloudStatus({ state: 'off' }, true);
    return;
  }
  setCloudHint(true);
  active = true;
  setCloudStatus(
    {
      state: 'starting',
      email: account.email,
      createdAt: account.createdAt,
      pending: await engine.pendingCount(),
      lastSync: await cloudDb.getMeta<number>('lastSync'),
    },
    true,
  );
  listen();
  if (!(await cloudDb.loadDataKey())) {
    setCloudStatus({ state: 'locked' });
    return;
  }
  if (await cloudDb.getMeta<boolean>('choice')) {
    setCloudStatus({ state: 'choice' });
    return;
  }
  if (!(await cloudDb.getMeta<boolean>('joined'))) {
    // A sign-in that was interrupted before its first sync: finish it.
    if (opts.join !== false) await joinAccount().catch((e) => handleError(e));
    return;
  }
  void runSync();
}

export function stopCloud(): void {
  active = false;
  clearTimeout(localTimer);
  clearTimeout(pollTimer);
  unlisten();
}

export function isCloudActive(): boolean {
  return active;
}

/**
 * The first sync of a device that just signed in. A fresh account takes
 * everything from here; a device with no data of its own takes the
 * account's; a device with data asks the person.
 */
export async function joinAccount(): Promise<'done' | 'choice'> {
  setCloudStatus({ state: 'syncing' });
  if (!(await engine.remoteHasData())) {
    await engine.joinFresh();
  } else if ((await db.profile.count()) === 0) {
    await engine.joinReplace();
  } else {
    await cloudDb.setMeta('choice', true);
    setCloudStatus({ state: 'choice' });
    return 'choice';
  }
  await afterJoin();
  return 'done';
}

export async function resolveChoice(how: 'merge' | 'replace'): Promise<void> {
  setCloudStatus({ state: 'syncing' });
  try {
    if (how === 'merge') await engine.joinMerge();
    else await engine.joinReplace();
  } catch (e) {
    handleError(e);
    setCloudStatus({ state: 'choice' });
    throw e;
  }
  await cloudDb.meta.delete('choice');
  await afterJoin();
}

async function afterJoin(): Promise<void> {
  failures = 0;
  lastActivity = Date.now();
  await cloudDb.setMeta('lastSync', Date.now());
  setCloudStatus({ state: 'idle', lastSync: Date.now(), error: undefined, pending: await engine.pendingCount() });
  schedulePoll();
}
