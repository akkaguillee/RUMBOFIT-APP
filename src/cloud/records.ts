import { ALL_TABLES, db, type TableName } from '@/db/db';
import type { RecordKey } from './local';

/**
 * How each table's records travel. Every table of the app syncs except the
 * progress photos; the profile photo also stays on each device.
 */

/** Progress photos stay on the device that took them: they are never uploaded, not even encrypted. */
export const SYNCED_TABLES: readonly TableName[] = ALL_TABLES.filter((t) => t !== 'photos');
const SYNCED = new Set<string>(SYNCED_TABLES);
export const isSyncedTable = (t: unknown): t is TableName => typeof t === 'string' && SYNCED.has(t);

const keyPaths = new Map<TableName, string>();
export function keyPathOf(t: TableName): string {
  let k = keyPaths.get(t);
  if (!k) {
    k = db.table(t).schema.primKey.keyPath as string;
    keyPaths.set(t, k);
  }
  return k;
}

export const keyOf = (t: TableName, row: unknown): RecordKey => (row as Record<string, RecordKey>)[keyPathOf(t)]!;

/** Fields with a unique index besides the key (a single steps entry per date). */
export function uniqueFieldsOf(t: TableName): string[] {
  return db
    .table(t)
    .schema.indexes.filter((i) => i.unique && typeof i.keyPath === 'string')
    .map((i) => i.keyPath as string);
}

/** What leaves the device: the profile without its photo. */
export function outbound(t: TableName, v: unknown): unknown {
  if (t === 'profile' && v && typeof v === 'object' && 'photo' in v) {
    const { photo: _photo, ...rest } = v as Record<string, unknown>;
    return rest;
  }
  return v;
}

/** What is written here: an incoming profile keeps this device's own photo. */
export function inbound(t: TableName, remote: unknown, local: unknown): unknown {
  if (t === 'profile' && local && typeof local === 'object' && (local as { photo?: unknown }).photo) {
    return { ...(remote as object), photo: (local as { photo: unknown }).photo };
  }
  return remote;
}

/** JSON with sorted keys, so the same record always gives the same text. */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : stableStringify(x))).join(',')}]`;
  const o = v as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of Object.keys(o).sort()) {
    if (o[key] === undefined || typeof o[key] === 'function') continue;
    parts.push(`${JSON.stringify(key)}:${stableStringify(o[key])}`);
  }
  return `{${parts.join(',')}}`;
}

/** cyrb53: a fast 53-bit fingerprint. It only tells changes apart; it protects nothing. */
function cyrb53(str: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export const fingerprint = (t: TableName, v: unknown): string | null => (v === undefined || v === null ? null : cyrb53(stableStringify(outbound(t, v))));

/** Last writer wins; on the same millisecond the larger fingerprint wins, the same on every device. */
export const wins = (u1: number, h1: string | null, u2: number, h2: string | null) => u1 > u2 || (u1 === u2 && (h1 ?? '') > (h2 ?? ''));
