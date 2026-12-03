import { diffDays, formatDate, startOfWeek, type DateKey } from './dates';
import type { ProgressPhoto, Units, WeightEntry } from './types';
import { formatWeight } from './units';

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

/** How long ago a session was, in the words people use: «Esta semana», «Hace 2 semanas», «Hace 3 meses». */
export function agoText(date: DateKey, today: DateKey): string {
  if (date === today) return 'Hoy';
  const weeks = Math.round(diffDays(startOfWeek(date), startOfWeek(today)) / 7);
  if (weeks <= 0) return 'Esta semana';
  if (weeks === 1) return 'La semana pasada';
  if (weeks < 9) return `Hace ${weeks} semanas`;
  const [y1, m1] = date.split('-').map(Number) as [number, number];
  const [y2, m2] = today.split('-').map(Number) as [number, number];
  const months = (y2 - y1) * 12 + (m2 - m1);
  if (months < 12) return `Hace ${months} meses`;
  const years = Math.floor(months / 12);
  return years === 1 ? 'Hace un año' : `Hace ${years} años`;
}

/** «4 semanas», «10 días»: the time between the first and the last session. */
export function spanText(days: number): string {
  if (days < 14) return days === 1 ? '1 día' : `${days} días`;
  if (days < 70) return `${Math.round(days / 7)} semanas`;
  const months = Math.round(days / 30.44);
  return months === 1 ? '1 mes' : `${months} meses`;
}

export const PHOTO_MOTTOS = [
  'Lo que hoy cuesta, mañana se nota.',
  'Constancia antes que perfección.',
  'Cada foto es una prueba de que sigues aquí.',
  'Tu único rival es quien eras ayer.',
  'Paso a paso también se llega lejos.',
  'No es suerte: es todo lo que has currado.',
];

export interface PrintPhotoSession {
  date: DateKey;
  /** «3 de noviembre de 2026». */
  label: string;
  /** «3 nov». */
  short: string;
  /** «Hace 2 semanas». */
  ago: string;
  /** Days since the first session in the PDF. */
  day: number;
  /** Body weight that day (or the week before), when it was logged. */
  weight?: string;
  photos: Partial<Record<PhotoPose, ProgressPhoto>>;
}

export interface PrintablePhotos {
  title: string;
  owner?: string;
  /** Today, written out. */
  date: string;
  /** Oldest first. */
  sessions: PrintPhotoSession[];
  /** The poses photographed at least once, in their usual order. */
  poses: PhotoPose[];
  /** Before and after, per pose: its first and its last session (poses with two or more). */
  pairs: { pose: PhotoPose; before: PrintPhotoSession; after: PrintPhotoSession; days: number }[];
  /** Chips on the cover. */
  facts: string[];
  motto: string;
}

/**
 * What the evolution PDF shows: the chosen sessions with their dates, how
 * long ago, the weight logged around each one, before and after per pose and
 * a motto. Only real photos and logged weights; nothing is filled in.
 */
export function printablePhotos(
  sessions: readonly PhotoSession[],
  opts: { weights: readonly WeightEntry[]; units: Units; owner?: string; today: DateKey },
): PrintablePhotos {
  const list = [...sessions].sort((a, b) => a.date.localeCompare(b.date));
  const first = list[0]?.date ?? opts.today;
  const out: PrintPhotoSession[] = list.map((s) => {
    const kg = weightNear(opts.weights, s.date);
    return {
      date: s.date,
      label: formatDate.long(s.date),
      short: formatDate.dayMonth(s.date),
      ago: agoText(s.date, opts.today),
      day: diffDays(first, s.date),
      weight: kg === undefined ? undefined : formatWeight(kg, opts.units),
      photos: s.photos,
    };
  });
  const poses = PHOTO_POSES.filter((p) => out.some((s) => s.photos[p]));
  const pairs = poses.flatMap((pose) => {
    const withPose = out.filter((s) => s.photos[pose]);
    if (withPose.length < 2) return [];
    const before = withPose[0]!;
    const after = withPose[withPose.length - 1]!;
    return [{ pose, before, after, days: diffDays(before.date, after.date) }];
  });
  const shots = out.reduce((n, s) => n + Object.keys(s.photos).length, 0);
  const facts = [
    out.length === 1 ? '1 sesión' : `${out.length} sesiones`,
    shots === 1 ? '1 foto' : `${shots} fotos`,
  ];
  const last = out[out.length - 1];
  if (last && last.day > 0) facts.push(spanText(last.day));
  const w1 = out[0]?.weight;
  const w2 = last?.weight;
  if (out.length > 1 && w1 && w2) facts.push(`${w1.replace(/ (kg|lb)$/, '')} → ${w2}`);
  const seed = out.length + first.split('-').reduce((n, x) => n + Number(x), 0);
  return {
    title: 'Tu evolución',
    owner: opts.owner?.trim() || undefined,
    date: formatDate.long(opts.today),
    sessions: out,
    poses,
    pairs,
    facts,
    motto: PHOTO_MOTTOS[seed % PHOTO_MOTTOS.length]!,
  };
}

/** «evolucion-2026-12-01-rumbo.pdf». */
export const photosPdfName = (today: DateKey) => `evolucion-${today}-rumbo.pdf`;
