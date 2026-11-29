import { addDays, fromDateKey, toDateKey, weekdayIndex, startOfWeek, WEEKDAY_LABELS, type DateKey } from './dates';
import type { GoalSnapshot } from './achievements/metrics';
import { muscleLabel } from './training/catalog';
import { estimateOneRepMax, type ExerciseResolver } from './training/stats';
import type { MuscleGroup, Profile, StepsEntry, WaterEntry, WeightEntry, Workout } from './types';

/**
 * The month or the year in numbers, from the person's own records: sessions,
 * time, volume, favourite exercises and muscles, the records they beat, body
 * weight, and the days their water and steps goals were met. Nothing is
 * estimated or invented; what has no data is left out.
 */

export type RecapKind = 'month' | 'year';

export interface RecapPeriod {
  kind: RecapKind;
  from: DateKey;
  to: DateKey;
  /** "noviembre de 2026", "2026". */
  title: string;
  /** "noviembre", "2026". */
  short: string;
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function recapPeriod(kind: RecapKind, day: DateKey): RecapPeriod {
  const d = fromDateKey(day);
  const y = d.getFullYear();
  if (kind === 'year') return { kind, from: `${y}-01-01`, to: `${y}-12-31`, title: String(y), short: String(y) };
  const m = d.getMonth();
  const from = toDateKey(new Date(y, m, 1));
  const to = toDateKey(new Date(y, m + 1, 0));
  return { kind, from, to, title: `${MONTHS[m]} de ${y}`, short: MONTHS[m]! };
}

export function shiftPeriod(p: RecapPeriod, delta: number): RecapPeriod {
  const d = fromDateKey(p.from);
  const next = p.kind === 'year' ? new Date(d.getFullYear() + delta, 0, 1) : new Date(d.getFullYear(), d.getMonth() + delta, 1);
  return recapPeriod(p.kind, toDateKey(next));
}

export interface Recap {
  period: RecapPeriod;
  sessions: number;
  trainingDays: number;
  totalSec: number;
  volumeKg: number;
  sets: number;
  topExercises: { id: string; name: string; sets: number }[];
  topMuscles: { label: string; sets: number }[];
  /** Heaviest sets that beat everything before the period. */
  records: { name: string; kg: number; reps: number }[];
  weight?: { first: number; last: number; change: number };
  waterDays: number;
  stepsDays: number;
  favoriteDay?: string;
  bestWeek: number;
}

export interface RecapData {
  workouts: readonly Workout[];
  weights: readonly WeightEntry[];
  water: readonly WaterEntry[];
  steps: readonly StepsEntry[];
  snapshots: readonly GoalSnapshot[];
  profile?: Profile;
  resolve: ExerciseResolver;
}

const inside = (date: DateKey, p: RecapPeriod) => date >= p.from && date <= p.to;

export function buildRecap(p: RecapPeriod, d: RecapData): Recap {
  const done = d.workouts.filter((w) => w.status === 'completed');
  const inPeriod = done.filter((w) => inside(w.date, p));
  const before = done.filter((w) => w.date < p.from);

  let volumeKg = 0;
  let sets = 0;
  const byExercise = new Map<string, number>();
  const byMuscle = new Map<MuscleGroup, number>();
  const best = new Map<string, { kg: number; reps: number }>();
  for (const w of inPeriod) {
    for (const ex of w.exercises) {
      const info = d.resolve(ex.exerciseId);
      for (const s of ex.sets) {
        if (!s.done || s.kind === 'warmup') continue;
        sets++;
        byExercise.set(ex.exerciseId, (byExercise.get(ex.exerciseId) ?? 0) + 1);
        if (info) byMuscle.set(info.muscle, (byMuscle.get(info.muscle) ?? 0) + 1);
        if (info?.measure === 'weight_reps' && s.kg && s.reps) {
          volumeKg += s.kg * s.reps * (ex.perSide ? 2 : 1);
          const cur = best.get(ex.exerciseId);
          if (!cur || s.kg > cur.kg || (s.kg === cur.kg && s.reps > cur.reps)) best.set(ex.exerciseId, { kg: s.kg, reps: s.reps });
        }
      }
    }
  }

  // A record is a heavier set than any done before the period.
  const previousMax = (id: string) => {
    let max = 0;
    for (const w of before) for (const ex of w.exercises) if (ex.exerciseId === id) for (const s of ex.sets) if (s.done && s.kind !== 'warmup' && s.kg && s.kg > max) max = s.kg;
    return max;
  };
  const records = [...best.entries()]
    .filter(([id, b]) => b.kg > previousMax(id) && previousMax(id) > 0)
    .map(([id, b]) => ({ name: d.resolve(id)?.name ?? 'Ejercicio', kg: b.kg, reps: b.reps, est: estimateOneRepMax(b.kg, b.reps) ?? b.kg }))
    .sort((a, b) => b.est - a.est)
    .slice(0, 5)
    .map(({ name, kg, reps }) => ({ name, kg, reps }));

  const weights = d.weights.filter((w) => inside(w.date, p)).sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
  const weight = weights.length >= 2 ? { first: weights[0]!.kg, last: weights[weights.length - 1]!.kg, change: Math.round((weights[weights.length - 1]!.kg - weights[0]!.kg) * 10) / 10 } : undefined;

  const goalOn = (date: DateKey) => d.snapshots.find((s) => s.date === date);
  const waterByDay = new Map<DateKey, number>();
  for (const w of d.water) if (inside(w.date, p)) waterByDay.set(w.date, (waterByDay.get(w.date) ?? 0) + w.ml);
  const waterDays = [...waterByDay].filter(([date, ml]) => {
    const goal = goalOn(date)?.waterGoalMl ?? d.profile?.waterGoalMl;
    return goal ? ml >= goal : false;
  }).length;
  const stepsDays = d.steps.filter((s) => {
    if (!inside(s.date, p)) return false;
    const goal = goalOn(s.date)?.stepsGoal ?? d.profile?.stepsGoal;
    return goal ? s.steps >= goal : false;
  }).length;

  const days = new Set(inPeriod.map((w) => w.date));
  const weekdays = new Array(7).fill(0) as number[];
  for (const day of days) weekdays[weekdayIndex(day)]!++;
  const fav = weekdays.indexOf(Math.max(...weekdays));
  const weeks = new Map<DateKey, number>();
  for (const day of days) weeks.set(startOfWeek(day), (weeks.get(startOfWeek(day)) ?? 0) + 1);

  return {
    period: p,
    sessions: inPeriod.length,
    trainingDays: days.size,
    totalSec: inPeriod.reduce((a, w) => a + w.durationSec, 0),
    volumeKg: Math.round(volumeKg),
    sets,
    topExercises: [...byExercise.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([id, n]) => ({ id, name: d.resolve(id)?.name ?? 'Ejercicio', sets: n })),
    topMuscles: [...byMuscle.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([m, n]) => ({ label: muscleLabel(m), sets: n })),
    records,
    weight,
    waterDays,
    stepsDays,
    favoriteDay: days.size ? WEEKDAY_LABELS[fav]!.toLowerCase() : undefined,
    bestWeek: Math.max(0, ...weeks.values()),
  };
}

/** Rumbi's handwritten line for the recap. */
export function recapLine(r: Recap): string {
  if (!r.sessions) return r.period.kind === 'month' ? 'Este mes toca arrancar. ¡Yo te espero!' : '¡El año que viene lo petamos!';
  if (r.records.length >= 3) return '¡Récords por todas partes!';
  if (r.period.kind === 'year') return r.sessions >= 100 ? '¡Cien sesiones! Qué bestia.' : '¡Qué año, máquina!';
  if (r.bestWeek >= 4) return '¡Qué mes, máquina!';
  return 'Poco a poco, pero sumando.';
}

/** Days in the period up to today (for "x of y days"). */
export function elapsedDays(p: RecapPeriod, today: DateKey): number {
  const end = today < p.to ? today : p.to;
  if (end < p.from) return 0;
  let n = 0;
  for (let d = p.from; d <= end; d = addDays(d, 1)) n++;
  return n;
}
