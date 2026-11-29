import type { DateKey } from '../dates';
import type { MeasurementEntry } from '../types';

/** The tape measurements RUMBO tracks, in the order they are shown. */
export type MeasureKey = 'waistCm' | 'hipCm' | 'chestCm' | 'armCm' | 'thighCm' | 'neckCm' | 'bodyFatPct';

export interface MeasureDef {
  key: MeasureKey;
  label: string;
  /** How to take it, shown under the field. */
  how: string;
  unit: 'cm' | '%';
  min: number;
  max: number;
}

export const MEASURES: readonly MeasureDef[] = [
  { key: 'waistCm', label: 'Cintura', how: 'A la altura del ombligo, sin apretar y al soltar el aire.', unit: 'cm', min: 30, max: 250 },
  { key: 'hipCm', label: 'Cadera', how: 'Por la parte más ancha de los glúteos.', unit: 'cm', min: 40, max: 250 },
  { key: 'chestCm', label: 'Pecho', how: 'A la altura de los pezones, con los brazos relajados.', unit: 'cm', min: 40, max: 250 },
  { key: 'armCm', label: 'Brazo', how: 'Por la parte más ancha del bíceps, con el brazo relajado.', unit: 'cm', min: 10, max: 80 },
  { key: 'thighCm', label: 'Muslo', how: 'Por la parte más ancha, de pie y con el peso repartido.', unit: 'cm', min: 20, max: 120 },
  { key: 'neckCm', label: 'Cuello', how: 'Justo por debajo de la nuez.', unit: 'cm', min: 20, max: 70 },
  { key: 'bodyFatPct', label: 'Grasa corporal', how: 'El valor de tu báscula o de una medición profesional. RUMBO no lo calcula.', unit: '%', min: 2, max: 70 },
];

export const measureDef = (key: MeasureKey) => MEASURES.find((m) => m.key === key)!;

/** Problem with a typed value, or null. */
export function measureError(key: MeasureKey, value: number | null): string | null {
  if (value === null) return null;
  const d = measureDef(key);
  if (!Number.isFinite(value) || value < d.min || value > d.max) return `${d.label}: entre ${d.min} y ${d.max} ${d.unit}.`;
  return null;
}

export interface Point {
  date: DateKey;
  value: number;
}

/** Values of one measure by date (oldest first). */
export function seriesOf(entries: readonly MeasurementEntry[], key: MeasureKey): Point[] {
  return entries
    .filter((e) => typeof e[key] === 'number')
    .map((e) => ({ date: e.date, value: e[key] as number }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface MeasureSummary {
  latest: Point;
  first: Point;
  /** Change since the first value. */
  sinceFirst: number;
  /** Change since the value before the latest, if any. */
  sincePrevious?: number;
  /** Left to the goal (negative: the goal is below the latest value). */
  toGoal?: number;
}

export function summarize(points: readonly Point[], goal?: number): MeasureSummary | null {
  if (!points.length) return null;
  const latest = points[points.length - 1]!;
  const first = points[0]!;
  const prev = points.length > 1 ? points[points.length - 2]! : undefined;
  return {
    latest,
    first,
    sinceFirst: round1(latest.value - first.value),
    sincePrevious: prev ? round1(latest.value - prev.value) : undefined,
    toGoal: goal !== undefined ? round1(goal - latest.value) : undefined,
  };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Waist-to-height ratio. A widely used screening reference: keeping the
 * waist under half the height (below 0.5) is associated with lower
 * cardiometabolic risk. Orientative, never a diagnosis.
 */
export function waistToHeight(waistCm: number, heightCm: number): number | null {
  if (!(waistCm > 0) || !(heightCm > 0)) return null;
  return Math.round((waistCm / heightCm) * 100) / 100;
}
