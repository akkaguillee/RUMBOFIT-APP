import { describe, expect, it } from 'vitest';
import { detectApp, measureOf, parseCsv, parseHistory, readDateTime, readNumber, type HistoryFile } from './historyImport';

const STRONG = [
  'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
  '2024-01-05 18:30:00,"Push, day A",3720,Bench Press (Barbell),W,40,10,0,0,,"Good, ""solid"" day",',
  '2024-01-05 18:30:00,"Push, day A",3720,Bench Press (Barbell),1,80,5,0,0,"Paused\nreps",,8',
  '2024-01-05 18:30:00,"Push, day A",3720,Bench Press (Barbell),Rest Timer,0,0,0,90,,,',
  '2024-01-05 18:30:00,"Push, day A",3720,Plank,1,0,0,0,60,,,',
  '2024-01-05 18:30:00,"Push, day A",3720,Zercher Pogo Hops,1,0,12,0,0,,,',
  '2024-01-08 07:00:00,Legs,1h 5m,Squat (Barbell),1,100,5,0,0,,,',
].join('\n');

const HEVY = [
  'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe',
  'Upper,"3 Jan 2024, 18:30","3 Jan 2024, 19:35",,Lat Pulldown (Cable),,,0,warmup,30,12,,,',
  'Upper,"3 Jan 2024, 18:30","3 Jan 2024, 19:35",,Lat Pulldown (Cable),,,1,normal,55,10,,,8.5',
  'Upper,"3 Jan 2024, 18:30","3 Jan 2024, 19:35",,Running,,,0,normal,,,5.2,1680,',
].join('\n');

const FITNOTES = [
  'Date,Exercise,Category,Weight,Weight Unit,Reps,Distance,Distance Unit,Time,Comment',
  '2024-02-01,Flat Barbell Bench Press,Chest,135,lbs,8,,,,',
  '2024-02-01,Flat Barbell Bench Press,Chest,135,lbs,7,,,,last one hard',
  '2024-02-02,Cycling,Cardio,,,,10,km,0:30:00,',
].join('\n');

const ok = (r: ReturnType<typeof parseHistory>): HistoryFile => {
  if ('error' in r) throw new Error(r.error);
  return r;
};

describe('history import: CSV and values', () => {
  it('reads quoted fields with commas, quotes and line breaks, and semicolon files', () => {
    expect(parseCsv('a,b\n"x, y","he said ""hi""\nbye"')).toEqual([
      ['a', 'b'],
      ['x, y', 'he said "hi"\nbye'],
    ]);
    expect(parseCsv('a;b\n1,5;2')).toEqual([
      ['a', 'b'],
      ['1,5', '2'],
    ]);
  });

  it('reads numbers in either decimal style, and the usual date formats', () => {
    expect(readNumber('62,5')).toBe(62.5);
    expect(readNumber('1.234,5')).toBe(1234.5);
    expect(readNumber('1,234.5')).toBe(1234.5);
    expect(readNumber('')).toBeUndefined();
    expect(readDateTime('2024-01-05 18:30:00')).toEqual({ date: '2024-01-05', time: '18:30' });
    expect(readDateTime('3 Jan 2024, 18:30')).toEqual({ date: '2024-01-03', time: '18:30' });
    expect(readDateTime('Jan 3, 2024 6:30 PM')).toEqual({ date: '2024-01-03', time: '18:30' });
    expect(readDateTime('05/01/2024')).toEqual({ date: '2024-01-05' });
  });

  it('tells the apps apart by their headers', () => {
    expect(detectApp(parseCsv(STRONG)[0]!)).toBe('Strong');
    expect(detectApp(parseCsv(HEVY)[0]!)).toBe('Hevy');
    expect(detectApp(parseCsv(FITNOTES)[0]!)).toBe('FitNotes');
    expect(parseHistory('name,value\nx,1')).toEqual({ error: 'unrecognised' });
    expect(parseHistory('')).toEqual({ error: 'empty' });
  });
});

describe('history import: apps', () => {
  it('Strong: sessions, set kinds, notes, durations; rest timers are not sets', () => {
    const f = ok(parseHistory(STRONG, { unit: 'kg' }));
    expect(f.app).toBe('Strong');
    expect(f.unitUnknown).toBe(true);
    expect(f.skipped).toBe(1);
    expect(f.workouts).toHaveLength(2);
    const [push, legs] = f.workouts;
    expect(push).toMatchObject({ date: '2024-01-05', time: '18:30', name: 'Push, day A', durationSec: 3720, notes: 'Good, "solid" day' });
    const bench = push!.exercises[0]!;
    expect(bench.match?.id).toBeTruthy();
    expect(bench.sets).toEqual([
      { kind: 'warmup', kg: 40, reps: 10 },
      { kind: 'normal', kg: 80, reps: 5, rpe: 8 },
    ]);
    expect(bench.notes).toBe('Paused\nreps');
    expect(push!.exercises[1]!.sets[0]).toEqual({ kind: 'normal', durationSec: 60 });
    // Not in the catalogue: it will become a custom exercise.
    expect(push!.exercises[2]!.match).toBeNull();
    expect(legs!.durationSec).toBe(3900);
  });

  it('Strong in pounds converts to kilos', () => {
    const f = ok(parseHistory(STRONG, { unit: 'lb' }));
    expect(f.workouts[0]!.exercises[0]!.sets[1]!.kg).toBeCloseTo(36.29, 2);
  });

  it('Hevy: dates, set types, RPE, distance and duration', () => {
    const f = ok(parseHistory(HEVY));
    expect(f.app).toBe('Hevy');
    expect(f.unitUnknown).toBe(false);
    const w = f.workouts[0]!;
    expect(w).toMatchObject({ date: '2024-01-03', time: '18:30', name: 'Upper', durationSec: 65 * 60 });
    expect(w.exercises[0]!.match?.id).toBeTruthy();
    expect(w.exercises[0]!.sets).toEqual([
      { kind: 'warmup', kg: 30, reps: 12 },
      { kind: 'normal', kg: 55, reps: 10, rpe: 8.5 },
    ]);
    expect(w.exercises[1]!.sets[0]).toEqual({ kind: 'normal', distanceKm: 5.2, durationSec: 1680 });
  });

  it('FitNotes: one session per day, pounds, categories and times', () => {
    const f = ok(parseHistory(FITNOTES));
    expect(f.workouts.map((w) => w.date)).toEqual(['2024-02-01', '2024-02-02']);
    const bench = f.workouts[0]!.exercises[0]!;
    expect(bench.sets).toHaveLength(2);
    expect(bench.sets[0]!.kg).toBeCloseTo(61.23, 2);
    expect(bench.muscle).toBe('chest');
    expect(bench.notes).toBe('last one hard');
    expect(f.workouts[1]!.exercises[0]!.sets[0]).toEqual({ kind: 'normal', distanceKm: 10, durationSec: 1800 });
  });

  it('guesses how a new exercise is measured', () => {
    expect(measureOf([{ kind: 'normal', kg: 20, reps: 5 }])).toBe('weight_reps');
    expect(measureOf([{ kind: 'normal', reps: 12 }])).toBe('reps');
    expect(measureOf([{ kind: 'normal', durationSec: 60 }])).toBe('time');
    expect(measureOf([{ kind: 'normal', distanceKm: 3, durationSec: 900 }])).toBe('distance_time');
  });
});
