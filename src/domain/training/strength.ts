import type { Sex, Workout } from '../types';
import { exerciseRecords } from './stats';

/**
 * Strength levels and the balance between the main lifts, from the person's
 * own estimated 1RM (Epley) and body weight. The levels are orientative
 * references from common strength standards (1RM ÷ body weight); they are
 * never presented as a measurement or a diagnosis.
 */

export const LEVELS = ['Principiante', 'Novato', 'Intermedio', 'Avanzado', 'Élite'] as const;
export type Level = (typeof LEVELS)[number];

export interface StrengthLift {
  exerciseId: string;
  name: string;
  /** Body-weight multiples to reach each level, men and women. */
  male: [number, number, number, number, number];
  female: [number, number, number, number, number];
  /** Expected size relative to the deadlift in a balanced lifter. */
  balance: number;
}

export const STRENGTH_LIFTS: StrengthLift[] = [
  { exerciseId: 'squat', name: 'Sentadilla', male: [0.75, 1.25, 1.5, 2.25, 2.75], female: [0.5, 0.75, 1.25, 1.5, 2], balance: 0.85 },
  { exerciseId: 'bench-press', name: 'Press banca', male: [0.5, 0.75, 1.25, 1.75, 2], female: [0.25, 0.5, 0.75, 1, 1.5], balance: 0.65 },
  { exerciseId: 'deadlift', name: 'Peso muerto', male: [1, 1.5, 2, 2.5, 3], female: [0.5, 1, 1.25, 1.75, 2.5], balance: 1 },
  { exerciseId: 'overhead-press', name: 'Press militar', male: [0.4, 0.55, 0.8, 1.1, 1.4], female: [0.2, 0.35, 0.5, 0.75, 1], balance: 0.42 },
  { exerciseId: 'barbell-row', name: 'Remo con barra', male: [0.5, 0.75, 1, 1.5, 1.75], female: [0.25, 0.4, 0.65, 0.9, 1.2], balance: 0.55 },
];

export interface LiftLevel {
  exerciseId: string;
  name: string;
  oneRepMax: number;
  /** 1RM ÷ body weight. */
  ratio: number;
  /** Null below the first level, or when sex is not given. */
  level: Level | null;
  /** Share of the way to the next level, 0–1. */
  progress: number;
  next?: { level: Level; kg: number };
  /** Where the estimate comes from ("80 kg × 5"). */
  from?: string;
}

const round = (kg: number, step = 2.5) => Math.ceil(kg / step) * step;

export function liftLevels(workouts: readonly Workout[], bodyKg: number | undefined, sex: Sex): LiftLevel[] {
  if (!bodyKg || bodyKg <= 0) return [];
  const out: LiftLevel[] = [];
  for (const l of STRENGTH_LIFTS) {
    const rec = exerciseRecords(workouts as Workout[], l.exerciseId).est1RM;
    if (!rec) continue;
    const ratio = rec.value / bodyKg;
    const table = sex === 'female' ? l.female : sex === 'male' ? l.male : null;
    let level: Level | null = null;
    let progress = 0;
    let next: LiftLevel['next'];
    if (table) {
      const reached = table.filter((t) => ratio >= t).length;
      level = reached ? LEVELS[reached - 1]! : null;
      if (reached < table.length) {
        const from = reached ? table[reached - 1]! : 0;
        const to = table[reached]!;
        progress = Math.max(0, Math.min(1, (ratio - from) / (to - from)));
        next = { level: LEVELS[reached]!, kg: Math.max(2.5, round(to * bodyKg - rec.value)) };
      } else progress = 1;
    }
    out.push({ exerciseId: l.exerciseId, name: l.name, oneRepMax: rec.value, ratio, level, progress, next, from: rec.detail });
  }
  return out;
}

export interface BalanceItem {
  exerciseId: string;
  name: string;
  /** Against what the other lifts suggest: 1 = in line, 0.8 = 20 % behind. */
  score: number;
}

export interface Balance {
  items: BalanceItem[];
  /** The lift furthest behind, when it is clearly behind (more than 12 %). */
  weakest?: BalanceItem;
  /** One sentence for the person. */
  note: string;
}

/**
 * Compares each lift with what the others suggest (all scaled to a
 * deadlift-equivalent). Needs at least three lifts to say anything.
 */
export function liftBalance(levels: readonly LiftLevel[]): Balance | null {
  if (levels.length < 3) return null;
  const scaled = levels.map((l) => ({ l, eq: l.oneRepMax / STRENGTH_LIFTS.find((s) => s.exerciseId === l.exerciseId)!.balance }));
  const items = scaled.map(({ l, eq }) => {
    const others = scaled.filter((s) => s.l !== l);
    const expected = others.reduce((a, s) => a + s.eq, 0) / others.length;
    return { exerciseId: l.exerciseId, name: l.name, score: eq / expected };
  });
  const weakest = [...items].sort((a, b) => a.score - b.score)[0]!;
  const behind = weakest.score < 0.88;
  const bench = items.find((i) => i.exerciseId === 'bench-press');
  const row = items.find((i) => i.exerciseId === 'barbell-row');
  let note: string;
  if (behind) note = `Tu ${weakest.name.toLowerCase()} va un ${Math.round((1 - weakest.score) * 100)} % por detrás de lo que sugieren tus otros levantamientos: dale prioridad unas semanas.`;
  else if (bench && row && row.score < bench.score - 0.15) note = 'Empujas bastante más de lo que tiras: suma algo de remo para equilibrar hombros y espalda.';
  else note = 'Tus levantamientos van equilibrados entre sí. ¡Así da gusto!';
  return { items, weakest: behind ? weakest : undefined, note };
}
