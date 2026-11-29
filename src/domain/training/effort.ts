import type { SetEntry, SetKind } from '../types';

/**
 * Effort per set, stored as RPE (6–10) and shown as RPE or as RIR
 * («repeticiones en reserva», 10 − RPE), as the person prefers.
 */

export type EffortScale = 'rpe' | 'rir';
export const EFFORT_SCALE_KEY = 'effortScale';
export const RPE_LEVELS = [6, 7, 8, 9, 10] as const;

export const effortTag = (rpe: number, scale: EffortScale) => (scale === 'rpe' ? `RPE ${rpe}` : `RIR ${rpe <= 6 ? '4+' : 10 - rpe}`);

export function effortLine(rpe: number): string {
  if (rpe >= 10) return 'No podías hacer ni una repetición más.';
  if (rpe >= 9) return 'Te quedaba 1 repetición.';
  if (rpe >= 8) return 'Te quedaban 2 repeticiones.';
  if (rpe >= 7) return 'Te quedaban 3 repeticiones.';
  return 'Te quedaban 4 o más: cómodo.';
}

/** Colour band for the chip: comfortable, solid, hard, all-out. */
export const effortTone = (rpe: number): 'easy' | 'mid' | 'hard' | 'max' => (rpe >= 10 ? 'max' : rpe >= 9 ? 'hard' : rpe >= 8 ? 'mid' : 'easy');

export const KIND_INFO: Record<SetKind, { short: string; label: string; help: string }> = {
  normal: { short: '', label: 'Normal', help: 'Serie de trabajo.' },
  warmup: { short: 'C', label: 'Calentamiento', help: 'No cuenta para el volumen ni las marcas.' },
  drop: { short: 'D', label: 'Descendente', help: 'Bajas el peso y sigues sin descansar.' },
  failure: { short: 'F', label: 'Al fallo', help: 'Hasta no poder hacer otra repetición con buena técnica.' },
  rest_pause: { short: 'RP', label: 'Rest-pause', help: 'Pausas de 10–20 s y sigues con el mismo peso.' },
};

const round = (kg: number) => Math.round(kg * 2) / 2;

/**
 * An ascending pyramid from the first set: reps 12-10-8-6 while the load
 * climbs about 7,5 % per step (rounded to 0,5 kg). Without a load, only the
 * reps change.
 */
export function pyramid(base: Pick<SetEntry, 'kg' | 'reps'>, steps = 4): Pick<SetEntry, 'kg' | 'reps'>[] {
  const reps = [12, 10, 8, 6, 5, 4].slice(0, Math.max(2, Math.min(6, steps)));
  return reps.map((r, i) => ({ reps: r, kg: base.kg ? round(base.kg * (1 + 0.075 * i)) : undefined }));
}
