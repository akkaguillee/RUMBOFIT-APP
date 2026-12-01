import type { DateKey } from './dates';
import type { ProgressPhoto, WeightEntry } from './types';

/**
 * Progress photos: the four poses, how to stand for each, and the sessions
 * (one date, up to one photo per pose) used to compare and to export.
 */

export type PhotoPose = ProgressPhoto['pose'];

/** In the order they are taken: front, a side, back, the other side. */
export const PHOTO_POSES: readonly PhotoPose[] = ['front', 'side', 'back', 'side-right'];

export const POSE_LABEL: Record<PhotoPose, string> = {
  front: 'Frente',
  side: 'Lado',
  back: 'Espalda',
  'side-right': 'Otro lado',
};

/** How to stand, said to whoever is in the photo. */
export const POSE_HINT: Record<PhotoPose, string> = {
  front: 'De frente a la cámara, con los brazos un poco separados del cuerpo.',
  side: 'Gírate hacia tu derecha: tu costado izquierdo mira a la cámara.',
  back: 'De espaldas a la cámara, con los brazos un poco separados.',
  'side-right': 'Gírate hacia el otro lado: ahora tu costado derecho mira a la cámara.',
};

export const isPhotoPose = (v: unknown): v is PhotoPose => typeof v === 'string' && (PHOTO_POSES as readonly string[]).includes(v);

export interface PhotoSession {
  date: DateKey;
  /** The latest photo of each pose taken that day. */
  photos: Partial<Record<PhotoPose, ProgressPhoto>>;
}

/** Photos grouped by date, oldest first; a pose photographed twice in a day keeps the latest. */
export function photoSessions(photos: readonly ProgressPhoto[]): PhotoSession[] {
  const by = new Map<DateKey, PhotoSession>();
  for (const p of [...photos].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)) {
    const s = by.get(p.date) ?? { date: p.date, photos: {} };
    s.photos[p.pose] = p;
    by.set(p.date, s);
  }
  return [...by.values()];
}

/** The body weight on a photo's day: that day's, or the latest within the 7 days before. */
export function weightNear(weights: readonly WeightEntry[], date: DateKey): number | undefined {
  let best: WeightEntry | undefined;
  for (const w of weights) {
    if (w.date > date) continue;
    if (!best || w.date > best.date || (w.date === best.date && (w.createdAt ?? 0) > (best.createdAt ?? 0))) best = w;
  }
  if (!best) return undefined;
  const gap = (Date.parse(date) - Date.parse(best.date)) / 86_400_000;
  return gap <= 7 ? best.kg : undefined;
}
