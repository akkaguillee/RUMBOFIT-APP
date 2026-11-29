import { effectiveSets, MUSCLES, sessionMuscles, type AnatomyResolver, type MuscleId } from './anatomy';
import type { Workout } from '../types';

/**
 * When each muscle was last trained, for two views of the muscle map:
 *
 *   recovering   trained recently: rough recovery window by how much work
 *                it got (about 36 h after a light dose, 48 h after a normal
 *                one, 72 h after a big one). Orientative, not physiology.
 *   neglected    not trained for 10 days or more (only once there is
 *                some training history to compare with).
 */

export interface MuscleRecency {
  id: MuscleId;
  /** End of the last session that worked it (ms). */
  lastAt: number;
  /** Effective sets it got in that session (assisting sets count half). */
  sets: number;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const NEGLECTED_DAYS = 10;

const endOf = (w: Workout) => w.endedAt ?? w.startedAt + w.durationSec * 1000;

export function lastTrained(workouts: readonly Workout[], resolve: AnatomyResolver): Partial<Record<MuscleId, MuscleRecency>> {
  const out: Partial<Record<MuscleId, MuscleRecency>> = {};
  for (const w of workouts) {
    if (w.status !== 'completed') continue;
    const at = endOf(w);
    const s = sessionMuscles(w.exercises, resolve);
    for (const st of Object.values(s.muscles)) {
      if (!st.done) continue;
      const prev = out[st.id];
      if (!prev || at > prev.lastAt) out[st.id] = { id: st.id, lastAt: at, sets: effectiveSets(st.direct, st.indirect) };
    }
  }
  return out;
}

/** Hours a muscle needs after that much work. */
export const recoveryHours = (sets: number) => (sets >= 8 ? 72 : sets <= 3 ? 36 : 48);

export interface Recovering {
  id: MuscleId;
  /** Hours left until it is ready again (rounded up). */
  hoursLeft: number;
  /** Share of the window still to go: 1 just trained, 0 ready. */
  remaining: number;
}

export function recoveringMuscles(recency: Partial<Record<MuscleId, MuscleRecency>>, now: number): Recovering[] {
  const out: Recovering[] = [];
  for (const r of Object.values(recency)) {
    const windowH = recoveryHours(r.sets);
    // A session logged with a later clock time than now counts as just trained.
    const elapsedH = Math.max(0, (now - r.lastAt) / HOUR);
    if (elapsedH >= windowH) continue;
    out.push({ id: r.id, hoursLeft: Math.ceil(windowH - elapsedH), remaining: 1 - elapsedH / windowH });
  }
  return out.sort((a, b) => b.remaining - a.remaining);
}

export interface Neglected {
  id: MuscleId;
  /** Days since it was last trained; null when it has not been trained in the history at all. */
  days: number | null;
}

export function neglectedMuscles(recency: Partial<Record<MuscleId, MuscleRecency>>, now: number, hasHistory: boolean): Neglected[] {
  if (!hasHistory) return [];
  const out: Neglected[] = [];
  for (const m of MUSCLES) {
    const r = recency[m.id];
    if (!r) out.push({ id: m.id, days: null });
    else {
      const days = Math.floor((now - r.lastAt) / DAY);
      if (days >= NEGLECTED_DAYS) out.push({ id: m.id, days });
    }
  }
  return out.sort((a, b) => (b.days ?? Infinity) - (a.days ?? Infinity));
}
