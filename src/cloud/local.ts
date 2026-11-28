import Dexie, { type Table } from 'dexie';
import { idbFactoryProxy, keyRangeProxy } from '@/db/backend';
import type { TableName } from '@/db/db';

/**
 * What the device keeps about the account, apart from the app's own data:
 *
 *   meta    the account (email, ids), the data key, the read position…
 *   shadow  a fingerprint and timestamp of every record as last synced,
 *           so a scan can tell what changed on this device
 *   outbox  changes made here that the server has not confirmed yet
 *
 * It is a separate database so the app's backups and «Eliminar todos mis
 * datos» never touch the account, and signing out removes all of it.
 */

export type RecordKey = string | number;

export interface ShadowRow {
  t: TableName;
  k: RecordKey;
  /** Fingerprint of the synced value, or null for a deleted record. */
  h: string | null;
  /** When that value was written (ms, corrected to the server clock). */
  u: number;
}

export interface OutboxRow {
  t: TableName;
  k: RecordKey;
  /** The new value, or null to delete. */
  v: unknown;
  u: number;
}

export interface Account {
  email: string;
  /** Hash of the email: how the server finds the account. */
  id: string;
  uid: string;
  createdAt: number;
  iter: number;
}

interface MetaRow {
  key: string;
  value: unknown;
}

export class CloudDB extends Dexie {
  meta!: Table<MetaRow, string>;
  shadow!: Table<ShadowRow, [TableName, RecordKey]>;
  outbox!: Table<OutboxRow, [TableName, RecordKey]>;
  /** The data key in memory, for stores that cannot keep a CryptoKey (the temporary in-memory one). */
  private memoryKey: CryptoKey | null = null;

  constructor(name = 'rumbo-cloud') {
    super(name, { indexedDB: idbFactoryProxy, IDBKeyRange: keyRangeProxy });
    this.version(1).stores({ meta: 'key', shadow: '[t+k]', outbox: '[t+k]' });
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return (await this.meta.get(key))?.value as T | undefined;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    await this.meta.put({ key, value });
  }

  async saveDataKey(key: CryptoKey): Promise<void> {
    this.memoryKey = key;
    try {
      await this.setMeta('dek', key);
    } catch {
      /* Kept for this session only: after a reload the password is asked again. */
    }
  }

  async loadDataKey(): Promise<CryptoKey | null> {
    if (this.memoryKey) return this.memoryKey;
    try {
      const k = await this.getMeta<CryptoKey>('dek');
      if (k && typeof k === 'object' && 'algorithm' in k) this.memoryKey = k;
    } catch {
      /* unreadable: treated as missing */
    }
    return this.memoryKey;
  }

  /** Forgets the account on this device: keys, positions, fingerprints and unsent changes. */
  async clearAll(): Promise<void> {
    this.memoryKey = null;
    await this.transaction('rw', this.meta, this.shadow, this.outbox, async () => {
      await this.meta.clear();
      await this.shadow.clear();
      await this.outbox.clear();
    });
  }
}

export const cloudDb = new CloudDB();
