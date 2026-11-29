import { describe, expect, it } from 'vitest';
import type { Workout } from '../types';
import { liftBalance, liftLevels } from './strength';

const workout = (date: string, lifts: [string, number, number][]): Workout =>
  ({
    id: Math.random(),
    name: 'Entreno',
    date,
    time: '10:00',
    status: 'completed',
    muscleGroups: [],
    startedAt: Date.parse(date),
    endedAt: Date.parse(date) + 3_600_000,
    runningSince: null,
    accumulatedSec: 3600,
    durationSec: 3600,
    createdAt: 0,
    updatedAt: 0,
    exercises: lifts.map(([exerciseId, kg, reps], i) => ({ uid: `u${i}`, exerciseId, restSec: 120, sets: [{ uid: `s${i}`, kg, reps, done: true }] })),
  }) as unknown as Workout;

// Epley: kg × (1 + reps / 30); one rep is the weight itself.
const history = [workout('2026-11-02', [['squat', 120, 1], ['bench-press', 90, 1], ['deadlift', 150, 1], ['overhead-press', 50, 1], ['barbell-row', 80, 1]])];

describe('strength levels', () => {
  it('needs a body weight and only shows lifts with records', () => {
    expect(liftLevels(history, undefined, 'male')).toEqual([]);
    expect(liftLevels([workout('2026-11-02', [['squat', 100, 1]])], 80, 'male').map((l) => l.exerciseId)).toEqual(['squat']);
  });

  it('places each lift on the men’s or women’s table and says how far the next level is', () => {
    const men = liftLevels(history, 80, 'male');
    const squat = men.find((l) => l.exerciseId === 'squat')!;
    expect(squat.ratio).toBe(1.5);
    expect(squat.level).toBe('Intermedio');
    expect(squat.next).toEqual({ level: 'Avanzado', kg: 60 });
    const bench = men.find((l) => l.exerciseId === 'bench-press')!;
    expect(bench.level).toBe('Novato');
    expect(bench.progress).toBeCloseTo(0.75);
    const women = liftLevels(history, 80, 'female');
    expect(women.find((l) => l.exerciseId === 'bench-press')!.level).toBe('Avanzado');
  });

  it('gives no level when sex is not given, and none below the first level', () => {
    expect(liftLevels(history, 80, 'unspecified').every((l) => l.level === null)).toBe(true);
    expect(liftLevels([workout('2026-11-02', [['deadlift', 60, 1]])], 80, 'male')[0]!.level).toBeNull();
  });
});

describe('balance between lifts', () => {
  it('needs three lifts', () => {
    expect(liftBalance(liftLevels([workout('2026-11-02', [['squat', 100, 1], ['deadlift', 120, 1]])], 80, 'male'))).toBeNull();
  });

  it('points out the lift clearly behind the others', () => {
    const lagging = [workout('2026-11-02', [['squat', 85, 1], ['bench-press', 97.5, 1], ['deadlift', 150, 1], ['overhead-press', 63, 1]])];
    const b = liftBalance(liftLevels(lagging, 80, 'male'))!;
    expect(b.weakest?.exerciseId).toBe('squat');
    expect(b.note).toMatch(/sentadilla va un \d+ % por detrás/);
  });

  it('says so when they are in line', () => {
    const even = [workout('2026-11-02', [['squat', 127.5, 1], ['bench-press', 97.5, 1], ['deadlift', 150, 1], ['overhead-press', 63, 1], ['barbell-row', 82.5, 1]])];
    const b = liftBalance(liftLevels(even, 80, 'male'))!;
    expect(b.weakest).toBeUndefined();
    expect(b.note).toMatch(/equilibrados/);
  });
});
