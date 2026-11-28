import { getStore } from '@netlify/blobs';

/**
 * The storage the cloud functions need, behind a small interface so the same
 * code runs on Netlify Blobs in production and in memory in the tests.
 *
 * Everything is read with strong consistency. The only writes that must not
 * race are guarded by the store itself: `onlyIfNew` (a key is created once)
 * and `onlyIfMatch` (a record changes only if nobody changed it since it was
 * read). Netlify Blobs performs both atomically.
 */

export interface Entry<T> {
  value: T;
  etag: string;
}

export interface WriteOptions {
  onlyIfNew?: boolean;
  onlyIfMatch?: string;
}

export interface KV {
  getJSON<T>(key: string): Promise<Entry<T> | null>;
  getText(key: string): Promise<string | null>;
  /** Returns false when a condition was not met (the key existed, or the etag changed). */
  setJSON(key: string, value: unknown, opts?: WriteOptions): Promise<boolean>;
  setText(key: string, value: string, opts?: WriteOptions): Promise<boolean>;
  /** Keys under a prefix, in any order. */
  list(prefix: string): Promise<string[]>;
  delete(key: string): Promise<void>;
}

/**
 * Netlify Blobs, opened per request so the deploy's credentials are picked up.
 * Imported statically: the function bundler only packs what it can see.
 */
export async function blobsKV(name: string): Promise<KV> {
  const store = getStore({ name, consistency: 'strong' });
  const conditions = (o?: WriteOptions) => (o?.onlyIfNew ? { onlyIfNew: true } : o?.onlyIfMatch ? { onlyIfMatch: o.onlyIfMatch } : {});
  return {
    async getJSON<T>(key: string) {
      const r = await store.getWithMetadata(key, { type: 'json' });
      if (!r || r.data === null || r.data === undefined) return null;
      return { value: r.data as T, etag: r.etag ?? '' };
    },
    async getText(key) {
      const r = await store.get(key, { type: 'text' });
      return r ?? null;
    },
    async setJSON(key, value, opts) {
      return (await store.setJSON(key, value, conditions(opts))).modified;
    },
    async setText(key, value, opts) {
      return (await store.set(key, value, conditions(opts))).modified;
    },
    async list(prefix) {
      const { blobs } = await store.list({ prefix });
      return blobs.map((b) => b.key);
    },
    async delete(key) {
      await store.delete(key);
    },
  };
}

/**
 * Site-wide stores are shared by every deploy, so deploy previews and branch
 * deploys get their own store and can never read or overwrite real accounts.
 */
export function storeName(deployContext: string | undefined): string {
  const ctx = (deployContext ?? 'production').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40);
  return ctx === 'production' ? 'rumbo-cloud' : `rumbo-cloud-${ctx}`;
}

/** In-memory store with the same conditional semantics (tests and local runs). */
export function memoryKV(): KV & { size(): number } {
  const data = new Map<string, { raw: string; etag: string }>();
  let n = 0;
  const write = (key: string, raw: string, opts?: WriteOptions) => {
    const cur = data.get(key);
    if (opts?.onlyIfNew && cur) return false;
    if (opts?.onlyIfMatch !== undefined && (!cur || cur.etag !== opts.onlyIfMatch)) return false;
    data.set(key, { raw, etag: `"${++n}"` });
    return true;
  };
  return {
    async getJSON<T>(key: string) {
      const cur = data.get(key);
      return cur ? { value: JSON.parse(cur.raw) as T, etag: cur.etag } : null;
    },
    async getText(key) {
      return data.get(key)?.raw ?? null;
    },
    async setJSON(key, value, opts) {
      return write(key, JSON.stringify(value), opts);
    },
    async setText(key, value, opts) {
      return write(key, value, opts);
    },
    async list(prefix) {
      return [...data.keys()].filter((k) => k.startsWith(prefix));
    },
    async delete(key) {
      data.delete(key);
    },
    size: () => data.size,
  };
}
