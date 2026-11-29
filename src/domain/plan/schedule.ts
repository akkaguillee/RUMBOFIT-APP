import { addDays, weekdayIndex, type DateKey } from '../dates';
import type { MuscleGroup, PlanDay, Workout, WorkoutTemplate } from '../types';

/**
 * Which routine is due on a day. Two ways to plan:
 *
 *   week      each weekday has its routine or rest (the weekly plan)
 *   rotation  routines in order (A, B, C, A…): the next one is whichever
 *             follows the last one trained, on any day
 *
 * And one-off moves on top of either: a session moved from one date to
 * another (the source date becomes rest) without touching the plan.
 */

export const SCHEDULE_KEY = 'planSchedule';

export interface DayOverride {
  label: string;
  muscleGroups: MuscleGroup[];
  templateId?: number;
  rest: boolean;
}

export interface PlanSchedule {
  mode: 'week' | 'rotation';
  /** Template ids in rotation order. */
  rotation: number[];
  /** One-off changes by date. */
  overrides: Record<DateKey, DayOverride>;
}

export const DEFAULT_SCHEDULE: PlanSchedule = { mode: 'week', rotation: [], overrides: {} };

export function normalizeSchedule(raw: unknown): PlanSchedule {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<PlanSchedule>;
  return {
    mode: o.mode === 'rotation' ? 'rotation' : 'week',
    rotation: Array.isArray(o.rotation) ? o.rotation.filter((n): n is number => Number.isSafeInteger(n)) : [],
    overrides: o.overrides && typeof o.overrides === 'object' ? o.overrides : {},
  };
}

/** The routine that follows the last one trained (completed sessions, newest first or in any order). */
export function nextInRotation(rotation: readonly number[], history: readonly Workout[]): number | undefined {
  if (!rotation.length) return undefined;
  const last = [...history]
    .filter((w) => w.status === 'completed' && w.templateId !== undefined && rotation.includes(w.templateId))
    .sort((a, b) => b.startedAt - a.startedAt)[0];
  if (!last) return rotation[0];
  return rotation[(rotation.indexOf(last.templateId!) + 1) % rotation.length];
}

const asDay = (date: DateKey, d: DayOverride): PlanDay => ({ weekday: weekdayIndex(date), label: d.label, muscleGroups: d.muscleGroups, templateId: d.templateId, rest: d.rest });

/** What is planned on `date` (undefined: no plan at all). */
export function planForDate(
  date: DateKey,
  plan: readonly PlanDay[],
  schedule: PlanSchedule,
  templates: readonly WorkoutTemplate[],
  history: readonly Workout[],
): PlanDay | undefined {
  const o = schedule.overrides[date];
  if (o) return asDay(date, o);
  if (schedule.mode === 'rotation' && schedule.rotation.length) {
    // Trained today with a routine of the rotation: that is today's.
    const doneToday = history.find((w) => w.status === 'completed' && w.date === date && w.templateId !== undefined && schedule.rotation.includes(w.templateId));
    const id = doneToday?.templateId ?? nextInRotation(schedule.rotation, history.filter((w) => w.date < date));
    const t = templates.find((x) => x.id === id);
    if (!t) return undefined;
    return { weekday: weekdayIndex(date), label: t.name, muscleGroups: t.muscleGroups, templateId: t.id, rest: false };
  }
  return plan.find((p) => p.weekday === weekdayIndex(date));
}

/**
 * Moves the session planned on `from` to `to`: `from` becomes rest and `to`
 * takes the session. Old moves (more than 30 days back) are dropped.
 */
export function moveSession(schedule: PlanSchedule, from: DateKey, to: DateKey, day: PlanDay, today: DateKey): PlanSchedule {
  const keep = Object.fromEntries(Object.entries(schedule.overrides).filter(([d]) => d >= addDays(today, -30)));
  return {
    ...schedule,
    overrides: {
      ...keep,
      [from]: { label: 'Descanso', muscleGroups: [], rest: true },
      [to]: { label: day.label, muscleGroups: day.muscleGroups, templateId: day.templateId, rest: false },
    },
  };
}
