import { keyToTimestamp, todayKey } from '@/domain/dates';
import { measureOf, parseHistory, type HistoryError, type HistoryFile, type WeightUnit } from '@/domain/training/historyImport';
import { trainedMuscles, uid } from '@/domain/training/stats';
import type { SetEntry, Workout, WorkoutExercise } from '@/domain/types';
import { db, type StoredCustomExercise } from '../db';
import { makeResolver, scheduleSync } from '../sync';

/** Reading another app's history and adding it to RUMBO as completed sessions. */

export interface HistoryPreview {
  file: HistoryFile;
  /** Sessions already in RUMBO (same day, name and time): left out, so importing twice adds nothing. */
  duplicates: number;
  /** Sessions that would be added. */
  fresh: number;
  /** Exercises recognised in the catalogue or among the person's own. */
  recognised: number;
  /** Exercise names that will become custom exercises. */
  created: string[];
  range: { from: string; to: string };
}

const sessionKey = (date: string, name: string, time?: string) => `${date}|${time ?? ''}|${name.trim().toLowerCase()}`;

export async function previewHistory(text: string, unit: WeightUnit): Promise<HistoryPreview | { error: HistoryError }> {
  const library = (await db.exercises.toArray()).filter((e) => !e.archived).map((e) => ({ id: e.id, name: e.name }));
  const parsed = parseHistory(text, { unit, library });
  if ('error' in parsed) return parsed;
  const existing = new Set((await db.workouts.toArray()).map((w) => sessionKey(w.date, w.name, w.time)));
  const fresh = parsed.workouts.filter((w) => w.date <= todayKey() && !existing.has(sessionKey(w.date, w.name, w.time)));
  const names = new Map<string, boolean>();
  for (const w of parsed.workouts) for (const e of w.exercises) names.set(e.name, !!e.match);
  return {
    file: { ...parsed, workouts: fresh },
    duplicates: parsed.workouts.length - fresh.length,
    fresh: fresh.length,
    recognised: [...names.values()].filter(Boolean).length,
    created: [...names.entries()].filter(([, ok]) => !ok).map(([n]) => n),
    range: { from: parsed.workouts[0]!.date, to: parsed.workouts.at(-1)!.date },
  };
}

/** Adds the sessions in one transaction (all or nothing). Returns how many sessions and new exercises. */
export async function importHistory(file: HistoryFile): Promise<{ sessions: number; exercises: number }> {
  const now = Date.now();
  let createdCount = 0;
  await db.transaction('rw', db.workouts, db.exercises, async () => {
    const custom = await db.exercises.toArray();
    const created = new Map<string, string>();
    const newRecords: StoredCustomExercise[] = [];
    for (const w of file.workouts) {
      for (const e of w.exercises) {
        if (e.match || created.has(e.name)) continue;
        const id = `custom-${uid()}`;
        created.set(e.name, id);
        newRecords.push({
          id,
          name: e.name.slice(0, 60),
          muscle: e.muscle ?? 'full_body',
          measure: measureOf(w.exercises.filter((x) => x.name === e.name).flatMap((x) => x.sets)),
          equipment: 'Importado',
          custom: true,
          createdAt: now,
        });
      }
    }
    if (newRecords.length) await db.exercises.bulkPut(newRecords);
    createdCount = newRecords.length;
    const resolve = makeResolver([...custom, ...newRecords]);

    const workouts: Workout[] = file.workouts.map((w) => {
      const startedAt = Math.min(now, keyToTimestamp(w.date, w.time ?? '12:00'));
      const exercises: WorkoutExercise[] = w.exercises.map((e) => ({
        uid: uid(),
        exerciseId: e.match?.id ?? created.get(e.name)!,
        restSec: 90,
        notes: e.notes?.slice(0, 500),
        sets: e.sets.map(
          (s): SetEntry => ({
            uid: uid(),
            kg: s.kg,
            reps: s.reps,
            durationSec: s.durationSec,
            distanceKm: s.distanceKm,
            kind: s.kind === 'normal' ? undefined : s.kind,
            rpe: s.rpe,
            done: true,
            completedAt: startedAt,
          }),
        ),
      }));
      const durationSec = w.durationSec ?? 0;
      const record: Workout = {
        name: w.name.slice(0, 60),
        date: w.date,
        time: w.time,
        status: 'completed',
        muscleGroups: [],
        exercises,
        startedAt,
        accumulatedSec: durationSec,
        durationSec,
        endedAt: startedAt + durationSec * 1000,
        notes: w.notes?.slice(0, 1000),
        createdAt: now,
        updatedAt: now,
      };
      record.muscleGroups = trainedMuscles(record, resolve);
      return record;
    });
    await db.workouts.bulkAdd(workouts);
  });
  scheduleSync();
  return { sessions: file.workouts.length, exercises: createdCount };
}
