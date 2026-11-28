import type { PlanProposal } from '../plan/proposal';

/**
 * The virtual coach. Everything it proposes is a closed list of change types
 * that the app checks and applies itself; nothing is written until the
 * person says yes, and every change can be undone.
 */

export type CoachTask = 'plan' | 'refine' | 'chat' | 'review' | 'debrief' | 'adapt' | 'import';

/** A change to the saved routines or the week. */
export type PlanChange =
  | { type: 'swap'; templateId: number; exerciseId: string; to: string; why: string }
  | { type: 'sets'; templateId: number; exerciseId: string; sets: number; why: string }
  | { type: 'reps'; templateId: number; exerciseId: string; repsMin: number; repsMax: number | null; why: string }
  | { type: 'rest'; templateId: number; exerciseId: string; restSec: number; why: string }
  | { type: 'add'; templateId: number; exerciseId: string; sets: number; repsMin: number | null; repsMax: number | null; durationSec: number | null; restSec: number; why: string }
  | { type: 'remove'; templateId: number; exerciseId: string; why: string }
  | { type: 'day'; weekday: number; templateId: number | null; why: string };

export type PlanChangeType = PlanChange['type'];

/** A change to the unfinished part of the session in progress. */
export type SessionChange =
  | { type: 'swap'; exerciseUid: string; to: string; why: string }
  | { type: 'sets'; exerciseUid: string; sets: number; why: string }
  | { type: 'reps'; exerciseUid: string; reps: number; why: string }
  | { type: 'weight'; exerciseUid: string; pct: number; why: string }
  | { type: 'skip'; exerciseUid: string; why: string }
  | { type: 'rest'; exerciseUid: string; restSec: number; why: string }
  | { type: 'add'; exerciseId: string; sets: number; reps: number | null; durationSec: number | null; why: string };

export interface Debrief {
  score: number;
  headline: string;
  good: string[];
  watch: string[];
  next: string[];
}

export type AdaptReason = 'pain' | 'busy' | 'time' | 'strong' | 'tired' | 'other';

export const ADAPT_REASONS: { id: AdaptReason; label: string }[] = [
  { id: 'pain', label: 'Me molesta algo' },
  { id: 'busy', label: 'Máquina ocupada' },
  { id: 'time', label: 'Voy con poco tiempo' },
  { id: 'strong', label: 'Me siento fuerte' },
  { id: 'tired', label: 'Voy sin energía' },
  { id: 'other', label: 'Otra cosa' },
];

export type ChatRole = 'user' | 'coach';

/** One line of the conversation, stored on the device. */
export interface CoachMessage {
  id?: number;
  role: ChatRole;
  /** What the line carries besides its text. */
  kind: 'text' | 'intake' | 'plan' | 'review' | 'debrief' | 'adapt' | 'error';
  text: string;
  proposal?: PlanProposal;
  changes?: PlanChange[];
  sessionChanges?: SessionChange[];
  /** Workout the adapt or debrief answer is about. */
  workoutId?: number;
  debrief?: Debrief;
  /** Indexes of changes the person applied, and when. */
  applied?: { at: number; indexes: number[] };
  /** True when the answer came from the on-device plan builder, not from the AI. */
  offline?: boolean;
  /** A bigger action the coach points to from a chat answer. */
  suggest?: 'create_plan' | 'review_plan' | 'debrief_last' | 'import_plan';
  /** Lines of an imported plan worth checking (low-confidence matches). */
  review?: { line: string; matched?: string }[];
  at: number;
}

export const CHANGE_LABEL: Record<PlanChangeType, string> = {
  swap: 'Cambiar ejercicio',
  sets: 'Series',
  reps: 'Repeticiones',
  rest: 'Descanso',
  add: 'Añadir ejercicio',
  remove: 'Quitar ejercicio',
  day: 'Día de la semana',
};
