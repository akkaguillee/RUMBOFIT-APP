import { matchExercise, normalizeName, type Match } from '../plan/textImport';
import type { DateKey } from '../dates';
import type { MuscleGroup, SetKind } from '../types';

/**
 * Reads the workout history exported by other training apps, so switching to
 * RUMBO keeps every session, record and chart:
 *
 *   Strong       Date, Workout Name, Duration, Exercise Name, Set Order, Weight, Reps, Distance, Seconds, Notes, Workout Notes, RPE
 *   Hevy         title, start_time, end_time, description, exercise_title, superset_id, exercise_notes, set_index, set_type, weight_kg|weight_lbs, reps, distance_km|distance_miles, duration_seconds, rpe
 *   FitNotes     Date, Exercise, Category, Weight, Weight Unit, Reps, Distance, Distance Unit, Time, Comment
 *   FitNotes iOS Date, Exercise, Category, Weight (kg), Weight (lbs), Reps, Distance, Distance Unit, Time, Notes, Kind
 *
 * Exercise names (in English, often with the equipment in brackets) are
 * matched against RUMBO's catalogue; the rest become custom exercises.
 */

export type HistoryApp = 'Strong' | 'Hevy' | 'FitNotes';
export type WeightUnit = 'kg' | 'lb';

export interface ImportedSet {
  kg?: number;
  reps?: number;
  durationSec?: number;
  distanceKm?: number;
  kind: SetKind;
  rpe?: number;
}

export interface ImportedExercise {
  /** Name as written in the file. */
  name: string;
  /** Catalogue match, or null: it will be created as a custom exercise. */
  match: Match | null;
  /** FitNotes' category, mapped to a muscle group when it can be. */
  muscle?: MuscleGroup;
  sets: ImportedSet[];
  notes?: string;
}

export interface ImportedWorkout {
  date: DateKey;
  time?: string;
  name: string;
  durationSec?: number;
  notes?: string;
  exercises: ImportedExercise[];
}

export interface HistoryFile {
  app: HistoryApp;
  workouts: ImportedWorkout[];
  /** Rows that were not sets (rest timers, notes) or could not be read. */
  skipped: number;
  /** The file does not say whether weights are in kg or lb (Strong): the person picks. */
  unitUnknown: boolean;
}

export type HistoryError = 'empty' | 'unrecognised' | 'no-sets';

const LB = 0.45359237;
const MILE = 1.609344;

/** RFC 4180 CSV: quoted fields may hold commas, quotes and line breaks. Comma or semicolon. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.slice(0, src.search(/\r?\n/) === -1 ? undefined : src.search(/\r?\n/));
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = false;
      } else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cur);
      cur = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cur);
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
      cur = '';
    } else cur += c;
  }
  row.push(cur);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows.map((r) => r.map((f) => f.trim()));
}

const head = (h: string) => normalizeName(h).replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();

export function detectApp(header: readonly string[]): HistoryApp | null {
  const h = header.map(head);
  if (h.includes('exercise_title') || (h.includes('exercise title') && h.includes('set index'))) return 'Hevy';
  if (h.includes('exercise name') && h.includes('set order')) return 'Strong';
  if (h.includes('exercise') && (h.includes('category') || h.includes('weight unit') || h.includes('kind'))) return 'FitNotes';
  return null;
}

/** "1.234,5", "1,234.5", "62,5", "62.5" → number. Empty → undefined. */
export function readNumber(raw: string | undefined): number | undefined {
  const t = (raw ?? '').trim().replace(/\s/g, '');
  if (!t) return undefined;
  let s = t;
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (s.includes(',')) s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, '0');

/** "2024-01-05 18:30:00", "2024-01-05T18:30", "5 Jan 2024, 18:30", "Jan 5, 2024 6:30 PM", "05/01/2024" (day first). */
export function readDateTime(raw: string): { date: DateKey; time?: string } | null {
  const t = raw.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(t);
  if (m) return { date: `${m[1]}-${pad(+m[2]!)}-${pad(+m[3]!)}`, time: m[4] ? `${pad(+m[4])}:${m[5]}` : undefined };
  m = /^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})(?:,? (\d{1,2}):(\d{2}))?/.exec(t);
  if (m && MONTHS[m[2]!.toLowerCase()]) return { date: `${m[3]}-${pad(MONTHS[m[2]!.toLowerCase()]!)}-${pad(+m[1]!)}`, time: m[4] ? `${pad(+m[4])}:${m[5]}` : undefined };
  m = /^([A-Za-z]{3})[a-z]* (\d{1,2}),? (\d{4})(?:,? (\d{1,2}):(\d{2})\s*([AP]M)?)?/i.exec(t);
  if (m && MONTHS[m[1]!.toLowerCase()]) {
    let h = m[4] ? +m[4] : undefined;
    if (h !== undefined && m[6]) h = (h % 12) + (m[6].toUpperCase() === 'PM' ? 12 : 0);
    return { date: `${m[3]}-${pad(MONTHS[m[1]!.toLowerCase()]!)}-${pad(+m[2]!)}`, time: h !== undefined ? `${pad(h)}:${m[5]}` : undefined };
  }
  m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(t);
  if (m) return { date: `${m[3]}-${pad(+m[2]!)}-${pad(+m[1]!)}` };
  return null;
}

/** Strong's duration: seconds, or "1h 5m", "45m". */
function readDuration(raw: string | undefined): number | undefined {
  const t = (raw ?? '').trim();
  if (!t) return undefined;
  if (/^\d+$/.test(t)) return +t;
  const h = /(\d+)\s*h/.exec(t);
  const mi = /(\d+)\s*m(?!s)/.exec(t);
  const s = /(\d+)\s*s/.exec(t);
  const total = (h ? +h[1]! * 3600 : 0) + (mi ? +mi[1]! * 60 : 0) + (s ? +s[1]! : 0);
  return total || undefined;
}

/** "1:30", "01:02:03" or seconds. */
function readClock(raw: string | undefined): number | undefined {
  const t = (raw ?? '').trim();
  if (!t) return undefined;
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(+t);
  const parts = t.split(':').map(Number);
  if (parts.some((p) => !Number.isFinite(p))) return undefined;
  return parts.reduce((a, p) => a * 60 + p, 0) || undefined;
}

const CATEGORY: Record<string, MuscleGroup> = {
  chest: 'chest',
  back: 'back',
  shoulders: 'shoulders',
  biceps: 'biceps',
  triceps: 'triceps',
  arms: 'biceps',
  legs: 'quads',
  quads: 'quads',
  hamstrings: 'hamstrings',
  glutes: 'glutes',
  calves: 'calves',
  abs: 'core',
  core: 'core',
  cardio: 'cardio',
  forearms: 'forearms',
};

/** "Bench Press (Barbell)" → "Bench Press" for matching; the brackets only name the equipment. */
const cleanName = (n: string) => n.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();

export interface ParseOptions {
  /** Unit for files that do not say (Strong). */
  unit?: WeightUnit;
  /** The person's own exercises, matched before the catalogue. */
  library?: readonly { id: string; name: string }[];
}

export function parseHistory(text: string, opts: ParseOptions = {}): HistoryFile | { error: HistoryError } {
  const rows = parseCsv(text);
  if (rows.length < 2) return { error: 'empty' };
  const header = rows[0]!;
  const app = detectApp(header);
  if (!app) return { error: 'unrecognised' };
  const cols = header.map(head);
  const col = (...names: string[]) => {
    for (const n of names) {
      const i = cols.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '') : '');

  const matches = new Map<string, Match | null>();
  const matchFor = (name: string) => {
    if (!matches.has(name)) {
      const clean = cleanName(name);
      const own = opts.library?.length ? matchExercise(name, { extra: opts.library, minScore: 0.85 }) : null;
      matches.set(name, own ?? matchExercise(name, { minScore: 0.72 }) ?? matchExercise(clean, { minScore: 0.72 }));
    }
    return matches.get(name)!;
  };

  const workouts = new Map<string, ImportedWorkout>();
  let skipped = 0;
  let unitUnknown = false;
  const workoutFor = (key: string, init: () => ImportedWorkout) => {
    let w = workouts.get(key);
    if (!w) {
      w = init();
      workouts.set(key, w);
    }
    return w;
  };
  const exerciseFor = (w: ImportedWorkout, name: string, muscle?: MuscleGroup) => {
    let e = w.exercises.at(-1);
    // Consecutive rows of the same exercise belong together; the same exercise later in the session is another block.
    if (!e || e.name !== name) {
      e = { name, match: matchFor(name), muscle, sets: [] };
      w.exercises.push(e);
    }
    return e;
  };

  if (app === 'Strong') {
    const c = {
      date: col('date'),
      name: col('workout name'),
      dur: col('duration'),
      ex: col('exercise name'),
      order: col('set order'),
      w: col('weight'),
      reps: col('reps'),
      dist: col('distance'),
      secs: col('seconds'),
      notes: col('notes'),
      wnotes: col('workout notes'),
      rpe: col('rpe'),
    };
    unitUnknown = true;
    const factor = opts.unit === 'lb' ? LB : 1;
    for (const r of rows.slice(1)) {
      const when = readDateTime(get(r, c.date));
      const order = get(r, c.order).toUpperCase();
      const kind: SetKind | null = /^\d+$/.test(order) ? 'normal' : order === 'W' ? 'warmup' : order === 'D' ? 'drop' : order === 'F' ? 'failure' : null;
      const exName = get(r, c.ex);
      if (!when || !kind || !exName) {
        skipped++;
        continue;
      }
      const w = workoutFor(`${get(r, c.date)}|${get(r, c.name)}`, () => ({
        date: when.date,
        time: when.time,
        name: get(r, c.name) || 'Entreno importado',
        durationSec: readDuration(get(r, c.dur)),
        notes: get(r, c.wnotes) || undefined,
        exercises: [],
      }));
      const e = exerciseFor(w, exName);
      const kg = readNumber(get(r, c.w));
      e.sets.push(cleanSet({ kind, kg: kg !== undefined ? kg * factor : undefined, reps: readNumber(get(r, c.reps)), durationSec: readNumber(get(r, c.secs)), distanceKm: kmFrom(readNumber(get(r, c.dist))), rpe: readNumber(get(r, c.rpe)) }));
      const note = get(r, c.notes);
      if (note && !e.notes) e.notes = note;
    }
  } else if (app === 'Hevy') {
    const lbs = col('weight_lbs', 'weight lbs') >= 0 && col('weight_kg', 'weight kg') < 0;
    const miles = col('distance_miles', 'distance miles') >= 0 && col('distance_km', 'distance km') < 0;
    const c = {
      title: col('title'),
      start: col('start_time', 'start time'),
      end: col('end_time', 'end time'),
      desc: col('description'),
      ex: col('exercise_title', 'exercise title'),
      exNotes: col('exercise_notes', 'exercise notes'),
      type: col('set_type', 'set type'),
      w: col('weight_kg', 'weight kg', 'weight_lbs', 'weight lbs'),
      reps: col('reps'),
      dist: col('distance_km', 'distance km', 'distance_miles', 'distance miles'),
      secs: col('duration_seconds', 'duration seconds'),
      rpe: col('rpe'),
    };
    for (const r of rows.slice(1)) {
      const when = readDateTime(get(r, c.start));
      const exName = get(r, c.ex);
      if (!when || !exName) {
        skipped++;
        continue;
      }
      const end = readDateTime(get(r, c.end));
      const w = workoutFor(`${get(r, c.start)}|${get(r, c.title)}`, () => ({
        date: when.date,
        time: when.time,
        name: get(r, c.title) || 'Entreno importado',
        durationSec: end?.time && when.time && end.date === when.date ? minutesBetween(when.time, end.time) * 60 || undefined : undefined,
        notes: get(r, c.desc) || undefined,
        exercises: [],
      }));
      const e = exerciseFor(w, exName);
      const type = get(r, c.type).toLowerCase();
      const kind: SetKind = type === 'warmup' ? 'warmup' : type === 'dropset' ? 'drop' : type === 'failure' ? 'failure' : 'normal';
      const kg = readNumber(get(r, c.w));
      const dist = readNumber(get(r, c.dist));
      e.sets.push(cleanSet({ kind, kg: kg !== undefined ? (lbs ? kg * LB : kg) : undefined, reps: readNumber(get(r, c.reps)), durationSec: readNumber(get(r, c.secs)), distanceKm: dist !== undefined ? (miles ? dist * MILE : dist) : undefined, rpe: readNumber(get(r, c.rpe)) }));
      const note = get(r, c.exNotes);
      if (note && !e.notes) e.notes = note;
    }
  } else {
    const c = {
      date: col('date'),
      ex: col('exercise'),
      cat: col('category'),
      w: col('weight'),
      wKg: col('weight kg', 'weight kgs'),
      wLb: col('weight lbs'),
      unit: col('weight unit'),
      reps: col('reps'),
      dist: col('distance'),
      distUnit: col('distance unit'),
      time: col('time'),
      notes: col('comment', 'notes'),
    };
    for (const r of rows.slice(1)) {
      const when = readDateTime(get(r, c.date));
      const exName = get(r, c.ex);
      if (!when || !exName) {
        skipped++;
        continue;
      }
      const w = workoutFor(when.date, () => ({ date: when.date, name: 'Entreno', exercises: [] }));
      const e = exerciseFor(w, exName, CATEGORY[normalizeName(get(r, c.cat))]);
      let kg = readNumber(get(r, c.wKg));
      if (kg === undefined && c.wLb >= 0) {
        const lb = readNumber(get(r, c.wLb));
        kg = lb !== undefined ? lb * LB : undefined;
      }
      if (kg === undefined && c.w >= 0) {
        const v = readNumber(get(r, c.w));
        kg = v !== undefined ? (/lb/i.test(get(r, c.unit)) ? v * LB : v) : undefined;
      }
      const d = readNumber(get(r, c.dist));
      const du = get(r, c.distUnit).toLowerCase();
      const distanceKm = d === undefined ? undefined : du.startsWith('mi') ? d * MILE : du === 'm' ? d / 1000 : d;
      e.sets.push(cleanSet({ kind: 'normal', kg, reps: readNumber(get(r, c.reps)), durationSec: readClock(get(r, c.time)), distanceKm }));
      const note = get(r, c.notes);
      if (note && !e.notes) e.notes = note;
    }
  }

  const list = [...workouts.values()]
    .map((w) => ({ ...w, exercises: w.exercises.filter((e) => e.sets.length) }))
    .filter((w) => w.exercises.length)
    .sort((a, b) => `${a.date} ${a.time ?? ''}`.localeCompare(`${b.date} ${b.time ?? ''}`));
  if (!list.length) return { error: 'no-sets' };
  return { app, workouts: list, skipped, unitUnknown };
}

function kmFrom(v: number | undefined): number | undefined {
  return v === undefined || v <= 0 ? undefined : v;
}

function minutesBetween(a: string, b: string): number {
  const [ah, am] = a.split(':').map(Number);
  const [bh, bm] = b.split(':').map(Number);
  return Math.max(0, bh! * 60 + bm! - (ah! * 60 + am!));
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

function cleanSet(s: ImportedSet): ImportedSet {
  const out: ImportedSet = { kind: s.kind };
  if (s.kg !== undefined && s.kg > 0 && s.kg < 1000) out.kg = round(s.kg, 2);
  if (s.reps !== undefined && s.reps > 0 && s.reps < 1000) out.reps = Math.round(s.reps);
  if (s.durationSec !== undefined && s.durationSec > 0 && s.durationSec < 86_400) out.durationSec = Math.round(s.durationSec);
  if (s.distanceKm !== undefined && s.distanceKm > 0 && s.distanceKm < 1000) out.distanceKm = round(s.distanceKm, 3);
  if (s.rpe !== undefined && s.rpe >= 6 && s.rpe <= 10) out.rpe = Math.round(s.rpe * 2) / 2;
  return out;
}

/** How an unknown exercise is measured, from what its sets carry. */
export function measureOf(sets: readonly ImportedSet[]): 'weight_reps' | 'reps' | 'time' | 'distance_time' {
  if (sets.some((s) => s.distanceKm)) return 'distance_time';
  if (sets.some((s) => s.kg)) return 'weight_reps';
  if (sets.some((s) => s.reps)) return 'reps';
  if (sets.some((s) => s.durationSec)) return 'time';
  return 'weight_reps';
}
