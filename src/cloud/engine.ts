import Dexie from 'dexie';
import type { RumboDB, TableName } from '@/db/db';
import { LEGACY_ID_MAX } from '@/db/ids';
import { LIMITS, type PullResult } from '@/domain/cloud/protocol';
import type { CloudApi } from './api';
import { openJson, sealJson } from './crypto';
import type { Account, CloudDB, OutboxRow, RecordKey, ShadowRow } from './local';
import { fingerprint, inbound, isSyncedTable, keyOf, outbound, SYNCED_TABLES, uniqueFieldsOf, wins } from './records';

/**
 * The sync engine of one device.
 *
 * Local-first: the app keeps reading and writing its own database as always.
 * The engine notices what changed by comparing every record with the
 * fingerprint it had when it was last synced (no hooks in the app's code
 * paths, so imports, restores and bulk edits are all caught), queues those
 * changes, sends them encrypted and applies what the other devices sent.
 *
 * Conflicts are settled per record by the last write (clock corrected to the
 * server's), the same way on every device, so all of them end up identical.
 * Deletions travel as tombstones, kept for 180 days.
 */

export interface Change {
  t: TableName;
  k: RecordKey;
  v: unknown;
  u: number;
}

interface BatchPayload {
  v: 1;
  c: Change[];
}

interface SnapshotPayload {
  v: 1;
  seq: number;
  c: Change[];
}

/** 'join': this device just signed in and its records the account does not know about lose to the account's copy. */
type Mode = 'sync' | 'join';

const TOMBSTONE_DAYS = 180;
const DAY = 86_400_000;
/** Uncompressed size of one batch: small enough to fit the limit even if nothing compresses. */
const BATCH_CHARS = 700_000;
/** Settings that point at templates by id. */
const PLAN_UNDO_KEY = 'planUndo';

export interface EngineDeps {
  app: RumboDB;
  local: CloudDB;
  api: CloudApi;
}

export class SyncEngine {
  private skew = 0;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(readonly deps: EngineDeps) {}

  /** Device clock corrected to the server's. */
  now(): number {
    return Date.now() + this.skew;
  }

  private noteServerTime(serverNow: number): void {
    if (!Number.isFinite(serverNow)) return;
    const measured = serverNow - Date.now();
    // Smoothed, so one slow answer does not move it much.
    this.skew = this.skew === 0 ? measured : Math.round(this.skew * 0.7 + measured * 0.3);
  }

  /** One thing at a time: in this tab, and across tabs where the browser can lock. */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = () => {
      const locks = (globalThis.navigator as Navigator | undefined)?.locks;
      return locks?.request ? (locks.request(`rumbo-cloud:${this.deps.local.name}`, fn) as Promise<T>) : fn();
    };
    const next = this.chain.then(run, run);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async key(): Promise<CryptoKey> {
    const k = await this.deps.local.loadDataKey();
    if (!k) throw new LockedError();
    return k;
  }

  private async account(): Promise<Account> {
    const a = await this.deps.local.getMeta<Account>('account');
    if (!a) throw new Error('No hay ninguna cuenta en este dispositivo.');
    return a;
  }

  private aad = (uid: string, kind: 'b' | 's') => `rumbo/v1/${uid}/${kind}`;

  pendingCount(): Promise<number> {
    return this.deps.local.outbox.count();
  }

  // ── Noticing local changes ───────────────────────────────────────────

  /** Compares the tables with their fingerprints and queues what changed. Returns how many records. */
  async detect(tables: readonly TableName[] = SYNCED_TABLES): Promise<number> {
    const { app, local } = this.deps;
    const u = this.now();
    const shadowPuts: ShadowRow[] = [];
    const outPuts: OutboxRow[] = [];
    for (const t of tables) {
      const [rows, shadows] = await Promise.all([
        app.table(t).toArray(),
        local.shadow.where('[t+k]').between([t, Dexie.minKey], [t, Dexie.maxKey]).toArray(),
      ]);
      const known = new Map<RecordKey, ShadowRow>(shadows.map((s) => [s.k, s]));
      for (const row of rows) {
        const k = keyOf(t, row);
        const h = fingerprint(t, row);
        const s = known.get(k);
        known.delete(k);
        if (s && s.h === h) continue;
        shadowPuts.push({ t, k, h, u });
        outPuts.push({ t, k, v: outbound(t, row), u });
      }
      for (const s of known.values()) {
        if (s.h === null) continue;
        shadowPuts.push({ t, k: s.k, h: null, u });
        outPuts.push({ t, k: s.k, v: null, u });
      }
    }
    if (shadowPuts.length) {
      await local.transaction('rw', local.shadow, local.outbox, async () => {
        await local.shadow.bulkPut(shadowPuts);
        await local.outbox.bulkPut(outPuts);
      });
    }
    return shadowPuts.length;
  }

  // ── Applying the other devices' changes ──────────────────────────────

  async apply(changes: readonly Change[], mode: Mode = 'sync'): Promise<number> {
    const { app, local } = this.deps;
    // The winner of each record within this lot, by the same rule every device uses.
    const best = new Map<string, Change & { h: string | null }>();
    for (const c of changes) {
      if (!isSyncedTable(c.t) || c.k === undefined || c.k === null || !Number.isFinite(c.u)) continue;
      const h = fingerprint(c.t, c.v);
      const id = `${c.t}\u0000${typeof c.k}\u0000${c.k}`;
      const cur = best.get(id);
      if (!cur || wins(c.u, h, cur.u, cur.h)) best.set(id, { ...c, v: c.v ?? null, h });
    }
    const list = [...best.values()];
    if (!list.length) return 0;
    const tables = [...new Set(list.map((c) => c.t))];
    const keys = list.map((c) => [c.t, c.k] as [TableName, RecordKey]);
    const [shadows, outs] = await Promise.all([local.shadow.bulkGet(keys), local.outbox.bulkGet(keys)]);
    // Tables with a unique field need the fingerprints of all their records to settle a clash.
    const uniqueShadow = new Map<TableName, Map<RecordKey, ShadowRow>>();
    for (const t of tables) {
      if (!uniqueFieldsOf(t).length) continue;
      const rows = await local.shadow.where('[t+k]').between([t, Dexie.minKey], [t, Dexie.maxKey]).toArray();
      uniqueShadow.set(t, new Map(rows.map((r) => [r.k, r])));
    }

    const shadowPuts: ShadowRow[] = [];
    const outPuts: OutboxRow[] = [];
    const outDeletes: [TableName, RecordKey][] = [];
    const t0 = this.now();
    let written = 0;

    const localTime = (s: ShadowRow | undefined, lh: string | null): number => {
      if (lh === null && (!s || s.h === null)) return s?.u ?? -Infinity;
      if (s && s.h === lh) return s.u;
      if (!s && mode === 'join') return -Infinity;
      // Edited here and not scanned yet: as recent as it gets.
      return t0;
    };

    await app.transaction('rw', tables.map((t) => app.table(t)), async () => {
      for (let i = 0; i < list.length; i++) {
        const c = list[i]!;
        const s = shadows[i];
        const o = outs[i];
        const table = app.table(c.t);
        const current = await table.get(c.k);
        const lh = fingerprint(c.t, current);
        const lu = localTime(s, lh);

        if (lh === c.h) {
          shadowPuts.push({ t: c.t, k: c.k, h: c.h, u: Math.max(lu, c.u) });
          if (o && o.u <= c.u) outDeletes.push([c.t, c.k]);
          continue;
        }
        if (!wins(c.u, c.h, lu, lh)) continue;

        if (c.v === null) {
          await table.delete(c.k);
        } else {
          const value = inbound(c.t, c.v, current) as Record<string, unknown>;
          let blocked = false;
          for (const field of uniqueFieldsOf(c.t)) {
            const other = (await table.where(field).equals(value[field] as string).first()) as Record<string, unknown> | undefined;
            if (!other) continue;
            const ok = keyOf(c.t, other);
            if (ok === c.k) continue;
            const os = uniqueShadow.get(c.t)?.get(ok);
            const oh = fingerprint(c.t, other);
            const ou = os && os.h === oh ? os.u : mode === 'join' && !os ? -Infinity : t0;
            const u = Math.max(c.u, Number.isFinite(ou) ? ou : c.u) + 1;
            if (wins(c.u, c.h, ou, oh)) {
              // The incoming record takes the slot: the other one is deleted everywhere.
              await table.delete(ok);
              shadowPuts.push({ t: c.t, k: ok, h: null, u });
              outPuts.push({ t: c.t, k: ok, v: null, u });
            } else {
              // This device's record keeps the slot: the incoming one is deleted everywhere.
              blocked = true;
              shadowPuts.push({ t: c.t, k: c.k, h: null, u });
              outPuts.push({ t: c.t, k: c.k, v: null, u });
            }
          }
          if (blocked) continue;
          try {
            await table.put(value);
          } catch (e) {
            console.warn('[cloud] no se pudo aplicar un cambio', c.t, e);
            continue;
          }
        }
        written++;
        shadowPuts.push({ t: c.t, k: c.k, h: c.h, u: c.u });
        if (o) outDeletes.push([c.t, c.k]);
      }
    });

    await local.transaction('rw', local.shadow, local.outbox, async () => {
      if (outDeletes.length) await local.outbox.bulkDelete(outDeletes);
      if (shadowPuts.length) await local.shadow.bulkPut(shadowPuts);
      if (outPuts.length) await local.outbox.bulkPut(outPuts);
    });
    return written;
  }

  // ── Talking to the server ────────────────────────────────────────────

  /** Reads everything new. Returns whether the server asked for a compaction. */
  async pull(mode: Mode = 'sync'): Promise<{ compact: boolean; changed: number; head: number }> {
    const { api, local } = this.deps;
    const key = await this.key();
    const { uid } = await this.account();
    let cursor = (await local.getMeta<number>('cursor')) ?? 0;
    let compact = false;
    let changed = 0;
    for (let page = 0; page < 100; page++) {
      const res: PullResult = await api.pull(cursor);
      this.noteServerTime(res.now);
      if (res.reset) {
        // The server has less than this device saw (its data was reset): send everything again.
        await local.transaction('rw', local.shadow, local.meta, async () => {
          await local.shadow.clear();
          await local.meta.put({ key: 'cursor', value: 0 });
        });
        cursor = 0;
        await this.detect();
        continue;
      }
      const changes: Change[] = [];
      if (res.snapshot) {
        const snap = await openJson<SnapshotPayload>(key, res.snapshot.data, this.aad(uid, 's'));
        const present = new Set(snap.c.map((c) => `${c.t}\u0000${typeof c.k}\u0000${c.k}`));
        changes.push(...snap.c);
        // Records this device had synced that the snapshot no longer has were deleted long ago.
        const [shadows, outbox] = await Promise.all([local.shadow.toArray(), local.outbox.toArray()]);
        const queued = new Set(outbox.map((o) => `${o.t}\u0000${typeof o.k}\u0000${o.k}`));
        for (const s of shadows) {
          const id = `${s.t}\u0000${typeof s.k}\u0000${s.k}`;
          if (s.h !== null && !present.has(id) && !queued.has(id)) changes.push({ t: s.t, k: s.k, v: null, u: s.u + 1 });
        }
      }
      for (const b of res.batches) changes.push(...(await openJson<BatchPayload>(key, b.data, this.aad(uid, 'b'))).c);
      changed += await this.apply(changes, mode);
      cursor = res.seq;
      await local.setMeta('cursor', cursor);
      compact = res.compact;
      if (!res.more) break;
    }
    return { compact, changed, head: cursor };
  }

  /** Sends the queued changes in batches. */
  async push(keepalive = false): Promise<number> {
    const { api, local } = this.deps;
    const rows = await local.outbox.toArray();
    if (!rows.length) return 0;
    const key = await this.key();
    const { uid } = await this.account();
    const chunks: OutboxRow[][] = [];
    let cur: OutboxRow[] = [];
    let size = 0;
    for (const r of rows) {
      const n = JSON.stringify(r.v ?? null).length + 64;
      if (n > BATCH_CHARS) {
        console.warn('[cloud] registro demasiado grande para sincronizar', r.t, r.k);
        continue;
      }
      if (size + n > BATCH_CHARS && cur.length) {
        chunks.push(cur);
        cur = [];
        size = 0;
      }
      cur.push(r);
      size += n;
    }
    if (cur.length) chunks.push(cur);

    let sent = 0;
    for (const chunk of chunks) {
      const payload: BatchPayload = { v: 1, c: chunk.map((r) => ({ t: r.t, k: r.k, v: r.v ?? null, u: r.u })) };
      const sealed = await sealJson(key, payload, this.aad(uid, 'b'));
      const res = await api.push(sealed, keepalive && sealed.length < 60_000);
      this.noteServerTime(res.now);
      await local.transaction('rw', local.outbox, local.meta, async () => {
        // Only what has not changed again since it was sent leaves the queue.
        const now = await local.outbox.bulkGet(chunk.map((r) => [r.t, r.k] as [TableName, RecordKey]));
        await local.outbox.bulkDelete(chunk.filter((r, i) => now[i] && now[i]!.u === r.u).map((r) => [r.t, r.k] as [TableName, RecordKey]));
        // Nobody wrote in between: no need to read this batch back.
        const cursor = ((await local.meta.get('cursor'))?.value as number | undefined) ?? 0;
        if (res.seq === cursor + 1) await local.meta.put({ key: 'cursor', value: res.seq });
      });
      sent += chunk.length;
    }
    return sent;
  }

  /**
   * Uploads one encrypted copy of everything, so new devices and devices that
   * were away for long read one object instead of the whole history. Only when
   * this device is up to date and has nothing of its own left to send.
   */
  async compact(): Promise<boolean> {
    const { app, api, local } = this.deps;
    await this.detect();
    if ((await local.outbox.count()) > 0) return false;
    const key = await this.key();
    const { uid } = await this.account();
    const seq = (await local.getMeta<number>('cursor')) ?? 0;
    if (seq < 1) return false;
    const shadows = await local.shadow.toArray();
    const byKey = new Map(shadows.map((s) => [`${s.t}\u0000${typeof s.k}\u0000${s.k}`, s]));
    const c: Change[] = [];
    for (const t of SYNCED_TABLES) {
      for (const row of await app.table(t).toArray()) {
        const k = keyOf(t, row);
        const s = byKey.get(`${t}\u0000${typeof k}\u0000${k}`);
        if (!s || s.h !== fingerprint(t, row)) return false;
        c.push({ t, k, v: outbound(t, row), u: s.u });
      }
    }
    const horizon = this.now() - TOMBSTONE_DAYS * DAY;
    for (const s of shadows) if (s.h === null && s.u > horizon) c.push({ t: s.t, k: s.k, v: null, u: s.u });
    const sealed = await sealJson(key, { v: 1, seq, c } satisfies SnapshotPayload, this.aad(uid, 's'));
    if (sealed.length > LIMITS.snapshotChars) return false;
    const { stored } = await api.snapshot(seq, sealed);
    // Tombstones older than the horizon are no longer needed here either.
    const old = shadows.filter((s) => s.h === null && s.u <= horizon).map((s) => [s.t, s.k] as [TableName, RecordKey]);
    if (old.length) await local.shadow.bulkDelete(old);
    return stored;
  }

  /** A full round: notice local changes, read the others', send ours, and compact when asked. */
  async syncOnce(opts: { keepalive?: boolean } = {}): Promise<{ changed: number; sent: number }> {
    return this.exclusive(async () => {
      await this.key();
      await this.detect();
      const { compact, changed } = await this.pull('sync');
      const sent = await this.push(opts.keepalive);
      if (compact) await this.compact();
      await this.deps.local.setMeta('lastSync', Date.now());
      return { changed, sent };
    });
  }

  // ── Joining an account ───────────────────────────────────────────────

  /** Whether the account already holds data (a fresh account does not). */
  async remoteHasData(): Promise<boolean> {
    const res = await this.deps.api.pull(0);
    this.noteServerTime(res.now);
    return res.seq > 0;
  }

  /** Keeps this device's records and adds the account's (the account's copy wins where both have the same record). */
  async joinMerge(): Promise<void> {
    await this.exclusive(async () => {
      await rekeyLegacyRecords(this.deps.app);
      await this.pull('join');
      await this.detect();
      await this.push();
      await this.deps.local.setMeta('joined', true);
    });
  }

  /** Replaces this device's records with the account's. */
  async joinReplace(): Promise<void> {
    await this.exclusive(async () => {
      const { app } = this.deps;
      await app.transaction('rw', SYNCED_TABLES.map((t) => app.table(t)), async () => {
        for (const t of SYNCED_TABLES) await app.table(t).clear();
      });
      await this.pull('join');
      await this.deps.local.setMeta('joined', true);
    });
  }

  /** A brand-new account: everything on this device goes up. */
  async joinFresh(): Promise<void> {
    await this.deps.local.setMeta('joined', true);
    await this.syncOnce();
  }
}

export class LockedError extends Error {
  constructor() {
    super('Vuelve a iniciar sesión en este dispositivo para seguir sincronizando.');
  }
}

/**
 * Records created before unique ids (ids below 2³²) could clash with the same
 * ids on another device. Before merging, give them new ids and update every
 * reference to them (sessions → routine, week → routine, coach → session).
 */
export async function rekeyLegacyRecords(app: RumboDB): Promise<number> {
  const { nextId } = await import('@/db/ids');
  const auto = app.tables.filter((t) => t.schema.primKey.auto).map((t) => t.name as TableName);
  let moved = 0;
  await app.transaction('rw', [...auto, 'plan', 'settings'].map((t) => app.table(t)), async () => {
    const data = new Map<TableName, Record<string, unknown>[]>();
    const maps = new Map<TableName, Map<number, number>>();
    for (const t of auto) {
      const rows = (await app.table(t).toArray()) as Record<string, unknown>[];
      data.set(t, rows);
      const m = new Map<number, number>();
      for (const r of rows) if (typeof r.id === 'number' && r.id < LEGACY_ID_MAX) m.set(r.id, nextId());
      maps.set(t, m);
    }
    if ([...maps.values()].every((m) => m.size === 0)) return;
    const T = (id: unknown) => (typeof id === 'number' ? (maps.get('templates')?.get(id) ?? id) : id);
    const W = (id: unknown) => (typeof id === 'number' ? (maps.get('workouts')?.get(id) ?? id) : id);

    for (const t of auto) {
      const m = maps.get(t)!;
      const rows = data.get(t)!;
      const next: Record<string, unknown>[] = [];
      for (const r of rows) {
        const n: Record<string, unknown> = { ...r };
        if (typeof r.id === 'number' && m.has(r.id)) n.id = m.get(r.id);
        if (t === 'workouts' && r.templateId !== undefined) n.templateId = T(r.templateId);
        if (t === 'coach') {
          if (r.workoutId !== undefined) n.workoutId = W(r.workoutId);
          if (Array.isArray(r.changes)) n.changes = r.changes.map((c: Record<string, unknown>) => (typeof c.templateId === 'number' ? { ...c, templateId: T(c.templateId) } : c));
        }
        if (n.id !== r.id || n.templateId !== r.templateId || n.workoutId !== r.workoutId || n.changes !== r.changes) next.push(n);
      }
      if (m.size) await app.table(t).bulkDelete([...m.keys()]);
      if (next.length) await app.table(t).bulkPut(next);
      moved += m.size;
    }
    const plan = (await app.table('plan').toArray()) as Record<string, unknown>[];
    const days = plan.filter((d) => T(d.templateId) !== d.templateId).map((d) => ({ ...d, templateId: T(d.templateId) }));
    if (days.length) await app.table('plan').bulkPut(days);
    const undo = (await app.table('settings').get(PLAN_UNDO_KEY)) as { key: string; value: { templates?: Record<string, unknown>[]; plan?: Record<string, unknown>[] } } | undefined;
    if (undo?.value) {
      await app.table('settings').put({
        key: PLAN_UNDO_KEY,
        value: {
          ...undo.value,
          templates: undo.value.templates?.map((x) => ({ ...x, id: T(x.id) })),
          plan: undo.value.plan?.map((d) => ({ ...d, templateId: T(d.templateId) })),
        },
      });
    }
  });
  return moved;
}
