import { describe, expect, it } from 'vitest';
import { findCatalogExercise } from './training/catalog';
import type { Exercise, Workout } from './types';
import { buildRecap, elapsedDays, recapLine, recapPeriod, shiftPeriod } from './recap';

const resolve = (id: string) => findCatalogExercise(id) as unknown as Exercise | undefined;
const w = (date: string, sets: [string, number, number][], durationSec = 3600): Workout =>
  ({
    id: Math.random(),
    name: 'x',
    date,
    status: 'completed',
    durationSec,
    startedAt: Date.parse(date),
    exercises: sets.map(([exerciseId, kg, reps], i) => ({ uid: `e${i}`, exerciseId, restSec: 90, sets: [{ uid: `s${i}`, kg, reps, done: true }] })),
  }) as unknown as Workout;

describe('recap periods', () => {
  it('covers whole months and years and moves between them', () => {
    const nov = recapPeriod('month', '2026-11-29');
    expect(nov).toMatchObject({ from: '2026-11-01', to: '2026-11-30', title: 'noviembre de 2026', short: 'noviembre' });
    expect(shiftPeriod(nov, 1)).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
    expect(shiftPeriod(nov, -11)).toMatchObject({ from: '2025-12-01' });
    expect(recapPeriod('year', '2026-03-02')).toMatchObject({ from: '2026-01-01', to: '2026-12-31', title: '2026' });
    expect(elapsedDays(nov, '2026-11-10')).toBe(10);
  });
});

describe('recap', () => {
  const data = {
    workouts: [
      w('2026-10-20', [['bench-press', 80, 5]]),
      w('2026-11-02', [['bench-press', 85, 5], ['squat', 100, 5]], 3000),
      w('2026-11-04', [['bench-press', 75, 8], ['squat', 100, 6]], 3300),
      w('2026-11-09', [['deadlift', 140, 3]], 2400),
    ],
    weights: [
      { date: '2026-11-01', kg: 86, createdAt: 0 },
      { date: '2026-11-28', kg: 84.8, createdAt: 0 },
    ],
    water: [{ date: '2026-11-02', time: '10:00', ml: 2500, createdAt: 0 }],
    steps: [{ date: '2026-11-03', steps: 9000, updatedAt: 0 }],
    snapshots: [],
    profile: { waterGoalMl: 2000, stepsGoal: 8000 } as never,
    resolve,
  };

  it('counts the month from the records only', () => {
    const r = buildRecap(recapPeriod('month', '2026-11-15'), data as never);
    expect(r.sessions).toBe(3);
    expect(r.trainingDays).toBe(3);
    expect(r.totalSec).toBe(8700);
    expect(r.sets).toBe(5);
    expect(r.volumeKg).toBe(85 * 5 + 100 * 5 + 75 * 8 + 100 * 6 + 140 * 3);
    expect(r.topExercises[0]).toMatchObject({ id: 'bench-press', sets: 2 });
    expect(r.weight).toEqual({ first: 86, last: 84.8, change: -1.2 });
    expect(r.waterDays).toBe(1);
    expect(r.stepsDays).toBe(1);
    expect(r.bestWeek).toBe(2);
  });

  it('only calls it a record when it beats what came before the period', () => {
    const r = buildRecap(recapPeriod('month', '2026-11-15'), data as never);
    // Bench 85 > 80 in October; squat and deadlift had nothing before.
    expect(r.records).toEqual([{ name: 'Press banca', kg: 85, reps: 5 }]);
  });

  it('has a line from Rumbi for empty and busy periods', () => {
    expect(recapLine(buildRecap(recapPeriod('month', '2026-01-10'), data as never))).toMatch(/arrancar/);
    expect(recapLine(buildRecap(recapPeriod('month', '2026-11-15'), data as never))).toBeTruthy();
  });
});
