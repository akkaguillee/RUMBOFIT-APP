import { addDays, startOfWeek, weekdayIndex, type DateKey } from './dates';
import { formatNumber } from './units';
import type { GoalType, PlanDay, WeightEntry, Workout } from './types';

/**
 * The weekly review: how the person slept, their energy and stress (1–5),
 * next to what the app already knows about the week (sessions done against
 * planned, body-weight change). Rumbi reads it and says what to do next; the
 * AI coach gets the numbers too (never the note) when the person allows it.
 */

export type Score = 1 | 2 | 3 | 4 | 5;

export interface WeeklyCheckin {
  id?: number;
  /** Monday of the week reviewed. */
  week: DateKey;
  sleep: Score;
  energy: Score;
  stress: Score;
  /** Aches, wins, anything: stays on the device. */
  note?: string;
  /** The week as it was when saved. */
  sessionsDone: number;
  sessionsPlanned: number;
  weightAvg?: number;
  /** Against the previous week's average, kg. */
  weightChange?: number;
  createdAt: number;
  updatedAt: number;
}

export const SCORE_LABELS: Record<'sleep' | 'energy' | 'stress', [string, string, string, string, string]> = {
  sleep: ['Fatal', 'Poco', 'Normal', 'Bien', 'Genial'],
  energy: ['Sin pilas', 'Baja', 'Normal', 'Buena', 'A tope'],
  stress: ['Nada', 'Poco', 'Normal', 'Bastante', 'Mucho'],
};

const isScore = (v: unknown): v is Score => v === 1 || v === 2 || v === 3 || v === 4 || v === 5;
export const validScore = isScore;

/**
 * The week to review on a day: from Friday it's this week; Monday to
 * Thursday, the week that just ended.
 */
export function reviewWeekFor(today: DateKey): DateKey {
  const monday = startOfWeek(today);
  return weekdayIndex(today) >= 4 ? monday : addDays(monday, -7);
}

const inWeek = (date: DateKey, week: DateKey) => date >= week && date <= addDays(week, 6);
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);

export interface WeekFacts {
  sessionsDone: number;
  sessionsPlanned: number;
  weightAvg?: number;
  weightChange?: number;
}

/** What the app knows about a week, from the person's own records. */
export function weekFacts(week: DateKey, workouts: readonly Workout[], plan: readonly PlanDay[], weights: readonly WeightEntry[], trainingDays = 0): WeekFacts {
  const sessionsDone = new Set(workouts.filter((w) => w.status === 'completed' && inWeek(w.date, week)).map((w) => w.date)).size;
  const planned = plan.filter((d) => !d.rest).length;
  const thisWeek = avg(weights.filter((w) => inWeek(w.date, week)).map((w) => w.kg));
  const lastWeek = avg(weights.filter((w) => inWeek(w.date, addDays(week, -7))).map((w) => w.kg));
  return {
    sessionsDone,
    sessionsPlanned: planned || trainingDays,
    weightAvg: thisWeek === undefined ? undefined : Math.round(thisWeek * 10) / 10,
    weightChange: thisWeek !== undefined && lastWeek !== undefined ? Math.round((thisWeek - lastWeek) * 10) / 10 : undefined,
  };
}

export interface RumbiReview {
  headline: string;
  lines: string[];
  /** What next week should look like. */
  next: 'lighter' | 'same' | 'push';
}

const kg = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${formatNumber(Math.abs(n), 1)} kg`;

/**
 * Rumbi's read of the week. Kind and direct: it celebrates, never scolds,
 * and only suggests a lighter week when sleep, energy or stress say so.
 */
export function rumbiReview(c: Pick<WeeklyCheckin, 'sleep' | 'energy' | 'stress' | 'sessionsDone' | 'sessionsPlanned' | 'weightChange'>, earlier: readonly WeeklyCheckin[], goal?: GoalType): RumbiReview {
  const lines: string[] = [];
  const planned = c.sessionsPlanned;
  const ratio = planned ? c.sessionsDone / planned : c.sessionsDone > 0 ? 1 : 0;
  let headline: string;
  if (planned && c.sessionsDone >= planned) headline = `¡Semana completa! ${c.sessionsDone} de ${planned} sesiones. Qué máquina.`;
  else if (ratio >= 0.6) headline = `${c.sessionsDone} de ${planned} sesiones: buena semana, ¡sigue así!`;
  else if (c.sessionsDone > 0) headline = `${c.sessionsDone} ${c.sessionsDone === 1 ? 'sesión' : 'sesiones'} esta semana. Cuesta a veces, y has venido: eso cuenta.`;
  else headline = 'Esta semana no hubo entreno. Tranqui: la que viene, empezamos con una.';

  const tired = c.sleep <= 2 && c.energy <= 2;
  const dropping = earlier.length >= 2 && earlier.slice(0, 2).every((e) => e.energy > c.energy) && c.energy <= 3;
  if (c.sleep <= 2) lines.push('Has dormido poco: es donde se recupera el músculo. Intenta adelantar la hora de ir a la cama esta semana.');
  if (c.stress >= 4) lines.push('Con el estrés alto, entrena igual pero sin apurar las últimas series. Moverte también ayuda a soltarlo.');
  if (dropping) lines.push('Tu energía lleva unas semanas bajando. Ojo a eso.');

  if (c.weightChange !== undefined) {
    const ch = c.weightChange;
    if (goal === 'lose') {
      if (ch < 0) lines.push(`Tu peso medio baja (${kg(ch)}): vas en buena dirección.`);
      else if (ch > 0.4) lines.push(`Tu peso medio sube (${kg(ch)}). Una semana no dice mucho: mira la tendencia antes de cambiar nada.`);
    } else if (goal === 'gain') {
      if (ch > 0) lines.push(`Tu peso medio sube (${kg(ch)}): justo lo que buscas.`);
      else if (ch < -0.3) lines.push(`Tu peso medio baja (${kg(ch)}). Si quieres ganar músculo, revisa que comas suficiente.`);
    } else if (Math.abs(ch) >= 0.5) lines.push(`Tu peso medio cambió ${kg(ch)} respecto a la semana pasada.`);
  }

  let next: RumbiReview['next'] = 'same';
  if (tired || dropping || (c.energy <= 2 && c.stress >= 4)) {
    next = 'lighter';
    lines.push('La semana que viene, más suave: menos series y sin ir al límite. Recuperas y vuelves más fuerte.');
  } else if (c.energy >= 4 && c.sleep >= 3 && ratio >= 0.8) {
    next = 'push';
    lines.push('Vienes fuerte: intenta sumar una repetición o un poco de carga en los básicos.');
  } else if (!lines.length) lines.push('Todo en orden. Misma idea la semana que viene: constancia de la buena.');
  return { headline, lines, next };
}

/** What the AI coach reads of the last reviews: numbers only, never the note. */
export function checkinsForCoach(checkins: readonly WeeklyCheckin[], take = 4) {
  return [...checkins]
    .sort((a, b) => b.week.localeCompare(a.week))
    .slice(0, take)
    .map((c) => ({
      week: c.week,
      sleep: c.sleep,
      energy: c.energy,
      stress: c.stress,
      sessionsDone: c.sessionsDone,
      sessionsPlanned: c.sessionsPlanned,
      weightChangeKg: c.weightChange,
    }));
}

export function isCheckin(r: Record<string, unknown>): boolean {
  return (
    typeof r.week === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(r.week) &&
    isScore(r.sleep) &&
    isScore(r.energy) &&
    isScore(r.stress) &&
    (r.note === undefined || typeof r.note === 'string') &&
    Number.isInteger(r.sessionsDone) &&
    Number.isInteger(r.sessionsPlanned) &&
    (r.weightAvg === undefined || typeof r.weightAvg === 'number') &&
    (r.weightChange === undefined || typeof r.weightChange === 'number') &&
    typeof r.createdAt === 'number' &&
    typeof r.updatedAt === 'number'
  );
}
