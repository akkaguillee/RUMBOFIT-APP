import type { WeeklyCheckin } from './checkin';
import { startOfWeek, type DateKey } from './dates';
import type { DayNote, Workout } from './types';

/**
 * The training diary: every finished session with its note (and the notes on
 * its exercises), the day notes and the weekly review, grouped by week,
 * newest first. A search keeps only what mentions the words.
 */

export interface JournalDay {
  date: DateKey;
  sessions: Workout[];
  note?: DayNote;
}

export interface JournalWeek {
  week: DateKey;
  checkin?: WeeklyCheckin;
  days: JournalDay[];
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

function sessionText(w: Workout, nameOf: (id: string) => string): string {
  return [w.name, w.notes ?? '', ...w.exercises.flatMap((e) => (e.notes ? [nameOf(e.exerciseId), e.notes] : []))].join(' ');
}

export function buildJournal(
  workouts: readonly Workout[],
  notes: readonly DayNote[],
  checkins: readonly WeeklyCheckin[],
  nameOf: (id: string) => string,
  query = '',
): JournalWeek[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  const matches = (text: string) => words.every((w) => norm(text).includes(w));
  const searching = words.length > 0;

  const days = new Map<DateKey, JournalDay>();
  const day = (date: DateKey) => {
    let d = days.get(date);
    if (!d) days.set(date, (d = { date, sessions: [] }));
    return d;
  };
  for (const w of workouts) {
    if (w.status !== 'completed') continue;
    if (searching && !matches(sessionText(w, nameOf))) continue;
    day(w.date).sessions.push(w);
  }
  for (const n of notes) {
    if (!n.text.trim()) continue;
    if (searching && !matches(n.text)) continue;
    day(n.date).note = n;
  }

  const weeks = new Map<DateKey, JournalWeek>();
  const week = (key: DateKey) => {
    let w = weeks.get(key);
    if (!w) weeks.set(key, (w = { week: key, days: [] }));
    return w;
  };
  for (const d of days.values()) {
    d.sessions.sort((a, b) => a.startedAt - b.startedAt);
    week(startOfWeek(d.date)).days.push(d);
  }
  for (const c of checkins) {
    if (searching && !matches(c.note ?? '')) continue;
    week(c.week).checkin = c;
  }
  return [...weeks.values()]
    .map((w) => ({ ...w, days: w.days.sort((a, b) => b.date.localeCompare(a.date)) }))
    .sort((a, b) => b.week.localeCompare(a.week));
}
