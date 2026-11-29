import { findCatalogExercise } from '../training/catalog';
import type { Exercise, PlanDay, WorkoutTemplate } from '../types';
import { NEW_PREFIX, validateProposal, type PlanProposal, type ProposalExercise, type ProposalRoutine, type ValidationContext } from './proposal';

/**
 * A plan as a small file: routines, the week and the user's own exercises
 * those routines use. It never carries workouts, weights logged, body data or
 * the profile. Importing adds new routines and never touches existing ones.
 */

export const PLAN_FORMAT = 'rumbo-plan';
export const PLAN_VERSION = 1;

export interface PlanFile {
  format: typeof PLAN_FORMAT;
  version: number;
  exportedAt: string;
  name: string;
  summary?: string;
  week: (string | null)[];
  routines: ProposalRoutine[];
  exercises: { key: string; name: string; muscle: Exercise['muscle']; measure: Exercise['measure']; equipment?: string }[];
}

const fileExercise = (e: WorkoutTemplate['exercises'][number], customKey: (id: string) => string): ProposalExercise => ({
  exerciseId: customKey(e.exerciseId),
  sets: e.sets,
  reps: e.reps,
  repsMin: e.repsMin,
  repsMax: e.repsMax,
  durationSec: e.durationSec,
  restSec: e.restSec,
  kg: e.kg,
  progression: e.progression,
  note: e.note,
  why: e.why,
  subs: e.subs?.map(customKey),
});

/** Builds the file from saved routines and the weekly plan. */
export function planToFile(
  templates: readonly WorkoutTemplate[],
  plan: readonly PlanDay[],
  resolve: (id: string) => Exercise | undefined,
  name = 'Mi plan de RUMBO',
): PlanFile {
  const used = new Map<string, PlanFile['exercises'][number]>();
  const customKey = (id: string) => {
    if (findCatalogExercise(id)) return id;
    const ex = resolve(id);
    if (!ex) return id;
    let entry = used.get(id);
    if (!entry) {
      entry = { key: `c${used.size + 1}`, name: ex.name, muscle: ex.muscle, measure: ex.measure, equipment: ex.equipment };
      used.set(id, entry);
    }
    return `${NEW_PREFIX}${entry.key}`;
  };
  const scheduled = new Set(plan.filter((d) => !d.rest && d.templateId !== undefined).map((d) => d.templateId));
  // Routines on the week first, then the rest, so the file reads in training order.
  const ordered = [...templates].sort((a, b) => Number(scheduled.has(b.id)) - Number(scheduled.has(a.id)));
  const routines: ProposalRoutine[] = ordered.map((t) => ({
    key: `t${t.id}`,
    name: t.name,
    muscleGroups: t.muscleGroups,
    why: t.why,
    exercises: t.exercises.map((e) => fileExercise(e, customKey)),
  }));
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = plan.find((p) => p.weekday === i);
    return d && !d.rest && d.templateId !== undefined && templates.some((t) => t.id === d.templateId) ? `t${d.templateId}` : null;
  });
  return {
    format: PLAN_FORMAT,
    version: PLAN_VERSION,
    exportedAt: new Date().toISOString(),
    name,
    week,
    routines,
    exercises: [...used.values()],
  };
}

export class PlanFileError extends Error {}

/**
 * Reads a plan file into a proposal. The user's own exercises in the file are
 * matched by name against theirs; the others become new exercises.
 */
export function fileToProposal(raw: unknown, ctx: ValidationContext & { ownByName: (name: string) => string | undefined }): PlanProposal {
  if (!raw || typeof raw !== 'object') throw new PlanFileError('El archivo no es un plan de RUMBO.');
  const f = raw as Partial<PlanFile> & Record<string, unknown>;
  if (f.format !== PLAN_FORMAT) throw new PlanFileError('El archivo no es un plan de RUMBO.');
  if (typeof f.version !== 'number' || f.version > PLAN_VERSION) throw new PlanFileError('Este plan se creó con una versión más nueva de RUMBO.');
  const own = new Map<string, string>();
  const newExercises: PlanProposal['newExercises'] = [];
  for (const e of Array.isArray(f.exercises) ? f.exercises.slice(0, 50) : []) {
    if (!e || typeof e !== 'object' || typeof e.key !== 'string' || typeof e.name !== 'string') continue;
    const existing = ctx.ownByName(e.name);
    if (existing) own.set(e.key, existing);
    else newExercises.push({ key: e.key, name: e.name, muscle: e.muscle, measure: e.measure, equipment: e.equipment });
  }
  const remap = (id: unknown) => (typeof id === 'string' && id.startsWith(NEW_PREFIX) && own.has(id.slice(NEW_PREFIX.length)) ? own.get(id.slice(NEW_PREFIX.length)) : id);
  const routines = (Array.isArray(f.routines) ? f.routines : []).map((r) =>
    r && typeof r === 'object'
      ? {
          ...r,
          exercises: Array.isArray(r.exercises)
            ? r.exercises.map((e) => (e && typeof e === 'object' ? { ...e, exerciseId: remap(e.exerciseId), subs: Array.isArray(e.subs) ? e.subs.map(remap) : undefined } : e))
            : r.exercises,
        }
      : r,
  );
  const result = validateProposal(
    {
      source: 'import',
      name: f.name,
      summary: typeof f.summary === 'string' && f.summary ? f.summary : 'Plan importado desde un archivo de RUMBO.',
      basedOn: 'un archivo de plan',
      week: f.week,
      routines,
      newExercises,
    },
    ctx,
  );
  if (!result.ok) throw new PlanFileError(`El plan no es válido: ${result.errors.slice(0, 3).join(' ')}`);
  return result.proposal;
}

export function planFileName(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return `${slug || 'plan'}.rumbo-plan.json`;
}

// ── Prescription line

export function prescription(e: Pick<ProposalExercise, 'sets' | 'reps' | 'repsMin' | 'repsMax' | 'durationSec' | 'kg'>): string {
  const reps = e.repsMax ? `${e.repsMin ?? e.reps}–${e.repsMax}` : e.reps ? `${e.reps}` : '';
  const dur = e.durationSec ? (e.durationSec >= 120 ? `${Math.round(e.durationSec / 60)} min` : `${e.durationSec} s`) : '';
  const body = dur ? (e.sets > 1 ? `${e.sets} × ${dur}` : dur) : reps ? `${e.sets} × ${reps}` : `${e.sets} series`;
  return e.kg ? `${body} · ${String(e.kg).replace('.', ',')} kg` : body;
}
