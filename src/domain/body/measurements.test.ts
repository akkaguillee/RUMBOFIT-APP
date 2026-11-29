import { describe, expect, it } from 'vitest';
import { measureError, seriesOf, summarize, waistToHeight } from './measurements';

const e = (date: string, waistCm?: number, armCm?: number) => ({ date, waistCm, armCm, createdAt: 1, updatedAt: 1 });

describe('body measurements', () => {
  it('builds each series by date and summarises the change and the goal', () => {
    const entries = [e('2026-03-01', 90, 35), e('2026-01-01', 95), e('2026-02-01', undefined, 34)];
    expect(seriesOf(entries, 'waistCm')).toEqual([
      { date: '2026-01-01', value: 95 },
      { date: '2026-03-01', value: 90 },
    ]);
    expect(summarize(seriesOf(entries, 'waistCm'), 85)).toEqual({
      latest: { date: '2026-03-01', value: 90 },
      first: { date: '2026-01-01', value: 95 },
      sinceFirst: -5,
      sincePrevious: -5,
      toGoal: -5,
    });
    expect(summarize([], 80)).toBeNull();
  });

  it('checks ranges and computes the waist-to-height ratio', () => {
    expect(measureError('waistCm', 20)).toMatch(/Cintura/);
    expect(measureError('waistCm', 80)).toBeNull();
    expect(measureError('bodyFatPct', null)).toBeNull();
    expect(waistToHeight(85, 180)).toBe(0.47);
    expect(waistToHeight(0, 180)).toBeNull();
  });
});
