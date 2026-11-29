import { describe, expect, it } from 'vitest';
import { effortLine, effortTag, effortTone, pyramid } from './effort';

describe('effort and special sets', () => {
  it('shows RPE or RIR from the same value', () => {
    expect(effortTag(8, 'rpe')).toBe('RPE 8');
    expect(effortTag(8, 'rir')).toBe('RIR 2');
    expect(effortTag(6, 'rir')).toBe('RIR 4+');
    expect(effortLine(9)).toBe('Te quedaba 1 repetición.');
    expect(effortTone(10)).toBe('max');
    expect(effortTone(7)).toBe('easy');
  });

  it('builds an ascending pyramid', () => {
    expect(pyramid({ kg: 40, reps: 10 })).toEqual([
      { reps: 12, kg: 40 },
      { reps: 10, kg: 43 },
      { reps: 8, kg: 46 },
      { reps: 6, kg: 49 },
    ]);
    expect(pyramid({ reps: 10 }, 3)).toEqual([
      { reps: 12, kg: undefined },
      { reps: 10, kg: undefined },
      { reps: 8, kg: undefined },
    ]);
  });
});
