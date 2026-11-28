import { describe, expect, it } from 'vitest';
import { findCatalogExercise } from '../training/catalog';
import type { PlanDay, WorkoutExercise, WorkoutTemplate } from '../types';
import { applyPlanChanges, applySessionChanges, planChangeStale, validateDebrief, validatePlanChanges, validateSessionChanges } from './changes';
import { buildPayload, CATEGORIES } from './payload';

const knows = (id: string) => !!findCatalogExercise(id);
const templates: WorkoutTemplate[] = [
  {
    id: 1,
    name: 'Torso',
    muscleGroups: ['chest', 'back'],
    exercises: [
      { exerciseId: 'bench-press', sets: 3, reps: 8, repsMin: 8, repsMax: 12, restSec: 90 },
      { exerciseId: 'barbell-row', sets: 3, reps: 8, restSec: 90 },
    ],
    createdAt: 0,
    updatedAt: 0,
  },
];
const plan: PlanDay[] = [{ weekday: 0, label: 'Torso', muscleGroups: ['chest'], templateId: 1, rest: false }];
const state = { templates, plan };
let n = 0;
const make = { uid: () => `u${++n}` };

describe('plan changes', () => {
  it('accepts a closed list of changes that name real things', () => {
    const res = validatePlanChanges(
      [
        { type: 'swap', templateId: 1, exerciseId: 'barbell-row', to: 'seated-cable-row', why: 'La espalda baja se resiente con el remo libre.' },
        { type: 'sets', templateId: 1, exerciseId: 'bench-press', sets: 4, why: 'Completas todas las series con margen.' },
        { type: 'day', weekday: 3, templateId: 1, why: 'Repetir torso el jueves.' },
      ],
      state,
      knows,
    );
    expect(res.ok).toBe(true);
  });

  it('refuses invented types, unknown ids and missing reasons', () => {
    const res = validatePlanChanges(
      [
        { type: 'delete_everything', templateId: 1, why: 'x' },
        { type: 'swap', templateId: 1, exerciseId: 'bench-press', to: 'made-up', why: 'x' },
        { type: 'sets', templateId: 99, exerciseId: 'bench-press', sets: 4, why: 'x' },
        { type: 'sets', templateId: 1, exerciseId: 'bench-press', sets: 4, why: '' },
      ],
      state,
      knows,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors).toHaveLength(4);
  });

  it('applies changes to copies and greys out stale ones', () => {
    const changes = [
      { type: 'swap' as const, templateId: 1, exerciseId: 'barbell-row', to: 'seated-cable-row', why: 'x' },
      { type: 'reps' as const, templateId: 1, exerciseId: 'bench-press', repsMin: 6, repsMax: 10, why: 'x' },
      { type: 'day' as const, weekday: 3, templateId: 1, why: 'x' },
    ];
    const out = applyPlanChanges(changes, templates, plan, () => ({ label: 'Torso', muscleGroups: ['chest'] }));
    expect(out.templates[0]!.exercises.map((e) => e.exerciseId)).toEqual(['bench-press', 'seated-cable-row']);
    expect(out.templates[0]!.exercises[0]).toMatchObject({ repsMin: 6, repsMax: 10, reps: 6 });
    expect(out.plan[3]).toMatchObject({ templateId: 1, rest: false });
    expect(templates[0]!.exercises[1]!.exerciseId).toBe('barbell-row');
    expect(planChangeStale(changes[0]!, { templates: out.templates, plan: out.plan })).toMatch(/ya no está/);
  });
});

describe('session changes', () => {
  const exercises: WorkoutExercise[] = [
    {
      uid: 'a',
      exerciseId: 'squat',
      restSec: 120,
      sets: [
        { uid: 's1', kg: 100, reps: 5, done: true },
        { uid: 's2', kg: 100, reps: 5, done: false },
        { uid: 's3', kg: 100, reps: 5, done: false },
      ],
    },
    { uid: 'b', exerciseId: 'leg-press', restSec: 90, sets: [{ uid: 's4', kg: 120, reps: 10, done: false }] },
  ];

  it('never touches logged sets', () => {
    const res = validateSessionChanges(
      [
        { type: 'weight', exerciseUid: 'a', pct: -20, why: 'Molestia leve: baja la carga.' },
        { type: 'sets', exerciseUid: 'a', sets: 1, why: 'Poco tiempo.' },
        { type: 'swap', exerciseUid: 'b', to: 'hack-squat', why: 'Prensa ocupada.' },
      ],
      exercises,
      knows,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const out = applySessionChanges(res.value, exercises, make);
    expect(out[0]!.sets).toHaveLength(2);
    expect(out[0]!.sets[0]).toMatchObject({ kg: 100, done: true });
    expect(out[0]!.sets[1]).toMatchObject({ kg: 80, done: false });
    expect(out[1]!.exerciseId).toBe('hack-squat');
  });

  it('refuses swapping an exercise already started', () => {
    const res = validateSessionChanges([{ type: 'swap', exerciseUid: 'a', to: 'leg-press', why: 'x' }], exercises, knows);
    expect(res.ok).toBe(false);
  });

  it('skips the rest of an exercise', () => {
    const out = applySessionChanges([{ type: 'skip', exerciseUid: 'a', why: 'x' }, { type: 'skip', exerciseUid: 'b', why: 'x' }], exercises, make);
    expect(out).toHaveLength(1);
    expect(out[0]!.sets).toHaveLength(1);
  });
});

describe('debrief', () => {
  it('needs a score, a headline and a next step', () => {
    expect(validateDebrief({ score: 8, headline: 'Buena sesión', good: ['a'], watch: [], next: ['b'] }).ok).toBe(true);
    expect(validateDebrief({ score: 11, headline: '', next: [] }).ok).toBe(false);
  });
});

describe('payload', () => {
  it('sends only allowlisted fields and never the name or photo', () => {
    const profile = {
      id: 'me' as const,
      name: 'Alex Secreto',
      photo: 'data:image/jpeg;base64,xxx',
      sex: 'male' as const,
      age: 30,
      heightCm: 180,
      goal: 'gain' as const,
      activityLevel: 'moderate' as const,
      units: 'metric' as const,
      startDate: '2026-01-01',
      trainingDays: [0, 2, 4],
      waterGoalMl: 2000,
      stepsGoal: 8000,
      healthFlags: ['pregnancy' as const],
      createdAt: 0,
      updatedAt: 0,
    };
    const payload = buildPayload('chat', { today: '2026-11-28', profile, templates, plan, workouts: [], weights: [], custom: [], messages: [] });
    const json = JSON.stringify(payload);
    expect(json).not.toContain('Alex');
    expect(json).not.toContain('base64');
    expect(json).not.toContain('pregnancy');
    expect(CATEGORIES.length).toBeGreaterThan(3);
  });
});
