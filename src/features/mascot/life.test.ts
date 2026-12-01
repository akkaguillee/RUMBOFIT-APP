import { describe, expect, it } from 'vitest';
import { ballAt, BALL_BOUNCE_MS, DURATION, moodFor, pickActivity, restMs, WEIGHTS, type LifeActivity } from './life';

const seq = (...v: number[]) => {
  let i = 0;
  return () => v[i++ % v.length]!;
};

describe("Rumbi's life", () => {
  it('his mood follows the streak, and late at night he is sleepy', () => {
    expect(moodFor(true, 12)).toBe('charged');
    expect(moodFor(false, 12)).toBe('low');
    expect(moodFor(true, 23)).toBe('late');
    expect(moodFor(false, 3)).toBe('late');
  });

  it('only runs low while the streak is off', () => {
    expect(WEIGHTS.charged.low).toBeUndefined();
    expect(WEIGHTS.low.low).toBeGreaterThan(0);
    // Charged, in many draws, never «low».
    let r = 0;
    const rand = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    const seen = new Set<LifeActivity>();
    for (let i = 0; i < 400; i++) seen.add(pickActivity('charged', rand));
    expect(seen.has('low')).toBe(false);
    expect(seen).toEqual(new Set(['ball', 'jump', 'run', 'hum', 'look', 'nap']));
  });

  it('never does the same thing twice in a row', () => {
    for (const r of [0, 0.2, 0.5, 0.8, 0.999]) expect(pickActivity('late', seq(r), 'nap')).not.toBe('nap');
  });

  it('rests between activities long enough not to distract', () => {
    expect(restMs(() => 0)).toBeGreaterThanOrEqual(11000);
    expect(restMs(() => 0.999)).toBeLessThan(20000);
    expect(restMs(() => 0, true)).toBeLessThan(restMs(() => 0));
  });

  it('the ball bounces on his inner side and rolls away before the game ends', () => {
    const start = ballAt(0, 1);
    const top = ballAt(BALL_BOUNCE_MS / 2, 1);
    expect(top.y).toBeLessThan(start.y);
    expect(ballAt(BALL_BOUNCE_MS / 2, -1).x).toBeLessThan(0);
    expect(ballAt(DURATION.ball, 1).opacity).toBeLessThan(0.2);
  });
});
