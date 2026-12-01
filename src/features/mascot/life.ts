/**
 * Rumbi's life while nobody is using him: every so often he does something
 * on his own, like a restless gym buddy killing time. What he does depends on
 * his mood, and his mood on the streak: with today's streak lit he is charged
 * and playful; with it still off he runs low (bored, yawning, a low battery)
 * between bursts of restlessness, until it lights up and he recharges. Late at
 * night he mostly naps.
 *
 * Low means low on energy, never sad or reproachful: he waits for you.
 */

export type LifeActivity = 'ball' | 'look' | 'nap' | 'jump' | 'run' | 'hum' | 'low';
export type LifeMood = 'charged' | 'low' | 'late';

export function moodFor(todayActive: boolean, hour: number): LifeMood {
  if (hour >= 23 || hour < 6) return 'late';
  return todayActive ? 'charged' : 'low';
}

/** How likely each activity is in each mood. */
export const WEIGHTS: Record<LifeMood, Partial<Record<LifeActivity, number>>> = {
  charged: { ball: 3, jump: 2, run: 2, hum: 2, look: 2, nap: 1 },
  low: { low: 3, look: 2, nap: 2, ball: 1, jump: 1, run: 0.5 },
  late: { nap: 5, look: 1, hum: 0.5 },
};

/** How long each one lasts (ms). */
export const DURATION: Record<LifeActivity, number> = {
  ball: 4400,
  look: 3000,
  nap: 9000,
  jump: 2200,
  run: 2600,
  hum: 3400,
  low: 4600,
};

/** The engine state he plays during each one. */
export const ACTIVITY_STATE: Record<LifeActivity, string> = {
  ball: 'playful',
  look: 'idle',
  nap: 'sleeping',
  jump: 'excited',
  run: 'running',
  hum: 'humming',
  low: 'bored',
};

/** Picks what he does next: weighted by mood, never the same thing twice in a row. */
export function pickActivity(mood: LifeMood, rand: () => number = Math.random, last?: LifeActivity): LifeActivity {
  const options = (Object.entries(WEIGHTS[mood]) as [LifeActivity, number][]).filter(([a]) => a !== last);
  const total = options.reduce((n, [, w]) => n + w, 0);
  let r = rand() * total;
  for (const [a, w] of options) {
    r -= w;
    if (r < 0) return a;
  }
  return options[options.length - 1]![0];
}

/** Calm stretch between two activities (ms): long enough not to distract. */
export function restMs(rand: () => number = Math.random, first = false): number {
  return first ? 5000 + rand() * 4000 : 11000 + rand() * 9000;
}

/** The person touched, scrolled or typed this recently: Rumbi waits. */
export const BUSY_MS = 5000;

/**
 * The ball's path in the keep-up game, at `t` ms: four bounces on Rumbi's
 * inner side, then it rolls away. `dir` is 1 when the inside is to his right.
 * x, y in px from the centre of his disc (y down); `hit` is true at the
 * moments he strikes it.
 */
export function ballAt(t: number, dir: 1 | -1): { x: number; y: number; scale: number; opacity: number } {
  const BOUNCE = 820;
  const n = 4;
  const ground = 22;
  const top = -34;
  if (t < 0) return { x: dir * 30, y: ground, scale: 0.6, opacity: 0 };
  if (t < n * BOUNCE) {
    const k = (t % BOUNCE) / BOUNCE; // 0 at a strike, up, then down to the next
    const h = 4 * k * (1 - k); // a parabola: 0 → 1 → 0
    const x = dir * (34 + Math.sin((t / BOUNCE) * Math.PI) * 6);
    return { x, y: ground + (top - ground) * h, scale: 1, opacity: Math.min(1, t / 160) };
  }
  const r = Math.min(1, (t - n * BOUNCE) / 900);
  return { x: dir * (34 + r * 70), y: ground, scale: 1, opacity: 1 - r };
}

export const BALL_BOUNCE_MS = 820;
export const BALL_BOUNCES = 4;
