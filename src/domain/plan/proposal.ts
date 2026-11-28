import { MUSCLE_GROUPS } from '../training/catalog';
import type { ExerciseMeasure, MuscleGroup, ProgressionRule } from '../types';

/**
 * A training plan that has not been saved yet: what the coach proposes, what
 * the plan builder generates and what an imported file contains. It is shown
 * for review and only becomes routines and a weekly plan when applied.
 */

export type ProposalSource = 'coach' | 'builder' | 'starter' | 'import';

export interface ProposalExercise {
  /** Catalog id, an id from the user's own exercises, or `new:<key>` for one in `newExercises`. */
  exerciseId: string;
  sets: number;
  reps?: number;
  repsMin?: number;
  repsMax?: number;
  durationSec?: number;
  restSec: number;
  kg?: number;
  progression?: ProgressionRule;
  why?: string;
  note?: string;
  subs?: string[];
}

export interface ProposalRoutine {
  key: string;
  name: string;
  muscleGroups: MuscleGroup[];
  why?: string;
  exercises: ProposalExercise[];
}

/** An exercise the plan needs that is not in the catalog (imports). */
export interface ProposalNewExercise {
  key: string;
  name: string;
  muscle: MuscleGroup;
  measure: ExerciseMeasure;
  equipment?: string;
}

export interface PlanProposal {
  source: ProposalSource;
  name: string;
  summary: string;
  /** What the plan was built from ("tus respuestas", "tus últimas 8 semanas"…). */
  basedOn?: string;
  /** Monday-based: routine key for each training day, null for rest. */
  week: (string | null)[];
  routines: ProposalRoutine[];
  newExercises: ProposalNewExercise[];
  createdAt: number;
}

export const LIMITS = {
  routines: 7,
  exercisesPerRoutine: 14,
  sets: 10,
  reps: 100,
  restSec: 600,
  durationSec: 3600,
  kg: 500,
  name: 60,
  summary: 700,
  why: 300,
  note: 300,
  subs: 3,
} as const;

const MUSCLES = new Set<string>(MUSCLE_GROUPS.map((m) => m.id));
const MEASURES: ExerciseMeasure[] = ['weight_reps', 'reps', 'time', 'distance_time'];
const RULES: ProgressionRule[] = ['double', 'linear', 'none'];

export const NEW_PREFIX = 'new:';

export interface ValidationContext {
  /** Whether an exercise id exists (catalog or the user's own exercises). */
  knows: (id: string) => boolean;
}

export type ProposalResult = { ok: true; proposal: PlanProposal } | { ok: false; errors: string[] };

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const optText = (v: unknown, max: number) => clean(v, max) || undefined;
const intIn = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? Math.round(v) : undefined);
const numIn = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined);
const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Checks a proposal from any source and returns a clean copy. Every exercise
 * must exist, every training day must name a routine of this proposal and
 * every number must be in range. Nothing is silently dropped: an invalid
 * proposal is rejected with the reasons, so the coach can repair it.
 */
export function validateProposal(raw: unknown, ctx: ValidationContext): ProposalResult {
  const errors: string[] = [];
  if (!obj(raw)) return { ok: false, errors: ['La propuesta no tiene el formato esperado.'] };

  const newExercises: ProposalNewExercise[] = [];
  const newKeys = new Set<string>();
  if (raw.newExercises !== undefined && !Array.isArray(raw.newExercises)) errors.push('newExercises debe ser una lista.');
  for (const [i, n] of (Array.isArray(raw.newExercises) ? raw.newExercises : []).entries()) {
    if (!obj(n)) {
      errors.push(`newExercises[${i}] no es válido.`);
      continue;
    }
    const key = clean(n.key, 40);
    const name = clean(n.name, LIMITS.name);
    const muscle = MUSCLES.has(n.muscle as string) ? (n.muscle as MuscleGroup) : undefined;
    const measure = MEASURES.includes(n.measure as ExerciseMeasure) ? (n.measure as ExerciseMeasure) : undefined;
    if (!key || !name || !muscle || !measure || newKeys.has(key)) {
      errors.push(`El ejercicio nuevo «${name || key || i}» no es válido.`);
      continue;
    }
    newKeys.add(key);
    newExercises.push({ key, name, muscle, measure, equipment: optText(n.equipment, 40) });
  }
  const exists = (id: string) => (id.startsWith(NEW_PREFIX) ? newKeys.has(id.slice(NEW_PREFIX.length)) : ctx.knows(id));

  const routines: ProposalRoutine[] = [];
  const keys = new Set<string>();
  const rawRoutines = Array.isArray(raw.routines) ? raw.routines : [];
  if (rawRoutines.length === 0) errors.push('La propuesta no tiene rutinas.');
  if (rawRoutines.length > LIMITS.routines) errors.push(`Como mucho ${LIMITS.routines} rutinas.`);
  for (const [ri, r] of rawRoutines.slice(0, LIMITS.routines).entries()) {
    if (!obj(r)) {
      errors.push(`La rutina ${ri + 1} no es válida.`);
      continue;
    }
    const key = clean(r.key, 40) || `r${ri + 1}`;
    const name = clean(r.name, LIMITS.name);
    if (!name) errors.push(`La rutina ${ri + 1} no tiene nombre.`);
    if (keys.has(key)) errors.push(`La clave de rutina «${key}» está repetida.`);
    keys.add(key);
    const rawEx = Array.isArray(r.exercises) ? r.exercises : [];
    if (rawEx.length === 0) errors.push(`«${name || key}» no tiene ejercicios.`);
    if (rawEx.length > LIMITS.exercisesPerRoutine) errors.push(`«${name || key}» tiene más de ${LIMITS.exercisesPerRoutine} ejercicios.`);
    const exercises: ProposalExercise[] = [];
    for (const [ei, e] of rawEx.slice(0, LIMITS.exercisesPerRoutine).entries()) {
      const where = `«${name || key}», ejercicio ${ei + 1}`;
      if (!obj(e)) {
        errors.push(`${where}: no es válido.`);
        continue;
      }
      const exerciseId = clean(e.exerciseId, 80);
      if (!exerciseId || !exists(exerciseId)) {
        errors.push(`${where}: el ejercicio «${exerciseId}» no existe en la biblioteca.`);
        continue;
      }
      const sets = intIn(e.sets, 1, LIMITS.sets);
      if (sets === undefined) errors.push(`${where}: las series deben estar entre 1 y ${LIMITS.sets}.`);
      const restSec = intIn(e.restSec, 0, LIMITS.restSec) ?? 90;
      const reps = intIn(e.reps, 1, LIMITS.reps);
      let repsMin = intIn(e.repsMin, 1, LIMITS.reps);
      let repsMax = intIn(e.repsMax, 1, LIMITS.reps);
      if (repsMin !== undefined && repsMax !== undefined && repsMin > repsMax) [repsMin, repsMax] = [repsMax, repsMin];
      if (repsMin !== undefined && repsMin === repsMax) repsMax = undefined;
      const durationSec = intIn(e.durationSec, 5, LIMITS.durationSec);
      const subs = Array.isArray(e.subs)
        ? [...new Set(e.subs.map((s) => clean(s, 80)).filter((s) => s && s !== exerciseId && exists(s)))].slice(0, LIMITS.subs)
        : undefined;
      if (sets === undefined) continue;
      exercises.push({
        exerciseId,
        sets,
        reps: reps ?? repsMin,
        repsMin: repsMax !== undefined ? repsMin : undefined,
        repsMax: repsMin !== undefined ? repsMax : undefined,
        durationSec,
        restSec,
        kg: numIn(e.kg, 0.5, LIMITS.kg),
        progression: RULES.includes(e.progression as ProgressionRule) ? (e.progression as ProgressionRule) : undefined,
        why: optText(e.why, LIMITS.why),
        note: optText(e.note, LIMITS.note),
        subs: subs?.length ? subs : undefined,
      });
    }
    const muscleGroups = Array.isArray(r.muscleGroups) ? [...new Set(r.muscleGroups.filter((m): m is MuscleGroup => MUSCLES.has(m as string)))] : [];
    routines.push({ key, name: name || `Rutina ${ri + 1}`, muscleGroups, why: optText(r.why, LIMITS.why), exercises });
  }

  const rawWeek = Array.isArray(raw.week) ? raw.week : [];
  if (rawWeek.length !== 7) errors.push('La semana debe tener 7 días (de lunes a domingo).');
  const week: (string | null)[] = Array.from({ length: 7 }, (_, i) => {
    const v = rawWeek[i];
    if (v === null || v === undefined || v === '' || v === 'rest') return null;
    const k = clean(v, 40);
    if (!keys.has(k)) {
      errors.push(`El día ${i + 1} usa una rutina que no existe («${k}»).`);
      return null;
    }
    return k;
  });

  const name = clean(raw.name, LIMITS.name) || 'Tu plan';
  const summary = clean(raw.summary, LIMITS.summary);
  const source = (['coach', 'builder', 'starter', 'import'] as const).includes(raw.source as ProposalSource) ? (raw.source as ProposalSource) : 'import';
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    proposal: {
      source,
      name,
      summary,
      basedOn: optText(raw.basedOn, 120),
      week,
      routines,
      newExercises,
      createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
    },
  };
}

/** Training days of a proposal, as Monday-based indexes. */
export const trainingDaysOf = (p: Pick<PlanProposal, 'week'>) => p.week.flatMap((k, i) => (k ? [i] : []));

export function routineSets(r: ProposalRoutine): number {
  return r.exercises.reduce((n, e) => n + e.sets, 0);
}

/** Rough session length: about two and a half minutes per set with its rest, plus a warm-up. */
export function routineMinutes(r: ProposalRoutine): number {
  const sec = r.exercises.reduce((n, e) => n + e.sets * ((e.durationSec ?? 40) + e.restSec), 0);
  return Math.round(sec / 60 + 6);
}
