import { describe, expect, it } from 'vitest';
import type { WeeklyCheckin } from './checkin';
import { buildJournal } from './journal';
import type { DayNote, Workout } from './types';

const w = (date: string, name: string, notes?: string, exNote?: string): Workout =>
  ({
    id: Math.random(),
    name,
    date,
    status: 'completed',
    startedAt: Date.parse(date),
    durationSec: 3600,
    notes,
    exercises: [{ uid: 'u', exerciseId: 'squat', restSec: 90, notes: exNote, sets: [] }],
  }) as unknown as Workout;
const note = (date: string, text: string): DayNote => ({ date, text, updatedAt: 0 });
const checkin = (week: string, n?: string) => ({ week, sleep: 2, energy: 3, stress: 4, note: n, sessionsDone: 1, sessionsPlanned: 3, createdAt: 0, updatedAt: 0 }) as WeeklyCheckin;
const nameOf = () => 'Sentadilla';

describe('training diary', () => {
  const sessions = [w('2026-11-24', 'Pierna', 'Me molestó la rodilla'), w('2026-11-26', 'Torso'), w('2026-11-17', 'Pierna', undefined, 'Profundidad mejor que nunca')];
  const notes = [note('2026-11-25', 'Dormí fatal'), note('2026-11-18', '   ')];

  it('groups sessions, day notes and reviews by week, newest first', () => {
    const j = buildJournal(sessions, notes, [checkin('2026-11-23', 'Semana dura')], nameOf);
    expect(j.map((x) => x.week)).toEqual(['2026-11-23', '2026-11-16']);
    expect(j[0]!.days.map((d) => d.date)).toEqual(['2026-11-26', '2026-11-25', '2026-11-24']);
    expect(j[0]!.checkin?.note).toBe('Semana dura');
    expect(j[0]!.days[1]!.note?.text).toBe('Dormí fatal');
    // Blank day notes are left out.
    expect(j[1]!.days.every((d) => !d.note)).toBe(true);
  });

  it('searches every note, accents and case aside', () => {
    expect(buildJournal(sessions, notes, [], nameOf, 'RODILLA').flatMap((x) => x.days.flatMap((d) => d.sessions.map((s) => s.name)))).toEqual(['Pierna']);
    expect(buildJournal(sessions, notes, [], nameOf, 'profundidad')[0]!.week).toBe('2026-11-16');
    expect(buildJournal(sessions, notes, [], nameOf, 'dormi')[0]!.days[0]!.note?.text).toBe('Dormí fatal');
    expect(buildJournal(sessions, notes, [checkin('2026-11-23', 'Semana dura')], nameOf, 'dura')[0]!.checkin).toBeTruthy();
    expect(buildJournal(sessions, notes, [], nameOf, 'nada de esto')).toEqual([]);
  });
});
