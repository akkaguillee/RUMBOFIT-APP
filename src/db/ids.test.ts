import { describe, expect, it } from 'vitest';
import { RumboDB } from './db';
import { LEGACY_ID_MAX, nextId } from './ids';

describe('record ids', () => {
  it('are unique, increasing and above the legacy counter', () => {
    const ids = Array.from({ length: 2000 }, () => nextId());
    expect(new Set(ids).size).toBe(ids.length);
    for (let i = 1; i < ids.length; i++) expect(ids[i]!).toBeGreaterThan(ids[i - 1]!);
    expect(ids[0]!).toBeGreaterThan(LEGACY_ID_MAX);
    expect(Number.isSafeInteger(nextId(Date.UTC(2400, 0, 1)))).toBe(true);
  });

  it('are given to new records of auto-numbered tables, and kept when set', async () => {
    const db = new RumboDB(`ids-${Math.random()}`);
    const a = (await db.water.add({ date: '2026-01-01', time: '10:00', ml: 250, createdAt: 1 })) as number;
    expect(a).toBeGreaterThan(LEGACY_ID_MAX);
    expect((await db.water.get(a))?.id).toBe(a);
    const b = (await db.water.add({ id: 7, date: '2026-01-01', time: '11:00', ml: 250, createdAt: 2 })) as number;
    expect(b).toBe(7);
    await db.notes.put({ date: '2026-01-01', text: 'hola', updatedAt: 1 });
    expect((await db.notes.get('2026-01-01'))?.text).toBe('hola');
    db.close();
  });
});
