import { canDo, ALL_KIT } from '../plan/equipment';
import { nextTarget, recentSessions } from '../plan/progression';
import { EXERCISE_CATALOG } from '../training/catalog';
import { completedSets, personalBestsIn, totalSets, workoutVolume, type ExerciseResolver } from '../training/stats';
import type { Exercise, Workout, WorkoutExercise, WorkoutTemplate } from '../types';
import { formatInt } from '../units';
import type { AdaptReason, Debrief, SessionChange } from './types';
import { sameMovement } from '../plan/generator';

/**
 * What the coach can do on the device, with no AI and no network: sensible
 * adjustments to the session in progress and a debrief worked out from the
 * numbers. The AI coach does both with more nuance when it is available.
 */

type Resolve = (id: string) => Exercise | undefined;

/** A similar exercise for when the machine is taken: the routine's backups first, then the same muscle group. */
export function alternativeFor(exerciseId: string, w: Workout, resolve: Resolve, subs?: readonly string[]): string | undefined {
  const inSession = new Set(w.exercises.map((e) => e.exerciseId));
  const fromSubs = subs?.find((s) => !inSession.has(s) && resolve(s));
  if (fromSubs) return fromSubs;
  const me = resolve(exerciseId);
  if (!me) return undefined;
  return EXERCISE_CATALOG.find((e) => e.id !== exerciseId && e.muscle === me.muscle && e.measure === me.measure && !inSession.has(e.id) && canDo(e.id, ALL_KIT))?.id;
}

const openSets = (w: Workout, uid: string) => w.exercises.find((e) => e.uid === uid)?.sets.filter((s) => !s.done).length ?? 0;

export function localAdapt(reason: AdaptReason, w: Workout, resolve: Resolve, focusUid?: string): { reply: string; changes: SessionChange[] } | null {
  const open = w.exercises.filter((e) => e.sets.some((s) => !s.done));
  const focus = (focusUid ? w.exercises.find((e) => e.uid === focusUid) : undefined) ?? open[0];
  if (!open.length) return { reply: '¡Ya has hecho todas las series de hoy! Qué máquina.', changes: [] };
  switch (reason) {
    case 'busy': {
      if (!focus) return null;
      const alt = alternativeFor(focus.exerciseId, w, resolve, focus.subs);
      if (!alt) return { reply: 'Uf, no encuentro nada parecido en tu biblioteca. Haz otro ejercicio y vuelve a este al final, que igual ya se ha liberado.', changes: [] };
      const started = focus.sets.some((s) => s.done);
      const name = resolve(alt)?.name ?? 'otro ejercicio';
      return started
        ? {
            reply: `¡Plan B! Como ya empezaste, termina las series que quedan con ${name}.`,
            changes: [
              { type: 'skip', exerciseUid: focus.uid, why: 'La máquina está ocupada y ya hiciste parte de las series.' },
              { type: 'add', exerciseId: alt, sets: openSets(w, focus.uid), reps: focus.sets.find((s) => !s.done)?.reps ?? 10, durationSec: null, why: 'Trabaja el mismo grupo muscular con otro material.' },
            ],
          }
        : { reply: `¡Plan B! Cambia a ${name}: trabaja lo mismo con otro material.`, changes: [{ type: 'swap', exerciseUid: focus.uid, to: alt, why: 'La máquina está ocupada; esta alternativa trabaja el mismo grupo muscular.' }] };
    }
    case 'time': {
      const changes: SessionChange[] = [];
      open.forEach((e, i) => {
        const left = e.sets.filter((s) => !s.done).length;
        const done = e.sets.some((s) => s.done);
        if (i >= 3 && !done) changes.push({ type: 'skip', exerciseUid: e.uid, why: 'Con poco tiempo, prioriza los primeros ejercicios del día.' });
        else if (left > 2) changes.push({ type: 'sets', exerciseUid: e.uid, sets: 2, why: 'Dos series de calidad mantienen el estímulo.' });
        if (e.restSec > 90) changes.push({ type: 'rest', exerciseUid: e.uid, restSec: 90, why: 'Descansos algo más cortos para terminar a tiempo.' });
      });
      return { reply: 'Modo exprés activado: menos series, descansos más cortos y fuera lo menos importante.', changes };
    }
    case 'pain': {
      if (!focus) return null;
      return {
        reply: 'Si es dolor (no agujetas), no lo fuerces: deja este ejercicio por hoy. Si se repite o no se va, consulta con un fisioterapeuta o con tu médico.',
        changes: [{ type: 'skip', exerciseUid: focus.uid, why: 'Entrenar con dolor puede empeorar una molestia; mejor parar y valorarlo.' }],
      };
    }
    case 'tired': {
      const changes: SessionChange[] = [];
      for (const e of open) {
        if (e.sets.some((s) => !s.done && s.kg)) changes.push({ type: 'weight', exerciseUid: e.uid, pct: -10, why: 'Un 10 % menos de carga para entrenar con buena técnica hoy.' });
        if (e.sets.filter((s) => !s.done).length >= 3) changes.push({ type: 'sets', exerciseUid: e.uid, sets: e.sets.filter((s) => !s.done).length - 1, why: 'Una serie menos: hoy toca sumar sin agotarte.' });
      }
      return { reply: 'Tranqui, hoy toca una sesión más suave: algo menos de carga y una serie menos donde había más. Lo importante es haber venido.', changes };
    }
    case 'strong': {
      const changes: SessionChange[] = open
        .filter((e) => e.sets.some((s) => !s.done && s.kg))
        .slice(0, 2)
        .map((e) => ({ type: 'weight' as const, exerciseUid: e.uid, pct: 5, why: 'Te sientes fuerte: un 5 % más en las series que quedan, si la técnica acompaña.' }));
      return changes.length
        ? { reply: '¡Hoy vienes a tope! Sube un poco la carga en los ejercicios principales y para si la técnica se resiente.', changes }
        : { reply: '¡Hoy vienes a tope! Intenta sumar una repetición en cada serie que te queda.', changes: [] };
    }
    default:
      return null;
  }
}

export function localDebrief(w: Workout, history: readonly Workout[], resolve: ExerciseResolver & Resolve, template?: WorkoutTemplate): Debrief {
  const done = completedSets(w);
  const total = totalSets(w);
  const ratio = total ? done / total : 0;
  const prs = personalBestsIn(w, history as Workout[], resolve);
  const previous = [...history]
    .filter((h) => h.id !== w.id && h.status === 'completed' && (w.templateId !== undefined ? h.templateId === w.templateId : h.name === w.name))
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const volume = workoutVolume(w, resolve);
  const prevVolume = previous ? workoutVolume(previous, resolve) : 0;
  const good: string[] = [];
  const watch: string[] = [];
  const next: string[] = [];

  good.push(`Completaste ${done} de ${total} series.`);
  if (prs.length) good.push(`${prs.length === 1 ? 'Un récord personal' : `${prs.length} récords personales`}: ${prs.slice(0, 3).map((p) => resolve(p.exerciseId)?.name ?? 'ejercicio').join(', ')}.`);
  if (volume && prevVolume) {
    const diff = Math.round(((volume - prevVolume) / prevVolume) * 100);
    if (diff > 0) good.push(`Moviste ${formatInt(volume)} kg en total, un ${diff} % más que la última vez.`);
    else if (diff < -10) watch.push(`Moviste ${formatInt(volume)} kg, un ${Math.abs(diff)} % menos que la última vez.`);
  }
  const skipped = w.exercises.filter((e) => e.sets.some((s) => !s.done));
  if (skipped.length) watch.push(`Quedaron series sin hacer en ${skipped.slice(0, 3).map((e) => resolve(e.exerciseId)?.name ?? 'un ejercicio').join(', ')}.`);
  if (w.rpe && w.rpe >= 9) watch.push(`Esfuerzo percibido muy alto (${w.rpe}/10): vigila el descanso antes de la próxima sesión.`);

  if (template) {
    const later = [...history, w];
    for (const t of template.exercises.slice(0, 3)) {
      const ex = resolve(t.exerciseId);
      if (!ex) continue;
      const target = nextTarget(t, ex.measure, recentSessions(later, t.exerciseId, template.id));
      next.push(`${ex.name}: ${target.reason}`);
    }
  }
  if (!next.length) next.push('Repite esta sesión intentando sumar una repetición en cada serie, o un poco de carga donde te sobraron repeticiones.');

  let score = Math.round(ratio * 8) + (prs.length ? 1 : 0) + (ratio === 1 ? 1 : 0);
  score = Math.min(10, Math.max(1, score));
  const headline =
    ratio === 1 && prs.length ? '¡Sesión completa y con récord! Así se avanza.' : ratio === 1 ? '¡Sesión completa! Constancia de la buena.' : ratio >= 0.7 ? '¡Buena sesión! Y con margen para completarla entera.' : 'Has venido y has entrenado: eso ya cuenta.';
  return { score, headline, good, watch, next };
}

/** Alternatives for an exercise: the routine's backups first, then the same group and way of measuring. */
export function alternativesFor(exerciseId: string, inSession: readonly string[], resolve: Resolve, subs?: readonly string[], limit = 6): string[] {
  const taken = new Set(inSession);
  const me = resolve(exerciseId);
  const out: string[] = [];
  for (const s of subs ?? []) if (!taken.has(s) && resolve(s) && !out.includes(s)) out.push(s);
  // The same movement first (a hinge for a hinge), then anything for the same muscle.
  for (const id of sameMovement(exerciseId)) if (out.length < limit && !taken.has(id) && resolve(id) && !out.includes(id)) out.push(id);
  if (me) {
    for (const e of EXERCISE_CATALOG) {
      if (out.length >= limit) break;
      if (e.id !== exerciseId && e.muscle === me.muscle && e.measure === me.measure && !taken.has(e.id) && !out.includes(e.id)) out.push(e.id);
    }
  }
  return out.slice(0, limit);
}

/** Moves the unfinished sets of an exercise to another one; logged sets stay where they were. */
export function swapOpenSets(exercises: readonly WorkoutExercise[], uid: string, to: string, makeUid: () => string): WorkoutExercise[] {
  const ex = exercises.find((e) => e.uid === uid);
  if (!ex) return [...exercises];
  const done = ex.sets.filter((s) => s.done);
  const open = ex.sets.filter((s) => !s.done);
  if (!done.length) return exercises.map((e) => (e.uid === uid ? { ...e, exerciseId: to, sets: e.sets.map((s) => ({ ...s, kg: undefined })), target: undefined, cue: undefined } : e));
  const idx = exercises.findIndex((e) => e.uid === uid);
  const moved: WorkoutExercise = { uid: makeUid(), exerciseId: to, restSec: ex.restSec, sets: open.map((s) => ({ ...s, uid: makeUid(), kg: undefined })) };
  const list = exercises.map((e) => (e.uid === uid ? { ...e, sets: done } : e));
  list.splice(idx + 1, 0, moved);
  return list;
}
