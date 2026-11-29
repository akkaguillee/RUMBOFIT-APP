import { describe, expect, it } from 'vitest';
import { DEFAULT_SCHEDULE, moveSession, nextInRotation, normalizeSchedule, planForDate, type PlanSchedule } from './schedule';
import type { PlanDay, Workout, WorkoutTemplate } from '../types';

const tpl = (id: number, name: string): WorkoutTemplate => ({ id, name, muscleGroups: ['chest'], exercises: [], createdAt: 1, updatedAt: 1 });
const done = (templateId: number, date: string, startedAt: number): Workout => ({
  id: startedAt,
  name: 'x',
  date,
  status: 'completed',
  templateId,
  muscleGroups: [],
  exercises: [],
  startedAt,
  accumulatedSec: 0,
  durationSec: 0,
  createdAt: 1,
  updatedAt: 1,
});
const templates = [tpl(1, 'A'), tpl(2, 'B'), tpl(3, 'C')];
// 2026-06-01 is a Monday.
const plan: PlanDay[] = [{ weekday: 0, label: 'Pecho', muscleGroups: ['chest'], templateId: 1, rest: false }];

describe('schedule: week, rotation and moved sessions', () => {
  it('follows the weekly plan by weekday', () => {
    expect(planForDate('2026-06-01', plan, DEFAULT_SCHEDULE, templates, [])?.label).toBe('Pecho');
    expect(planForDate('2026-06-02', plan, DEFAULT_SCHEDULE, templates, [])).toBeUndefined();
  });

  it('rotates A, B, C after the last one trained, on any day', () => {
    const rot: PlanSchedule = { ...DEFAULT_SCHEDULE, mode: 'rotation', rotation: [1, 2, 3] };
    expect(nextInRotation([1, 2, 3], [])).toBe(1);
    expect(nextInRotation([1, 2, 3], [done(1, '2026-06-01', 10), done(2, '2026-06-02', 20)])).toBe(3);
    expect(nextInRotation([1, 2, 3], [done(3, '2026-06-03', 30)])).toBe(1);
    expect(planForDate('2026-06-04', plan, rot, templates, [done(1, '2026-06-01', 10)])?.label).toBe('B');
    // Trained B today: today stays B (done), not C.
    expect(planForDate('2026-06-04', plan, rot, templates, [done(1, '2026-06-01', 10), done(2, '2026-06-04', 40)])?.label).toBe('B');
  });

  it('moves a session to another date without touching the plan', () => {
    const moved = moveSession(DEFAULT_SCHEDULE, '2026-06-01', '2026-06-03', plan[0]!, '2026-06-01');
    expect(planForDate('2026-06-01', plan, moved, templates, [])?.rest).toBe(true);
    expect(planForDate('2026-06-03', plan, moved, templates, [])).toMatchObject({ label: 'Pecho', templateId: 1, rest: false });
    expect(planForDate('2026-06-08', plan, moved, templates, [])?.label).toBe('Pecho');
  });

  it('reads stored settings defensively', () => {
    expect(normalizeSchedule(null)).toEqual(DEFAULT_SCHEDULE);
    expect(normalizeSchedule({ mode: 'rotation', rotation: [1, 'x', 2] })).toEqual({ mode: 'rotation', rotation: [1, 2], overrides: {} });
  });
});
