import { describe, expect, it } from 'vitest';
import { findCatalogExercise } from './catalog';
import { lastTrained, neglectedMuscles, recoveringMuscles, recoveryHours } from './recovery';
import type { Workout } from '../types';

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 5, 15, 12);

const workout = (endedAt: number, exerciseId: string, sets: number): Workout => ({
  id: endedAt,
  name: 'x',
  date: '2026-06-01',
  status: 'completed',
  muscleGroups: [],
  exercises: [{ uid: 'a', exerciseId, restSec: 90, sets: Array.from({ length: sets }, (_, i) => ({ uid: `${i}`, kg: 50, reps: 8, done: true })) }],
  startedAt: endedAt - HOUR,
  endedAt,
  accumulatedSec: 3600,
  durationSec: 3600,
  createdAt: 1,
  updatedAt: 1,
});

describe('muscle recovery and neglect', () => {
  it('scales the window with the work done', () => {
    expect(recoveryHours(2)).toBe(36);
    expect(recoveryHours(5)).toBe(48);
    expect(recoveryHours(10)).toBe(72);
  });

  it('marks what was trained recently as recovering, with the hours left', () => {
    const recency = lastTrained([workout(NOW - 12 * HOUR, 'bench-press', 4), workout(NOW - 80 * HOUR, 'squat', 4)], findCatalogExercise);
    const rec = recoveringMuscles(recency, NOW);
    const chest = rec.find((r) => r.id === 'chest')!;
    expect(chest.hoursLeft).toBe(36);
    expect(chest.remaining).toBeCloseTo(0.75);
    // Squats were 80 h ago: their muscles are ready.
    expect(rec.find((r) => r.id === 'quads')).toBeUndefined();
  });

  it('lists muscles not trained for 10 days or more, and none without history', () => {
    const recency = lastTrained([workout(NOW - 12 * 24 * HOUR, 'squat', 4), workout(NOW - HOUR, 'bench-press', 4)], findCatalogExercise);
    const n = neglectedMuscles(recency, NOW, true);
    expect(n.find((x) => x.id === 'quads')?.days).toBe(12);
    expect(n.find((x) => x.id === 'chest')).toBeUndefined();
    expect(n.find((x) => x.id === 'calves')?.days).toBeNull();
    expect(neglectedMuscles({}, NOW, false)).toEqual([]);
  });
});
