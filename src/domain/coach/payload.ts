import { checkinsForCoach, type WeeklyCheckin } from '../checkin';
import { addDays, type DateKey } from '../dates';
import type { PlanIntake } from '../plan/intake';
import { estimateOneRepMax } from '../training/stats';
import type { Exercise, PlanDay, Profile, SetEntry, WeightEntry, Workout, WorkoutTemplate } from '../types';
import type { AdaptReason, CoachMessage } from './types';

/**
 * What the coach is sent, built field by field from an allowlist: nothing is
 * spread or passed through, so a field added to a record later cannot leave
 * the device by accident. The consent screen is rendered from CATEGORIES,
 * the same list this file builds from.
 *
 * Never sent: name, photo, notes on days, food, water, steps, health flags,
 * achievements, settings, or anything about other people.
 */

// 2: the weekly review joined the data the coach reads.
export const CONSENT_VERSION = 2;

export const CATEGORIES: { id: string; title: string; detail: string }[] = [
  { id: 'answers', title: 'Tus respuestas al coach', detail: 'Objetivo, experiencia, días, tiempo, material y las limitaciones o preferencias que escribas.' },
  { id: 'profile', title: 'Datos básicos', detail: 'Edad, sexo y altura, para ajustar cargas y volumen. Nunca tu nombre ni tu foto.' },
  { id: 'plan', title: 'Tu plan', detail: 'Tus rutinas, ejercicios, series, repeticiones, descansos y días de la semana.' },
  { id: 'training', title: 'Tus entrenamientos', detail: 'Series registradas (peso, repeticiones, tiempo y esfuerzo), duración y récords de las últimas 8 semanas.' },
  { id: 'bodyweight', title: 'Tu peso corporal', detail: 'Tus pesajes de las últimas 8 semanas y tu peso objetivo.' },
  { id: 'checkins', title: 'Tu revisión semanal', detail: 'Cómo has dormido, tu energía y tu estrés (del 1 al 5), las sesiones hechas y el cambio de peso de las últimas 4 semanas. Nunca lo que escribas en ella.' },
  { id: 'chat', title: 'Lo que escribas', detail: 'Tus mensajes al coach y sus últimas respuestas, para que entienda la conversación.' },
];

export const NEVER_SENT = 'Nunca se envían tu nombre, tu foto, tus comidas, el agua, los pasos, tus notas ni tus datos de salud.';

const WINDOW_DAYS = 56;
const FULL_SESSIONS = 6;
const MAX_SESSIONS = 30;

type Resolve = (id: string) => Exercise | undefined;

const r1 = (n: number) => Math.round(n * 10) / 10;

function ageOf(p: Profile, today: DateKey): number | undefined {
  if (!p.age) return undefined;
  if (!p.ageRecordedOn) return p.age;
  const years = Math.floor((Date.parse(today) - Date.parse(p.ageRecordedOn)) / (365.25 * 864e5));
  return p.age + Math.max(0, years);
}

export function profilePart(p: Profile | undefined, today: DateKey) {
  if (!p) return undefined;
  return {
    age: ageOf(p, today),
    sex: p.sex === 'unspecified' ? undefined : p.sex,
    heightCm: p.heightCm,
    appGoal: p.goal,
    experience: p.activity?.experience,
  };
}

export function intakePart(i: PlanIntake | undefined) {
  if (!i) return undefined;
  return {
    goal: i.goal,
    experience: i.experience,
    daysPerWeek: i.daysPerWeek,
    preferredDays: i.preferredDays,
    sessionMin: i.sessionMin,
    place: i.place,
    equipment: i.equipment,
    focus: i.focus,
    limitations: i.limitations,
    likes: i.likes,
    dislikes: i.dislikes,
    notes: i.notes,
  };
}

export function planPart(templates: readonly WorkoutTemplate[], plan: readonly PlanDay[]) {
  return {
    routines: templates.map((t) => ({
      id: t.id!,
      name: t.name,
      muscles: t.muscleGroups,
      exercises: t.exercises.map((e) => ({
        id: e.exerciseId,
        sets: e.sets,
        reps: e.reps,
        repsMin: e.repsMin,
        repsMax: e.repsMax,
        durationSec: e.durationSec,
        restSec: e.restSec,
        kg: e.kg,
        progression: e.progression,
      })),
    })),
    /** Monday-based: routine id per day, null for rest. */
    week: Array.from({ length: 7 }, (_, i) => {
      const d = plan.find((p) => p.weekday === i);
      return d && !d.rest && d.templateId !== undefined ? d.templateId : null;
    }),
  };
}

const setLine = (s: SetEntry) => {
  const parts: string[] = [];
  if (s.kg) parts.push(`${r1(s.kg)}kg`);
  if (s.reps) parts.push(`${s.reps}`);
  if (s.durationSec) parts.push(`${s.durationSec}s`);
  if (s.distanceKm) parts.push(`${r1(s.distanceKm)}km`);
  let line = parts.join('x') || '—';
  if (s.kind && s.kind !== 'normal') line += ` ${s.kind}`;
  if (s.rpe) line += ` RPE${s.rpe}`;
  if (!s.done) line += ' (no hecha)';
  return line;
};

export function trainingPart(workouts: readonly Workout[], today: DateKey) {
  const from = addDays(today, -WINDOW_DAYS);
  const done = workouts
    .filter((w) => w.status === 'completed' && w.date >= from && w.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, MAX_SESSIONS);
  const sessions = done.map((w, i) => ({
    date: w.date,
    name: w.name,
    routineId: w.templateId,
    minutes: Math.round(w.durationSec / 60),
    rpe: w.rpe,
    exercises: w.exercises.map((e) =>
      i < FULL_SESSIONS
        ? { id: e.exerciseId, sets: e.sets.map(setLine) }
        : { id: e.exerciseId, done: `${e.sets.filter((s) => s.done).length}/${e.sets.length}`, top: topSet(e.sets) },
    ),
  }));
  const perWeek = Array.from({ length: 8 }, (_, k) => {
    const start = addDays(today, -7 * (k + 1) + 1);
    const end = addDays(today, -7 * k);
    return done.filter((w) => w.date >= start && w.date <= end).length;
  }).reverse();
  return { windowDays: WINDOW_DAYS, sessionsPerWeek: perWeek, sessions };
}

function topSet(sets: readonly SetEntry[]): string | undefined {
  const work = sets.filter((s) => s.done && (s.kind ?? 'normal') !== 'warmup');
  const best = work.sort((a, b) => (b.kg ?? 0) - (a.kg ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0];
  return best ? setLine(best) : undefined;
}

/** Estimated 1RM of the most trained lifts: best of the last 4 weeks against the 4 before. */
export function recordsPart(workouts: readonly Workout[], today: DateKey) {
  const recent = addDays(today, -28);
  const before = addDays(today, -56);
  const stats = new Map<string, { n: number; recent: number; before: number }>();
  for (const w of workouts) {
    if (w.status !== 'completed' || w.date < before) continue;
    for (const e of w.exercises) {
      for (const s of e.sets) {
        if (!s.done || (s.kind ?? 'normal') === 'warmup' || !s.kg || !s.reps) continue;
        const est = estimateOneRepMax(s.kg, s.reps);
        if (!est) continue;
        const cur = stats.get(e.exerciseId) ?? { n: 0, recent: 0, before: 0 };
        cur.n++;
        if (w.date >= recent) cur.recent = Math.max(cur.recent, est);
        else cur.before = Math.max(cur.before, est);
        stats.set(e.exerciseId, cur);
      }
    }
  }
  return [...stats.entries()]
    .sort((a, b) => b[1].n - a[1].n)
    .slice(0, 10)
    .map(([id, s]) => ({
      id,
      e1rmRecent: s.recent ? r1(s.recent) : undefined,
      e1rmBefore: s.before ? r1(s.before) : undefined,
      trendPct: s.recent && s.before ? r1(((s.recent - s.before) / s.before) * 100) : undefined,
    }));
}

export function bodyweightPart(weights: readonly WeightEntry[], profile: Profile | undefined, today: DateKey) {
  const from = addDays(today, -WINDOW_DAYS);
  const byDay = new Map<string, number>();
  for (const w of [...weights].sort((a, b) => a.date.localeCompare(b.date))) {
    if (w.date >= from && w.date <= today && !byDay.has(w.date)) byDay.set(w.date, w.kg);
  }
  const series = [...byDay.entries()].map(([date, kg]) => ({ date, kg: r1(kg) }));
  if (!series.length && !profile?.goalWeightKg) return undefined;
  return { series, goalKg: profile?.goalWeightKg };
}

/** The user's own exercises (the catalog is already on the server). */
export function customLibrary(custom: readonly Exercise[]) {
  return custom.slice(0, 120).map((e) => ({ id: e.id, name: e.name, muscle: e.muscle, measure: e.measure, equipment: e.equipment }));
}

export function conversationPart(messages: readonly CoachMessage[]) {
  return messages
    .filter((m) => m.kind !== 'error' && m.text)
    .slice(-8)
    .map((m) => ({ who: m.role, text: m.text.slice(0, 600) }));
}

export function sessionPart(w: Workout, resolve: Resolve) {
  return {
    name: w.name,
    exercises: w.exercises.map((e) => ({
      uid: e.uid,
      id: e.exerciseId,
      name: resolve(e.exerciseId)?.name,
      restSec: e.restSec,
      sets: e.sets.map((s) => ({ v: setLine({ ...s, done: true }), done: s.done })),
    })),
  };
}

export interface PayloadInput {
  today: DateKey;
  profile?: Profile;
  intake?: PlanIntake;
  templates: readonly WorkoutTemplate[];
  plan: readonly PlanDay[];
  workouts: readonly Workout[];
  weights: readonly WeightEntry[];
  custom: readonly Exercise[];
  messages: readonly CoachMessage[];
  checkins?: readonly WeeklyCheckin[];
}

export interface CoachRequest {
  task: 'plan' | 'refine' | 'chat' | 'review' | 'debrief' | 'adapt' | 'import';
  /** What the person wrote: a question, a refinement or a pasted plan. */
  text?: string;
  /** The proposal being refined. */
  proposal?: unknown;
  adapt?: { reason: AdaptReason; exerciseUid?: string };
  payload: Record<string, unknown>;
}

/** Everything the coach may read for a task, and nothing else. */
export function buildPayload(task: CoachRequest['task'], d: PayloadInput, extra: { workout?: Workout; resolve?: Resolve } = {}): Record<string, unknown> {
  const base: Record<string, unknown> = {
    meta: { today: d.today, lang: 'es', units: 'kg' },
    profile: profilePart(d.profile, d.today),
    intake: intakePart(d.intake),
    customExercises: customLibrary(d.custom),
  };
  if (task === 'plan' || task === 'import') return base;
  base.conversation = conversationPart(d.messages);
  if (task === 'refine') return base;
  base.plan = planPart(d.templates, d.plan);
  base.training = trainingPart(d.workouts, d.today);
  if (task === 'chat' || task === 'review') {
    base.records = recordsPart(d.workouts, d.today);
    base.bodyweight = bodyweightPart(d.weights, d.profile, d.today);
    const checkins = checkinsForCoach(d.checkins ?? []);
    if (checkins.length) base.checkins = checkins;
  }
  if ((task === 'debrief' || task === 'adapt') && extra.workout && extra.resolve) base.session = sessionPart(extra.workout, extra.resolve);
  return base;
}
