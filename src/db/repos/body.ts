import type { DateKey } from '@/domain/dates';
import { todayKey } from '@/domain/dates';
import { MEASURES, measureError, type MeasureKey } from '@/domain/body/measurements';
import type { MeasurementEntry } from '@/domain/types';
import { ValidationError } from '@/domain/validation';
import { db } from '../db';

/** Body measurements: one entry per day (a second save that day updates it). */

export const MEASURE_GOALS_KEY = 'measureGoals';
export type MeasureGoals = Partial<Record<MeasureKey, number>>;

export type MeasurementInput = Partial<Record<MeasureKey, number | null>> & { date: DateKey; note?: string };

export async function saveMeasurement(input: MeasurementInput): Promise<number> {
  if (input.date > todayKey()) throw new ValidationError('La fecha no puede estar en el futuro.');
  const values: Partial<Record<MeasureKey, number>> = {};
  for (const m of MEASURES) {
    const v = input[m.key];
    if (v === null || v === undefined) continue;
    const err = measureError(m.key, v);
    if (err) throw new ValidationError(err);
    values[m.key] = Math.round(v * 10) / 10;
  }
  if (!Object.keys(values).length) throw new ValidationError('Escribe al menos una medida.');
  const now = Date.now();
  const note = input.note?.trim().slice(0, 200) || undefined;
  return db.transaction('rw', db.measurements, async () => {
    const same = await db.measurements.where('date').equals(input.date).first();
    if (same?.id !== undefined) {
      await db.measurements.put({ ...same, ...values, note: note ?? same.note, updatedAt: now });
      return same.id;
    }
    const entry: MeasurementEntry = { date: input.date, ...values, note, createdAt: now, updatedAt: now };
    return (await db.measurements.add(entry)) as number;
  });
}

export async function deleteMeasurement(id: number): Promise<void> {
  await db.measurements.delete(id);
}

export async function setMeasureGoal(key: MeasureKey, value: number | null): Promise<void> {
  if (value !== null) {
    const err = measureError(key, value);
    if (err) throw new ValidationError(err);
  }
  await db.transaction('rw', db.settings, async () => {
    const goals = ((await db.settings.get(MEASURE_GOALS_KEY))?.value as MeasureGoals | undefined) ?? {};
    const next = { ...goals };
    if (value === null) delete next[key];
    else next[key] = Math.round(value * 10) / 10;
    await db.settings.put({ key: MEASURE_GOALS_KEY, value: next });
  });
}
