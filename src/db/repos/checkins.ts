import { weekFacts, type Score, type WeeklyCheckin } from '@/domain/checkin';
import type { DateKey } from '@/domain/dates';
import { db } from '../db';
import { scheduleSync } from '../sync';

/** Saves the review of a week (one per week: saving again replaces it), with the week's facts as they are now. */
export async function saveCheckin(input: { week: DateKey; sleep: Score; energy: Score; stress: Score; note?: string }): Promise<WeeklyCheckin> {
  const [workouts, plan, weights, profile, existing] = await Promise.all([
    db.workouts.where('status').equals('completed').toArray(),
    db.plan.toArray(),
    db.weights.toArray(),
    db.profile.get('me'),
    db.checkins.where('week').equals(input.week).first(),
  ]);
  const now = Date.now();
  const facts = weekFacts(input.week, workouts, plan, weights, profile?.trainingDays?.length ?? 0);
  const note = input.note?.trim().slice(0, 500) || undefined;
  const record: WeeklyCheckin = {
    ...(existing?.id !== undefined ? { id: existing.id } : {}),
    week: input.week,
    sleep: input.sleep,
    energy: input.energy,
    stress: input.stress,
    ...(note ? { note } : {}),
    ...facts,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  const id = (await db.checkins.put(record)) as number;
  scheduleSync();
  return { ...record, id };
}

export async function deleteCheckin(id: number): Promise<void> {
  await db.checkins.delete(id);
  scheduleSync();
}
