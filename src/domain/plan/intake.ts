import type { MuscleGroup, Profile } from '../types';
import { ALL_KIT, type Kit } from './equipment';

/** The questionnaire behind a training plan (coach or plan builder). */
export type PlanGoal = 'strength' | 'muscle' | 'general' | 'fatloss' | 'endurance';
export type PlanExperience = 'new' | 'returning' | 'regular';
export type TrainingPlace = 'gym' | 'home' | 'outdoor' | 'mixed';

export interface PlanIntake {
  goal: PlanGoal;
  experience: PlanExperience;
  daysPerWeek: number;
  /** Monday-based weekday indexes (0 = lunes) that suit the person. */
  preferredDays: number[];
  sessionMin: number;
  place: TrainingPlace;
  equipment: Kit[];
  /** Muscle groups to give a little more attention. */
  focus: MuscleGroup[];
  /** Injuries, pain or movements to avoid, in the person's words. */
  limitations: string;
  likes: string;
  dislikes: string;
  notes: string;
  updatedAt: number;
}

export const GOAL_OPTIONS: { id: PlanGoal; title: string; sub: string }[] = [
  { id: 'strength', title: 'Ganar fuerza', sub: 'Cargas más altas y menos repeticiones.' },
  { id: 'muscle', title: 'Ganar músculo', sub: 'Volumen y progresión constante.' },
  { id: 'general', title: 'Estar en forma', sub: 'Entreno equilibrado y sostenible.' },
  { id: 'fatloss', title: 'Perder grasa', sub: 'Mantener la fuerza mientras afinas.' },
  { id: 'endurance', title: 'Resistencia', sub: 'Más repeticiones, menos descanso y cardio.' },
];

export const EXPERIENCE_OPTIONS: { id: PlanExperience; title: string; sub: string }[] = [
  { id: 'new', title: 'Empiezo ahora', sub: 'Primeros meses entrenando fuerza.' },
  { id: 'returning', title: 'Vuelvo tras un parón', sub: 'Conoces los ejercicios; toca recuperar el ritmo.' },
  { id: 'regular', title: 'Entreno con regularidad', sub: 'Llevas tiempo siendo constante.' },
];

export const PLACE_OPTIONS: { id: TrainingPlace; title: string; sub: string; kit: Kit[] }[] = [
  { id: 'gym', title: 'Gimnasio', sub: 'Máquinas, poleas, barras y mancuernas.', kit: ALL_KIT },
  { id: 'home', title: 'En casa', sub: 'Con lo que tengas a mano.', kit: [] },
  { id: 'outdoor', title: 'Al aire libre', sub: 'Parque, barras y tu propio cuerpo.', kit: ['pullup_bar', 'dip_bars'] },
  { id: 'mixed', title: 'Un poco de todo', sub: 'Gimnasio unos días y casa otros.', kit: ['dumbbells', 'bands', 'pullup_bar'] },
];

export const SESSION_LENGTHS = [30, 45, 60, 75, 90];

export const GOAL_LABEL: Record<PlanGoal, string> = Object.fromEntries(GOAL_OPTIONS.map((g) => [g.id, g.title])) as Record<PlanGoal, string>;
export const EXPERIENCE_LABEL: Record<PlanExperience, string> = Object.fromEntries(EXPERIENCE_OPTIONS.map((g) => [g.id, g.title])) as Record<
  PlanExperience,
  string
>;

/** The usual spread of training days for a count, Monday-based. */
export function defaultDays(count: number): number[] {
  const spreads: Record<number, number[]> = {
    1: [2],
    2: [1, 4],
    3: [0, 2, 4],
    4: [0, 1, 3, 4],
    5: [0, 1, 2, 4, 5],
    6: [0, 1, 2, 3, 4, 5],
    7: [0, 1, 2, 3, 4, 5, 6],
  };
  return spreads[Math.min(7, Math.max(1, Math.round(count)))]!;
}

const clampInt = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export const INTAKE_TEXT_MAX = 400;

/** First answers taken from the profile, so nobody types the same thing twice. */
export function intakeFromProfile(profile: Profile | undefined, saved?: Partial<PlanIntake>): PlanIntake {
  const days = profile?.trainingDays?.length ? [...profile.trainingDays].sort() : defaultDays(3);
  const goal: PlanGoal =
    profile?.goal === 'strength'
      ? 'strength'
      : profile?.goal === 'gain'
        ? 'muscle'
        : profile?.goal === 'lose'
          ? 'fatloss'
          : profile?.goal === 'fitness'
            ? 'general'
            : 'general';
  const exp = profile?.activity?.experience;
  const base: PlanIntake = {
    goal,
    experience: exp === 'advanced' || exp === 'intermediate' ? 'regular' : 'new',
    daysPerWeek: Math.min(6, Math.max(2, days.length || 3)),
    preferredDays: days,
    sessionMin: 60,
    place: 'gym',
    equipment: [...ALL_KIT],
    focus: [],
    limitations: '',
    likes: '',
    dislikes: '',
    notes: '',
    updatedAt: 0,
  };
  return saved ? normalizeIntake({ ...base, ...saved }) : base;
}

/** Clamps every answer to a valid value (answers also come from storage and imports). */
export function normalizeIntake(raw: Partial<PlanIntake> & Record<string, unknown>): PlanIntake {
  const goal = GOAL_OPTIONS.some((g) => g.id === raw.goal) ? (raw.goal as PlanGoal) : 'general';
  const experience = EXPERIENCE_OPTIONS.some((g) => g.id === raw.experience) ? (raw.experience as PlanExperience) : 'new';
  const place = PLACE_OPTIONS.some((g) => g.id === raw.place) ? (raw.place as TrainingPlace) : 'gym';
  const daysPerWeek = clampInt(raw.daysPerWeek, 1, 7, 3);
  const preferredDays = Array.isArray(raw.preferredDays)
    ? [...new Set(raw.preferredDays.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
    : defaultDays(daysPerWeek);
  const equipment = Array.isArray(raw.equipment) ? [...new Set(raw.equipment.filter((k): k is Kit => ALL_KIT.includes(k as Kit)))] : [];
  const focus = Array.isArray(raw.focus) ? [...new Set(raw.focus.filter((m): m is MuscleGroup => typeof m === 'string'))].slice(0, 4) : [];
  return {
    goal,
    experience,
    daysPerWeek,
    preferredDays,
    sessionMin: clampInt(raw.sessionMin, 20, 150, 60),
    place,
    equipment,
    focus,
    limitations: text(raw.limitations, INTAKE_TEXT_MAX),
    likes: text(raw.likes, INTAKE_TEXT_MAX),
    dislikes: text(raw.dislikes, INTAKE_TEXT_MAX),
    notes: text(raw.notes, INTAKE_TEXT_MAX),
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
  };
}

/**
 * Training days for the plan: the preferred days first; missing ones are
 * added spread out for recovery, extra ones are dropped. The count always wins.
 */
export function scheduleDays(intake: Pick<PlanIntake, 'daysPerWeek' | 'preferredDays'>): number[] {
  const n = Math.min(7, Math.max(1, intake.daysPerWeek));
  const chosen = [...new Set(intake.preferredDays)].sort();
  if (chosen.length === n) return chosen;
  if (chosen.length > n) {
    // Keep the most spread-out subset by walking the default spread.
    const ideal = defaultDays(n);
    const picked: number[] = [];
    for (const target of ideal) {
      const best = chosen
        .filter((d) => !picked.includes(d))
        .sort((a, b) => Math.abs(a - target) - Math.abs(b - target) || a - b)[0];
      if (best !== undefined) picked.push(best);
    }
    return picked.sort();
  }
  const days = [...chosen];
  for (const d of defaultDays(n)) {
    if (days.length >= n) break;
    if (!days.includes(d)) days.push(d);
  }
  for (let d = 0; days.length < n && d < 7; d++) if (!days.includes(d)) days.push(d);
  return days.sort();
}
