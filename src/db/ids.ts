import type Dexie from 'dexie';

/**
 * Ids for the tables that number their records (weights, water, workouts…).
 *
 * IndexedDB's own counter starts at 1 on every device, so two devices
 * signed in to the same account would give different records the same id.
 * Instead each new record gets the second it was created followed by 16
 * random bits, kept increasing on this device: ids still sort by creation,
 * stay well inside the safe integer range for centuries, and two devices
 * would only collide by creating a record in the same table in the same
 * second with the same 1-in-65 536 draw.
 */

const EPOCH = Date.UTC(2024, 0, 1);

/** Records created before this scheme use the old counter and stay below this. */
export const LEGACY_ID_MAX = 2 ** 32;

let last = 0;

export function nextId(now = Date.now()): number {
  const base = Math.floor((now - EPOCH) / 1000) * 65_536 + Math.floor(Math.random() * 65_536);
  last = base > last ? base : last + 1;
  return last;
}

/** Every table whose key is auto-incremented gets its ids from `nextId`. */
export function installIds(db: Dexie): void {
  for (const table of db.tables) {
    if (!table.schema.primKey.auto) continue;
    table.hook('creating', (primKey) => (primKey === undefined || primKey === null ? nextId() : undefined));
  }
}
