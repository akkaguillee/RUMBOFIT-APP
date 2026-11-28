import { formatNumber } from '../units';
import type { ExerciseMeasure, ProgressionRule, SetEntry, TemplateExercise, Workout } from '../types';

/**
 * Next session's target for one exercise of a routine, worked out from what
 * was actually done last time. The rules are the classic ones:
 *
 * - double: reps climb inside the range; when every work set reaches the top,
 *   the load goes up and the reps go back to the bottom.
 * - linear: the load goes up whenever every set reaches its reps; three
 *   sessions in a row short of the target bring it down about 10 %.
 *
 * Missed reps never add load. Every target explains itself.
 */

export interface Target {
  kg?: number;
  reps?: number;
  durationSec?: number;
  /** One line: what to aim for and why. */
  reason: string;
  kind: 'start' | 'up' | 'reps' | 'hold' | 'deload';
}

const workSets = (sets: readonly SetEntry[]) => sets.filter((s) => s.done && (s.kind ?? 'normal') !== 'warmup');

const roundTo = (kg: number, step: number) => Math.max(0, Math.round(kg / step) * step);

/** Work sets of the last few sessions that trained this exercise, newest first. */
export function recentSessions(history: readonly Workout[], exerciseId: string, templateId?: number, take = 3): SetEntry[][] {
  const sorted = [...history]
    .filter((w) => w.status === 'completed')
    .sort((a, b) => b.date.localeCompare(a.date) || (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt));
  // Prefer sessions of the same routine; fall back to any session with the exercise.
  const same = templateId !== undefined ? sorted.filter((w) => w.templateId === templateId) : [];
  const pool = same.some((w) => w.exercises.some((e) => e.exerciseId === exerciseId)) ? same : sorted;
  const out: SetEntry[][] = [];
  for (const w of pool) {
    const ex = w.exercises.find((e) => e.exerciseId === exerciseId);
    if (!ex) continue;
    const sets = workSets(ex.sets);
    if (sets.length) out.push(sets);
    if (out.length >= take) break;
  }
  return out;
}

export function nextTarget(plan: TemplateExercise, measure: ExerciseMeasure, sessions: SetEntry[][], incKg = 2.5): Target {
  const rule: ProgressionRule = plan.progression ?? (plan.repsMax ? 'double' : 'none');
  const last = sessions[0];
  const fmt = (n: number) => formatNumber(n, n % 1 ? 1 : 0);

  if (measure === 'time') {
    const base = plan.durationSec ?? 30;
    if (!last) return { durationSec: base, kind: 'start', reason: `Empieza con ${base} s por serie.` };
    const best = Math.max(...last.map((s) => s.durationSec ?? 0));
    const all = last.length >= plan.sets && last.every((s) => (s.durationSec ?? 0) >= base);
    return all
      ? { durationSec: Math.max(base, best) + 5, kind: 'up', reason: `Aguantaste ${fmt(best)} s en todas las series: prueba 5 s más.` }
      : { durationSec: base, kind: 'hold', reason: `Repite ${base} s hasta completarlos en todas las series.` };
  }
  if (measure === 'distance_time') {
    return { durationSec: plan.durationSec, kind: last ? 'hold' : 'start', reason: 'Mantén un ritmo cómodo y constante.' };
  }

  const floor = plan.repsMin ?? plan.reps ?? 8;
  const top = plan.repsMax ?? plan.reps ?? floor;
  if (!last) {
    return {
      kg: plan.kg,
      reps: floor,
      kind: 'start',
      reason: plan.kg
        ? `Primera vez: ${fmt(plan.kg)} kg × ${floor}. Ajusta la carga si te sobran o faltan muchas repeticiones.`
        : `Primera vez: elige una carga con la que hagas ${floor} repeticiones dejando 2 o 3 en reserva.`,
    };
  }

  const kg = measure === 'weight_reps' ? Math.max(0, ...last.map((s) => s.kg ?? 0)) : undefined;
  const repsDone = last.map((s) => s.reps ?? 0);
  const minReps = Math.min(...repsDone);
  const enough = last.length >= plan.sets;

  if (measure === 'reps') {
    // Body weight: reps first, then a harder variation or another set.
    if (enough && minReps >= top) {
      return { reps: top, kind: 'up', reason: `Llegaste a ${top} en todas: es momento de una variante más difícil o de añadir una serie.` };
    }
    const target = Math.min(top, Math.max(floor, minReps + 1));
    return { reps: target, kind: target > minReps ? 'reps' : 'hold', reason: `La última vez hiciste ${repsDone.join(', ')}: busca ${target} en cada serie.` };
  }

  if (rule === 'none' || !kg) {
    return { kg: kg || plan.kg, reps: floor, kind: 'hold', reason: `Repite lo de la última vez: ${kg ? `${fmt(kg)} kg × ` : ''}${repsDone.join(', ')}.` };
  }

  if (rule === 'linear') {
    if (enough && minReps >= floor) {
      const up = roundTo(kg + incKg, 0.5);
      return { kg: up, reps: floor, kind: 'up', reason: `Completaste ${last.length} × ${floor} con ${fmt(kg)} kg: sube a ${fmt(up)} kg.` };
    }
    const missed = sessions.slice(0, 3).filter((s) => s.length < plan.sets || Math.min(...s.map((x) => x.reps ?? 0)) < floor).length;
    if (missed >= 3) {
      const down = roundTo(kg * 0.9, 2.5);
      return { kg: down, reps: floor, kind: 'deload', reason: `Tres sesiones sin completar ${floor} repeticiones: baja a ${fmt(down)} kg y vuelve a subir desde ahí.` };
    }
    return { kg, reps: floor, kind: 'hold', reason: `Repite ${fmt(kg)} kg hasta completar ${floor} repeticiones en todas las series.` };
  }

  // Double progression.
  if (enough && minReps >= top) {
    const up = roundTo(kg + incKg, 0.5);
    return { kg: up, reps: floor, kind: 'up', reason: `Hiciste ${top} en todas las series con ${fmt(kg)} kg: sube a ${fmt(up)} kg y vuelve a ${floor}.` };
  }
  const target = Math.min(top, Math.max(floor, minReps + 1));
  return {
    kg,
    reps: target,
    kind: target > minReps ? 'reps' : 'hold',
    reason: `Con ${fmt(kg)} kg hiciste ${repsDone.join(', ')}: busca ${target} en cada serie antes de subir peso (hasta ${top}).`,
  };
}

// ── Plates ───────────────────────────────────────────────────────────────

export const DEFAULT_PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];

export interface PlateLoad {
  perSide: number[];
  /** Weight that cannot be made with these plates (per side). */
  leftover: number;
  bar: number;
}

/** Plates on each side of the bar for a total load, largest first. */
export function platesFor(totalKg: number, barKg = 20, plates: readonly number[] = DEFAULT_PLATES): PlateLoad {
  let side = Math.max(0, (totalKg - barKg) / 2);
  const perSide: number[] = [];
  for (const p of [...plates].sort((a, b) => b - a)) {
    while (side + 1e-9 >= p) {
      perSide.push(p);
      side -= p;
    }
  }
  return { perSide, leftover: Math.round(side * 100) / 100, bar: barKg };
}

/** Warm-up ramp for a heavy compound lift: empty bar, then about 50, 70 and 85 %. */
export function warmupRamp(workKg: number, barKg = 20): { kg: number; reps: number }[] {
  if (workKg <= barKg + 10) return [{ kg: barKg, reps: 10 }];
  const steps: [number, number][] = [
    [0.5, 5],
    [0.7, 3],
    [0.85, 1],
  ];
  const out = [{ kg: barKg, reps: 10 }];
  for (const [pct, reps] of steps) {
    const kg = roundTo(workKg * pct, 2.5);
    if (kg > out[out.length - 1]!.kg && kg < workKg) out.push({ kg, reps });
  }
  return out;
}
