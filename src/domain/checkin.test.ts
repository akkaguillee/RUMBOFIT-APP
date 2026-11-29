import { describe, expect, it } from 'vitest';
import { checkinsForCoach, isCheckin, reviewWeekFor, rumbiReview, weekFacts, type WeeklyCheckin } from './checkin';
import type { PlanDay, WeightEntry, Workout } from './types';

const done = (date: string) => ({ id: Math.random(), date, status: 'completed' }) as unknown as Workout;
const weigh = (date: string, kg: number) => ({ id: Math.random(), date, kg }) as unknown as WeightEntry;
const day = (weekday: number, rest = false): PlanDay => ({ weekday, label: 'x', muscleGroups: [], rest });

const base: WeeklyCheckin = { week: '2026-11-23', sleep: 3, energy: 3, stress: 3, sessionsDone: 3, sessionsPlanned: 4, createdAt: 0, updatedAt: 0 };

describe('weekly review', () => {
  it('reviews this week from Friday and the last one before', () => {
    expect(reviewWeekFor('2026-11-27')).toBe('2026-11-23'); // Friday
    expect(reviewWeekFor('2026-11-29')).toBe('2026-11-23'); // Sunday
    expect(reviewWeekFor('2026-11-30')).toBe('2026-11-23'); // Monday after
    expect(reviewWeekFor('2026-11-26')).toBe('2026-11-16'); // Thursday
  });

  it('knows the week from the records: sessions (one per day) and average weight', () => {
    const f = weekFacts(
      '2026-11-23',
      [done('2026-11-23'), done('2026-11-23'), done('2026-11-26'), done('2026-11-30')],
      [day(0), day(2), day(4), day(6, true)],
      [weigh('2026-11-17', 86), weigh('2026-11-19', 86.4), weigh('2026-11-24', 85.6), weigh('2026-11-28', 85.8)],
    );
    expect(f).toEqual({ sessionsDone: 2, sessionsPlanned: 3, weightAvg: 85.7, weightChange: -0.5 });
    expect(weekFacts('2026-11-23', [], [], [], 4).sessionsPlanned).toBe(4);
  });

  it('celebrates a full week and pushes when energy is good', () => {
    const r = rumbiReview({ ...base, sessionsDone: 4, energy: 4, sleep: 4 }, [], 'gain');
    expect(r.headline).toMatch(/Semana completa! 4 de 4/);
    expect(r.next).toBe('push');
  });

  it('suggests a lighter week when sleep and energy are low, without scolding', () => {
    const r = rumbiReview({ ...base, sleep: 1, energy: 2, sessionsDone: 1 }, [], 'lose');
    expect(r.next).toBe('lighter');
    expect(r.lines.join(' ')).toMatch(/dormido poco/);
    expect(r.headline).toMatch(/has venido: eso cuenta/);
  });

  it('notices energy dropping over the weeks', () => {
    const earlier = [{ ...base, week: '2026-11-16', energy: 4 as const }, { ...base, week: '2026-11-09', energy: 5 as const }];
    expect(rumbiReview({ ...base, energy: 3 }, earlier).next).toBe('lighter');
  });

  it('reads the weight against the goal', () => {
    expect(rumbiReview({ ...base, weightChange: -0.4 }, [], 'lose').lines.join(' ')).toMatch(/buena dirección/);
    expect(rumbiReview({ ...base, weightChange: -0.6 }, [], 'gain').lines.join(' ')).toMatch(/comas suficiente/);
  });

  it('gives the coach numbers only, newest first, never the note', () => {
    const list = [
      { ...base, week: '2026-11-09', note: 'me duele el hombro' },
      { ...base, week: '2026-11-23', note: 'secreto' },
    ];
    const out = checkinsForCoach(list);
    expect(out.map((c) => c.week)).toEqual(['2026-11-23', '2026-11-09']);
    expect(JSON.stringify(out)).not.toMatch(/hombro|secreto|note/);
  });

  it('validates stored reviews', () => {
    expect(isCheckin({ ...base })).toBe(true);
    expect(isCheckin({ ...base, sleep: 6 })).toBe(false);
    expect(isCheckin({ ...base, week: 'ayer' })).toBe(false);
  });
});
