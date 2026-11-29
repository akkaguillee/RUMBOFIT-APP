import { applyPlanChanges } from '@/domain/coach/changes';
import type { PlanChange } from '@/domain/coach/types';
import { NEW_PREFIX, validateProposal, type PlanProposal } from '@/domain/plan/proposal';
import { printableFromTemplates, printableRoutine, type PrintablePlan } from '@/domain/plan/printable';
import { SCHEDULE_KEY, normalizeSchedule } from '@/domain/plan/schedule';
import { fileToProposal, planToFile, type PlanFile } from '@/domain/plan/share';
import { findCatalogExercise } from '@/domain/training/catalog';
import { uid } from '@/domain/training/stats';
import type { MuscleGroup, PlanDay, TemplateExercise, WorkoutTemplate } from '@/domain/types';
import { ValidationError } from '@/domain/validation';
import { db, type StoredCustomExercise } from '../db';
import { makeResolver, scheduleSync } from '../sync';

/**
 * Turning proposals into routines and a weekly plan. Every write that comes
 * from a proposal or the coach takes a snapshot of the routines and the week
 * first, so one tap puts everything back. Workouts are never part of it:
 * what was trained is history.
 */

export const PLAN_UNDO_KEY = 'planUndo';
export const ACTIVE_PLAN_KEY = 'activePlan';

export interface PlanUndo {
  at: number;
  label: string;
  templates: WorkoutTemplate[];
  plan: PlanDay[];
}

export interface ActivePlan {
  id: string;
  name: string;
  summary: string;
  source: PlanProposal['source'];
  at: number;
}

async function knownIds(): Promise<(id: string) => boolean> {
  const custom = new Set((await db.exercises.toArray()).map((e) => e.id));
  return (id) => !!findCatalogExercise(id) || custom.has(id);
}

async function snapshot(label: string): Promise<void> {
  const [templates, plan] = await Promise.all([db.templates.toArray(), db.plan.toArray()]);
  const undo: PlanUndo = { at: Date.now(), label, templates, plan };
  await db.settings.put({ key: PLAN_UNDO_KEY, value: undo });
}

/** Puts routines and the week back as they were before the last plan change. */
export async function undoPlanChange(): Promise<boolean> {
  const undo = (await db.settings.get(PLAN_UNDO_KEY))?.value as PlanUndo | undefined;
  if (!undo) return false;
  await db.transaction('rw', db.templates, db.plan, db.settings, async () => {
    const keep = new Set(undo.templates.map((t) => t.id));
    const now = await db.templates.toArray();
    await db.templates.bulkDelete(now.filter((t) => !keep.has(t.id)).map((t) => t.id!));
    await db.templates.bulkPut(undo.templates);
    await db.plan.clear();
    await db.plan.bulkPut(undo.plan);
    await db.settings.delete(PLAN_UNDO_KEY);
  });
  scheduleSync();
  return true;
}

const muscleOf = (id: string, custom: Map<string, MuscleGroup>) => findCatalogExercise(id)?.muscle ?? custom.get(id);

export interface ApplyOptions {
  /** Put the routines on the weekly plan (otherwise they are only added to Plantillas). */
  schedule: boolean;
  /** Remove the routines of the plan that was active before. */
  replacePrevious: boolean;
}

export async function applyProposal(p: PlanProposal, opts: ApplyOptions): Promise<{ planId: string; templateIds: number[] }> {
  const check = validateProposal(p, { knows: await knownIds() });
  if (!check.ok) throw new ValidationError(`El plan no es válido: ${check.errors.slice(0, 2).join(' ')}`);
  const proposal = check.proposal;
  await snapshot(`Antes de «${proposal.name}»`);
  const planId = `plan-${uid()}`;
  const now = Date.now();
  const templateIds: number[] = [];

  await db.transaction('rw', [db.templates, db.plan, db.exercises, db.settings], async () => {
    // Exercises the plan needs that the person does not have yet.
    const created = new Map<string, string>();
    const customMuscles = new Map<string, MuscleGroup>((await db.exercises.toArray()).map((e) => [e.id, e.muscle]));
    for (const n of proposal.newExercises) {
      const id = `custom-${uid()}`;
      const record: StoredCustomExercise = { id, name: n.name, muscle: n.muscle, measure: n.measure, equipment: n.equipment || 'Personalizado', custom: true, createdAt: now };
      await db.exercises.put(record);
      created.set(n.key, id);
      customMuscles.set(id, n.muscle);
    }
    const realId = (id: string) => (id.startsWith(NEW_PREFIX) ? (created.get(id.slice(NEW_PREFIX.length)) ?? id) : id);

    if (opts.replacePrevious) {
      const active = (await db.settings.get(ACTIVE_PLAN_KEY))?.value as ActivePlan | undefined;
      if (active) {
        const old = await db.templates.filter((t) => t.planId === active.id).toArray();
        await db.templates.bulkDelete(old.map((t) => t.id!));
        const plan = await db.plan.toArray();
        for (const d of plan) if (d.templateId !== undefined && old.some((t) => t.id === d.templateId)) await db.plan.update(d.weekday, { templateId: undefined });
      }
    }

    const byKey = new Map<string, number>();
    for (const r of proposal.routines) {
      const exercises: TemplateExercise[] = r.exercises.map((e) => ({
        exerciseId: realId(e.exerciseId),
        sets: e.sets,
        reps: e.reps,
        kg: e.kg,
        durationSec: e.durationSec,
        restSec: e.restSec,
        repsMin: e.repsMin,
        repsMax: e.repsMax,
        progression: e.progression,
        note: e.note,
        why: e.why,
        subs: e.subs?.map(realId),
      }));
      const muscles = [
        ...new Set(exercises.map((e) => muscleOf(e.exerciseId, customMuscles)).filter((m): m is MuscleGroup => !!m && m !== 'mobility' && m !== 'recovery')),
      ];
      const template: WorkoutTemplate = {
        name: r.name.slice(0, 60),
        muscleGroups: muscles.length ? muscles : r.muscleGroups,
        exercises,
        source: proposal.source === 'builder' ? 'builder' : proposal.source,
        planId,
        why: r.why,
        createdAt: now,
        updatedAt: now,
      };
      const id = (await db.templates.add(template)) as number;
      byKey.set(r.key, id);
      templateIds.push(id);
    }

    if (opts.schedule) {
      const days: PlanDay[] = proposal.week.map((key, weekday) => {
        const id = key ? byKey.get(key) : undefined;
        const r = key ? proposal.routines.find((x) => x.key === key) : undefined;
        if (id === undefined || !r) return { weekday, label: 'Descanso', muscleGroups: [], rest: true };
        return { weekday, label: r.name.slice(0, 40), muscleGroups: r.muscleGroups, templateId: id, rest: false };
      });
      await db.plan.clear();
      await db.plan.bulkPut(days);
      const active: ActivePlan = { id: planId, name: proposal.name, summary: proposal.summary, source: proposal.source, at: now };
      await db.settings.put({ key: ACTIVE_PLAN_KEY, value: active });
    }
  });
  scheduleSync();
  return { planId, templateIds };
}

/** Applies the coach's changes to the saved routines and the week. */
export async function applyPlanChangesToDb(changes: readonly PlanChange[]): Promise<void> {
  if (!changes.length) return;
  await snapshot('Antes de los cambios del coach');
  await db.transaction('rw', db.templates, db.plan, async () => {
    const [templates, plan] = await Promise.all([db.templates.toArray(), db.plan.toArray()]);
    const out = applyPlanChanges(changes, templates, plan, (id) => {
      const t = templates.find((x) => x.id === id);
      return { label: (t?.name ?? 'Entreno').slice(0, 40), muscleGroups: t?.muscleGroups ?? [] };
    });
    const now = Date.now();
    await db.templates.bulkPut(out.templates.filter((t) => out.touched.has(t.id!)).map((t) => ({ ...t, updatedAt: now })));
    if (changes.some((c) => c.type === 'day')) {
      await db.plan.clear();
      await db.plan.bulkPut(out.plan);
    }
  });
  scheduleSync();
}

export async function exportPlanFile(name?: string): Promise<PlanFile> {
  const [templates, plan, custom, active] = await Promise.all([
    db.templates.toArray(),
    db.plan.toArray(),
    db.exercises.toArray(),
    db.settings.get(ACTIVE_PLAN_KEY),
  ]);
  if (!templates.length) throw new ValidationError('Todavía no tienes rutinas que exportar.');
  const resolve = makeResolver(custom);
  return planToFile(templates, plan, resolve, name ?? (active?.value as ActivePlan | undefined)?.name ?? 'Mi plan de RUMBO');
}

export async function readPlanFile(raw: unknown): Promise<PlanProposal> {
  const custom = (await db.exercises.toArray()).filter((e) => !e.archived);
  const knows = await knownIds();
  const lower = new Map(custom.map((e) => [e.name.trim().toLowerCase(), e.id]));
  return fileToProposal(raw, { knows, ownByName: (n) => lower.get(n.trim().toLowerCase()) });
}

// ── Printing ─────────────────────────────────────────────────────────────

const ownerOf = async () => (await db.profile.get('me'))?.name?.trim() || undefined;

/** The saved routines and the week (or the rotation), ready for the PDF. */
export async function loadPrintablePlan(): Promise<PrintablePlan> {
  const [templates, plan, custom, active, schedule, owner] = await Promise.all([
    db.templates.toArray(),
    db.plan.toArray(),
    db.exercises.toArray(),
    db.settings.get(ACTIVE_PLAN_KEY),
    db.settings.get(SCHEDULE_KEY),
    ownerOf(),
  ]);
  if (!templates.some((t) => t.exercises.length)) throw new ValidationError('Todavía no tienes rutinas que pasar a PDF.');
  const s = normalizeSchedule(schedule?.value);
  return printableFromTemplates(templates, plan, makeResolver(custom), {
    name: (active?.value as ActivePlan | undefined)?.name ?? 'Mi plan de RUMBO',
    owner,
    rotation: s.mode === 'rotation' && s.rotation.length ? s.rotation : undefined,
  });
}

const WEEKDAY = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

/** One saved routine, with the weekdays it is on. */
export async function loadPrintableRoutine(templateId: number): Promise<PrintablePlan> {
  const [t, plan, custom, owner] = await Promise.all([db.templates.get(templateId), db.plan.toArray(), db.exercises.toArray(), ownerOf()]);
  if (!t) throw new ValidationError('No se encuentra la rutina.');
  if (!t.exercises.length) throw new ValidationError('La rutina no tiene ejercicios todavía.');
  const days = plan.filter((d) => !d.rest && d.templateId === templateId).sort((a, b) => a.weekday - b.weekday).map((d) => WEEKDAY[d.weekday]!);
  return printableRoutine(t, makeResolver(custom), { owner, days });
}

/** The person's name for the cover, if they gave one. */
export const printOwner = ownerOf;
