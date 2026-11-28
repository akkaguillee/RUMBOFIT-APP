import type { PlanDay, TemplateExercise, WorkoutExercise, WorkoutTemplate } from '../types';
import type { Debrief, PlanChange, SessionChange } from './types';

/**
 * The coach's answers are checked here before anyone sees them, on the server
 * (with one repair round) and again on the device. A change must be of a known
 * type, name things that exist and give its reason. Nothing is trimmed into
 * shape: an invalid change is an error the coach has to fix.
 */

const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max = 300) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const int = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : undefined);
const optInt = (v: unknown, min: number, max: number): number | null | undefined => (v === null || v === undefined ? null : int(v, min, max));

export interface PlanState {
  templates: readonly Pick<WorkoutTemplate, 'id' | 'name' | 'exercises'>[];
  plan: readonly PlanDay[];
}

export type Checked<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export function validatePlanChanges(raw: unknown, state: PlanState, knows: (id: string) => boolean): Checked<PlanChange[]> {
  if (!Array.isArray(raw)) return { ok: false, errors: ['changes debe ser una lista.'] };
  const errors: string[] = [];
  const out: PlanChange[] = [];
  for (const [i, c] of raw.slice(0, 12).entries()) {
    const at = `Cambio ${i + 1}`;
    if (!obj(c)) {
      errors.push(`${at}: no es válido.`);
      continue;
    }
    const why = text(c.why);
    if (!why) errors.push(`${at}: falta el motivo (why).`);
    const tpl = int(c.templateId, 1, Number.MAX_SAFE_INTEGER);
    const template = tpl !== undefined ? state.templates.find((t) => t.id === tpl) : undefined;
    const exerciseId = text(c.exerciseId, 80);
    const inTemplate = () => !!template?.exercises.some((e) => e.exerciseId === exerciseId);
    const needTemplate = () => {
      if (!template) errors.push(`${at}: la rutina ${String(c.templateId)} no existe.`);
      return !!template;
    };
    const needExercise = () => {
      if (!needTemplate()) return false;
      if (!inTemplate()) errors.push(`${at}: «${exerciseId}» no está en «${template!.name}».`);
      return inTemplate();
    };
    switch (c.type) {
      case 'swap': {
        const to = text(c.to, 80);
        if (!needExercise()) break;
        if (!knows(to) || to === exerciseId) errors.push(`${at}: el ejercicio de destino «${to}» no existe.`);
        else if (template!.exercises.some((e) => e.exerciseId === to)) errors.push(`${at}: «${to}» ya está en la rutina.`);
        else if (why) out.push({ type: 'swap', templateId: tpl!, exerciseId, to, why });
        break;
      }
      case 'sets': {
        const sets = int(c.sets, 1, 10);
        if (!needExercise()) break;
        if (sets === undefined) errors.push(`${at}: las series deben estar entre 1 y 10.`);
        else if (why) out.push({ type: 'sets', templateId: tpl!, exerciseId, sets, why });
        break;
      }
      case 'reps': {
        const repsMin = int(c.repsMin, 1, 100);
        const repsMax = optInt(c.repsMax, 1, 100);
        if (!needExercise()) break;
        if (repsMin === undefined || repsMax === undefined || (repsMax !== null && repsMax < repsMin)) errors.push(`${at}: repeticiones no válidas.`);
        else if (why) out.push({ type: 'reps', templateId: tpl!, exerciseId, repsMin, repsMax: repsMax === repsMin ? null : repsMax, why });
        break;
      }
      case 'rest': {
        const restSec = int(c.restSec, 0, 600);
        if (!needExercise()) break;
        if (restSec === undefined) errors.push(`${at}: el descanso debe estar entre 0 y 600 s.`);
        else if (why) out.push({ type: 'rest', templateId: tpl!, exerciseId, restSec, why });
        break;
      }
      case 'add': {
        const sets = int(c.sets, 1, 10);
        const repsMin = optInt(c.repsMin, 1, 100);
        const repsMax = optInt(c.repsMax, 1, 100);
        const durationSec = optInt(c.durationSec, 5, 3600);
        const restSec = int(c.restSec, 0, 600) ?? 90;
        if (!needTemplate()) break;
        if (!knows(exerciseId)) errors.push(`${at}: el ejercicio «${exerciseId}» no existe.`);
        else if (inTemplate()) errors.push(`${at}: «${exerciseId}» ya está en la rutina.`);
        else if (template!.exercises.length >= 14) errors.push(`${at}: la rutina ya tiene 14 ejercicios.`);
        else if (sets === undefined || repsMin === undefined || repsMax === undefined || durationSec === undefined) errors.push(`${at}: prescripción no válida.`);
        else if (repsMin === null && durationSec === null) errors.push(`${at}: indica repeticiones o tiempo.`);
        else if (why) out.push({ type: 'add', templateId: tpl!, exerciseId, sets, repsMin, repsMax, durationSec, restSec, why });
        break;
      }
      case 'remove': {
        if (!needExercise()) break;
        if (template!.exercises.length <= 1) errors.push(`${at}: una rutina no puede quedarse sin ejercicios.`);
        else if (why) out.push({ type: 'remove', templateId: tpl!, exerciseId, why });
        break;
      }
      case 'day': {
        const weekday = int(c.weekday, 0, 6);
        const target = c.templateId === null ? null : int(c.templateId, 1, Number.MAX_SAFE_INTEGER);
        if (weekday === undefined) errors.push(`${at}: día de la semana no válido.`);
        else if (target === undefined || (target !== null && !state.templates.some((t) => t.id === target))) errors.push(`${at}: la rutina indicada no existe.`);
        else if (why) out.push({ type: 'day', weekday, templateId: target, why });
        break;
      }
      default:
        errors.push(`${at}: tipo de cambio desconocido «${String(c.type)}».`);
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

/** Whether a change still fits the plan as it is now (it may have been edited since). */
export function planChangeStale(c: PlanChange, state: PlanState): string | null {
  if (c.type === 'day') return c.templateId === null || state.templates.some((t) => t.id === c.templateId) ? null : 'La rutina ya no existe.';
  const t = state.templates.find((x) => x.id === c.templateId);
  if (!t) return 'La rutina ya no existe.';
  const has = t.exercises.some((e) => e.exerciseId === c.exerciseId);
  if (c.type === 'add') return has ? 'El ejercicio ya está en la rutina.' : null;
  if (!has) return 'El ejercicio ya no está en la rutina.';
  if (c.type === 'swap' && t.exercises.some((e) => e.exerciseId === c.to)) return 'El ejercicio nuevo ya está en la rutina.';
  return null;
}

/** Applies changes to copies of the routines and the week. */
export function applyPlanChanges<T extends Pick<WorkoutTemplate, 'id' | 'exercises'>>(
  changes: readonly PlanChange[],
  templates: readonly T[],
  plan: readonly PlanDay[],
  labelFor: (templateId: number) => { label: string; muscleGroups: PlanDay['muscleGroups'] },
): { templates: T[]; plan: PlanDay[]; touched: Set<number> } {
  const next = templates.map((t) => ({ ...t, exercises: t.exercises.map((e) => ({ ...e })) }));
  let week = Array.from({ length: 7 }, (_, i) => plan.find((p) => p.weekday === i) ?? { weekday: i, label: 'Descanso', muscleGroups: [], rest: true });
  const touched = new Set<number>();
  for (const c of changes) {
    if (c.type === 'day') {
      week = week.map((d) =>
        d.weekday !== c.weekday
          ? d
          : c.templateId === null
            ? { weekday: d.weekday, label: 'Descanso', muscleGroups: [], rest: true }
            : { weekday: d.weekday, ...labelFor(c.templateId), templateId: c.templateId, rest: false },
      );
      continue;
    }
    const t = next.find((x) => x.id === c.templateId);
    if (!t) continue;
    touched.add(c.templateId);
    const idx = t.exercises.findIndex((e) => e.exerciseId === c.exerciseId);
    const patch = (fn: (e: TemplateExercise) => TemplateExercise) => {
      if (idx >= 0) t.exercises[idx] = fn(t.exercises[idx]!);
    };
    switch (c.type) {
      case 'swap':
        patch((e) => ({ ...e, exerciseId: c.to, kg: undefined, subs: e.subs?.filter((s) => s !== c.to), why: c.why }));
        break;
      case 'sets':
        patch((e) => ({ ...e, sets: c.sets }));
        break;
      case 'reps':
        patch((e) => ({
          ...e,
          reps: c.repsMin,
          repsMin: c.repsMax ? c.repsMin : undefined,
          repsMax: c.repsMax ?? undefined,
          progression: c.repsMax ? 'double' : e.progression,
        }));
        break;
      case 'rest':
        patch((e) => ({ ...e, restSec: c.restSec }));
        break;
      case 'remove':
        if (idx >= 0 && t.exercises.length > 1) t.exercises.splice(idx, 1);
        break;
      case 'add':
        if (idx < 0)
          t.exercises.push({
            exerciseId: c.exerciseId,
            sets: c.sets,
            reps: c.repsMin ?? undefined,
            repsMin: c.repsMax ? (c.repsMin ?? undefined) : undefined,
            repsMax: c.repsMax ?? undefined,
            durationSec: c.durationSec ?? undefined,
            restSec: c.restSec,
            progression: c.repsMax ? 'double' : undefined,
            why: c.why,
          });
        break;
    }
  }
  return { templates: next, plan: week, touched };
}

// ── During a session ─────────────────────────────────────────────────────

export function validateSessionChanges(raw: unknown, exercises: readonly WorkoutExercise[], knows: (id: string) => boolean): Checked<SessionChange[]> {
  if (!Array.isArray(raw)) return { ok: false, errors: ['changes debe ser una lista.'] };
  const errors: string[] = [];
  const out: SessionChange[] = [];
  for (const [i, c] of raw.slice(0, 6).entries()) {
    const at = `Cambio ${i + 1}`;
    if (!obj(c)) {
      errors.push(`${at}: no es válido.`);
      continue;
    }
    const why = text(c.why);
    if (!why) {
      errors.push(`${at}: falta el motivo (why).`);
      continue;
    }
    if (c.type === 'add') {
      const exerciseId = text(c.exerciseId, 80);
      const sets = int(c.sets, 1, 8);
      const reps = optInt(c.reps, 1, 100);
      const durationSec = optInt(c.durationSec, 5, 3600);
      if (!knows(exerciseId)) errors.push(`${at}: el ejercicio «${exerciseId}» no existe.`);
      else if (exercises.some((e) => e.exerciseId === exerciseId)) errors.push(`${at}: «${exerciseId}» ya está en la sesión.`);
      else if (sets === undefined || reps === undefined || durationSec === undefined || (reps === null && durationSec === null)) errors.push(`${at}: prescripción no válida.`);
      else out.push({ type: 'add', exerciseId, sets, reps, durationSec, why });
      continue;
    }
    const exerciseUid = text(c.exerciseUid, 80);
    const ex = exercises.find((e) => e.uid === exerciseUid);
    if (!ex) {
      errors.push(`${at}: el ejercicio «${exerciseUid}» no está en la sesión.`);
      continue;
    }
    if (!ex.sets.some((s) => !s.done) && c.type !== 'rest') {
      errors.push(`${at}: todas las series de ese ejercicio están hechas.`);
      continue;
    }
    switch (c.type) {
      case 'swap': {
        const to = text(c.to, 80);
        if (!knows(to) || to === ex.exerciseId) errors.push(`${at}: el ejercicio de destino «${to}» no existe.`);
        else if (ex.sets.some((s) => s.done)) errors.push(`${at}: no se puede cambiar un ejercicio ya empezado; añade otro y omite este.`);
        else out.push({ type: 'swap', exerciseUid, to, why });
        break;
      }
      case 'sets': {
        const sets = int(c.sets, 0, 8);
        if (sets === undefined) errors.push(`${at}: series no válidas.`);
        else out.push({ type: 'sets', exerciseUid, sets, why });
        break;
      }
      case 'reps': {
        const reps = int(c.reps, 1, 100);
        if (reps === undefined) errors.push(`${at}: repeticiones no válidas.`);
        else out.push({ type: 'reps', exerciseUid, reps, why });
        break;
      }
      case 'weight': {
        const pct = typeof c.pct === 'number' && c.pct >= -50 && c.pct <= 10 ? Math.round(c.pct) : undefined;
        if (pct === undefined) errors.push(`${at}: el cambio de peso debe estar entre −50 % y +10 %.`);
        else out.push({ type: 'weight', exerciseUid, pct, why });
        break;
      }
      case 'skip':
        out.push({ type: 'skip', exerciseUid, why });
        break;
      case 'rest': {
        const restSec = int(c.restSec, 0, 600);
        if (restSec === undefined) errors.push(`${at}: descanso no válido.`);
        else out.push({ type: 'rest', exerciseUid, restSec, why });
        break;
      }
      default:
        errors.push(`${at}: tipo de cambio desconocido «${String(c.type)}».`);
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

const round = (kg: number) => Math.max(0, Math.round(kg / 0.5) * 0.5);

/** Applies session changes to the open sets only; logged sets are never touched. */
export function applySessionChanges(
  changes: readonly SessionChange[],
  exercises: readonly WorkoutExercise[],
  make: { uid: () => string },
): WorkoutExercise[] {
  let list = exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s })) }));
  for (const c of changes) {
    if (c.type === 'add') {
      if (list.some((e) => e.exerciseId === c.exerciseId)) continue;
      list.push({
        uid: make.uid(),
        exerciseId: c.exerciseId,
        restSec: 90,
        sets: Array.from({ length: c.sets }, () => ({ uid: make.uid(), done: false, reps: c.reps ?? undefined, durationSec: c.durationSec ?? undefined })),
      });
      continue;
    }
    const ex = list.find((e) => e.uid === c.exerciseUid);
    if (!ex) continue;
    const open = ex.sets.filter((s) => !s.done);
    switch (c.type) {
      case 'swap':
        if (!ex.sets.some((s) => s.done)) {
          ex.exerciseId = c.to;
          ex.sets = ex.sets.map((s) => ({ ...s, kg: undefined }));
        }
        break;
      case 'sets': {
        const done = ex.sets.filter((s) => s.done);
        if (c.sets < open.length) ex.sets = [...done, ...open.slice(0, c.sets)];
        else {
          const model = open[open.length - 1] ?? done[done.length - 1];
          const extra = Array.from({ length: c.sets - open.length }, () => ({ uid: make.uid(), done: false, kg: model?.kg, reps: model?.reps, durationSec: model?.durationSec }));
          ex.sets = [...ex.sets, ...extra];
        }
        break;
      }
      case 'reps':
        ex.sets = ex.sets.map((s) => (s.done ? s : { ...s, reps: c.reps }));
        break;
      case 'weight':
        ex.sets = ex.sets.map((s) => (s.done || s.kg === undefined ? s : { ...s, kg: round(s.kg * (1 + c.pct / 100)) }));
        break;
      case 'skip': {
        const done = ex.sets.filter((s) => s.done);
        if (done.length) ex.sets = done;
        else list = list.filter((e) => e.uid !== ex.uid);
        break;
      }
      case 'rest':
        ex.restSec = c.restSec;
        break;
    }
  }
  return list;
}

export function validateDebrief(raw: unknown): Checked<Debrief> {
  if (!obj(raw)) return { ok: false, errors: ['El análisis no tiene el formato esperado.'] };
  const score = int(raw.score, 1, 10);
  const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => text(x, 280)).filter(Boolean).slice(0, 4) : []);
  const headline = text(raw.headline, 160);
  const good = list(raw.good);
  const watch = list(raw.watch);
  const next = list(raw.next);
  const errors: string[] = [];
  if (score === undefined) errors.push('score debe ser un entero de 1 a 10.');
  if (!headline) errors.push('Falta headline.');
  if (!next.length) errors.push('Falta al menos una recomendación en next.');
  return errors.length ? { ok: false, errors } : { ok: true, value: { score: score!, headline, good, watch, next } };
}
