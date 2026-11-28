import { describe, expect, it } from 'vitest';
import { findCatalogExercise } from '../training/catalog';
import { canDo, CATALOG_KIT_IDS } from './equipment';
import { buildPlan, readLimitations } from './generator';
import { defaultDays, normalizeIntake, scheduleDays, type PlanIntake } from './intake';
import { DEFAULT_PLATES, nextTarget, platesFor, warmupRamp } from './progression';
import { routineMinutes, validateProposal, trainingDaysOf } from './proposal';
import { fileToProposal, planToFile, printablePlan } from './share';
import { STARTER_PLANS } from './starters';
import { matchExercise, parseExerciseLine, parsePlanText } from './textImport';
import { EXERCISE_CATALOG } from '../training/catalog';
import type { WorkoutTemplate } from '../types';

const knows = (id: string) => !!findCatalogExercise(id);
const intake = (over: Partial<PlanIntake> = {}): PlanIntake =>
  normalizeIntake({ goal: 'muscle', experience: 'regular', daysPerWeek: 4, preferredDays: [0, 1, 3, 4], sessionMin: 60, place: 'gym', equipment: ['barbell', 'dumbbells', 'machines', 'cables', 'bench', 'pullup_bar'], ...over });

describe('equipment', () => {
  it('knows what every catalog exercise needs', () => {
    expect(CATALOG_KIT_IDS.sort()).toEqual(EXERCISE_CATALOG.map((e) => e.id).sort());
  });
  it('body weight needs nothing and a barbell lift needs a barbell', () => {
    expect(canDo('push-up', [])).toBe(true);
    expect(canDo('squat', ['dumbbells'])).toBe(false);
    expect(canDo('goblet-squat', ['kettlebell'])).toBe(true);
  });
});

describe('schedule', () => {
  it('keeps the preferred days when the count matches', () => {
    expect(scheduleDays({ daysPerWeek: 3, preferredDays: [1, 3, 5] })).toEqual([1, 3, 5]);
  });
  it('fills missing days and drops extra ones, the count always wins', () => {
    expect(scheduleDays({ daysPerWeek: 4, preferredDays: [0] })).toHaveLength(4);
    expect(scheduleDays({ daysPerWeek: 2, preferredDays: [0, 1, 2, 3, 4] })).toHaveLength(2);
    expect(defaultDays(3)).toEqual([0, 2, 4]);
  });
});

describe('plan builder', () => {
  it('builds a valid plan for every day count and goal', () => {
    for (let days = 1; days <= 7; days++) {
      for (const goal of ['strength', 'muscle', 'general', 'fatloss', 'endurance'] as const) {
        const p = buildPlan(intake({ daysPerWeek: days, preferredDays: defaultDays(days), goal }));
        expect(trainingDaysOf(p)).toHaveLength(days);
        const check = validateProposal(p, { knows });
        expect(check.ok, JSON.stringify(!check.ok && check.errors)).toBe(true);
        for (const r of p.routines) {
          expect(r.exercises.length).toBeGreaterThanOrEqual(3);
          for (const e of r.exercises) expect(e.why).toBeTruthy();
        }
      }
    }
  });

  it('only uses exercises the equipment allows', () => {
    const p = buildPlan(intake({ equipment: [], place: 'home', daysPerWeek: 3, preferredDays: [0, 2, 4] }));
    for (const r of p.routines) for (const e of r.exercises) expect(canDo(e.exerciseId, [])).toBe(true);
  });

  it('fits the session length', () => {
    const p = buildPlan(intake({ sessionMin: 30, daysPerWeek: 3, preferredDays: [0, 2, 4] }));
    for (const r of p.routines) expect(routineMinutes(r)).toBeLessThanOrEqual(40);
  });

  it('keeps out what a limitation loads and says why', () => {
    const p = buildPlan(intake({ limitations: 'Me duele la rodilla derecha al bajar' }));
    const ids = p.routines.flatMap((r) => r.exercises.map((e) => e.exerciseId));
    expect(ids).not.toContain('squat');
    expect(ids).not.toContain('lunge');
    expect(p.summary).toMatch(/rodilla/);
    expect(p.summary).toMatch(/profesional/);
    expect(readLimitations('lumbalgia, hernia discal').avoid.has('deadlift')).toBe(true);
  });

  it('respects dislikes', () => {
    const p = buildPlan(intake({ dislikes: 'odio el press militar' }));
    expect(p.routines.flatMap((r) => r.exercises.map((e) => e.exerciseId))).not.toContain('overhead-press');
  });

  it('starter plans are valid', () => {
    for (const s of STARTER_PLANS) {
      const p = s.build();
      expect(validateProposal(p, { knows }).ok).toBe(true);
      expect(trainingDaysOf(p)).toHaveLength(s.days);
    }
  });
});

describe('proposal validation', () => {
  it('rejects unknown exercises and days pointing nowhere', () => {
    const res = validateProposal(
      { name: 'X', week: ['a', null, null, null, null, null, 'zz'], routines: [{ key: 'a', name: 'A', exercises: [{ exerciseId: 'nope', sets: 3, restSec: 60 }] }] },
      { knows },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.join(' ')).toMatch(/nope/);
      expect(res.errors.join(' ')).toMatch(/zz/);
    }
  });
  it('accepts new exercises declared in the proposal', () => {
    const res = validateProposal(
      {
        name: 'X',
        week: ['a', null, null, null, null, null, null],
        routines: [{ key: 'a', name: 'A', exercises: [{ exerciseId: 'new:x1', sets: 3, reps: 10, restSec: 60 }] }],
        newExercises: [{ key: 'x1', name: 'Remo en anillas', muscle: 'back', measure: 'reps' }],
      },
      { knows },
    );
    expect(res.ok).toBe(true);
  });
});

describe('text import', () => {
  it('reads the usual ways of writing an exercise', () => {
    expect(parseExerciseLine('Press banca 4x8 60kg')).toMatchObject({ name: 'Press banca', sets: 4, reps: 8, kg: 60 });
    expect(parseExerciseLine('- Dominadas 3x6-8')).toMatchObject({ sets: 3, reps: 6, repsMax: 8 });
    expect(parseExerciseLine('Plancha 3 x 45 s')).toMatchObject({ sets: 3, durationSec: 45 });
    expect(parseExerciseLine('Sentadilla - 3 series de 10')).toMatchObject({ sets: 3, reps: 10 });
    expect(parseExerciseLine('Remo con barra: 4 × 10 @ 50 kg, descanso 90 s')).toMatchObject({ name: 'Remo con barra', sets: 4, reps: 10, kg: 50, restSec: 90 });
  });

  it('matches Spanish and English names to the library', () => {
    expect(matchExercise('sentadillas')?.id).toBe('squat');
    expect(matchExercise('Bench press')?.id).toBe('bench-press');
    expect(matchExercise('jalón al pecho')?.id).toBe('lat-pulldown');
    expect(matchExercise('peso muerto rumano')?.id).toBe('romanian-deadlift');
  });

  it('turns a pasted plan into routines on their weekdays', () => {
    const res = parsePlanText(`Lunes: Pecho y tríceps
Press banca 4x8 60kg
Aperturas en polea 3x12
Fondos en paralelas 3x10

Miércoles - Espalda
Dominadas 4x6-8
Remo con barra 4x10
Pájaros 3x15

Viernes: Pierna
Sentadilla 5x5 80kg
Prensa 3x12
Curl femoral 3x12
Saltos al cajón con giro 3x8`);
    expect(res.proposal).not.toBeNull();
    const p = res.proposal!;
    expect(p.routines.map((r) => r.name)).toEqual(['Pecho y tríceps', 'Espalda', 'Pierna']);
    expect(p.week[0]).toBe('r1');
    expect(p.week[2]).toBe('r2');
    expect(p.week[4]).toBe('r3');
    expect(p.routines[0]!.exercises[0]).toMatchObject({ exerciseId: 'bench-press', sets: 4, reps: 8, kg: 60 });
    expect(p.newExercises).toHaveLength(1);
    expect(validateProposal(p, { knows }).ok).toBe(true);
  });

  it('reads a spreadsheet', () => {
    const res = parsePlanText(`Día;Ejercicio;Series;Repeticiones;Peso
Día A;Sentadilla;5;5;80
Día A;Press banca;5;5;60
Día B;Peso muerto;1;5;100`);
    expect(res.proposal!.routines).toHaveLength(2);
    expect(res.proposal!.routines[1]!.exercises[0]).toMatchObject({ exerciseId: 'deadlift', sets: 1, reps: 5, kg: 100 });
  });
});

describe('progression', () => {
  const plan = { exerciseId: 'bench-press', sets: 3, reps: 8, repsMin: 8, repsMax: 12, restSec: 90, progression: 'double' as const };
  const sets = (kg: number, ...reps: number[]) => reps.map((r, i) => ({ uid: `${i}`, kg, reps: r, done: true }));

  it('adds a rep until the top of the range, then adds load', () => {
    expect(nextTarget(plan, 'weight_reps', [sets(60, 9, 8, 8)])).toMatchObject({ kg: 60, reps: 9, kind: 'reps' });
    expect(nextTarget(plan, 'weight_reps', [sets(60, 12, 12, 12)], 2.5)).toMatchObject({ kg: 62.5, reps: 8, kind: 'up' });
  });

  it('linear never adds load after a miss and deloads after three', () => {
    const lin = { ...plan, repsMax: undefined, reps: 5, repsMin: undefined, progression: 'linear' as const };
    expect(nextTarget(lin, 'weight_reps', [sets(100, 5, 5, 4)])).toMatchObject({ kg: 100, kind: 'hold' });
    expect(nextTarget(lin, 'weight_reps', [sets(100, 5, 5, 4), sets(100, 5, 4, 4), sets(100, 4, 4, 4)])).toMatchObject({ kind: 'deload', kg: 90 });
    expect(nextTarget(lin, 'weight_reps', [sets(100, 5, 5, 5)], 5)).toMatchObject({ kg: 105, kind: 'up' });
  });

  it('works out plates per side', () => {
    expect(platesFor(100).perSide).toEqual([25, 15]);
    expect(platesFor(62.5).perSide).toEqual([20, 1.25]);
    expect(platesFor(61.25).leftover).toBe(0.63);
    expect(platesFor(21, 20, DEFAULT_PLATES).leftover).toBe(0.5);
    expect(warmupRamp(100).map((w) => w.kg)).toEqual([20, 50, 70, 85]);
  });
});

describe('plan files', () => {
  const templates: WorkoutTemplate[] = [
    {
      id: 7,
      name: 'Torso',
      muscleGroups: ['chest'],
      exercises: [
        { exerciseId: 'bench-press', sets: 3, reps: 8, repsMin: 8, repsMax: 12, restSec: 90, note: 'Escápulas atrás' },
        { exerciseId: 'custom-abc', sets: 3, reps: 10, restSec: 60 },
      ],
      createdAt: 0,
      updatedAt: 0,
    },
  ];
  const resolve = (id: string) =>
    id === 'custom-abc' ? { id, name: 'Remo en anillas', muscle: 'back' as const, measure: 'reps' as const, equipment: 'Anillas', custom: true } : findCatalogExercise(id);

  it('round-trips routines, the week and own exercises', () => {
    const file = planToFile(templates, [{ weekday: 2, label: 'Torso', muscleGroups: ['chest'], templateId: 7, rest: false }], resolve, 'Mi plan');
    expect(JSON.stringify(file)).not.toMatch(/custom-abc/);
    const p = fileToProposal(JSON.parse(JSON.stringify(file)), { knows, ownByName: () => undefined });
    expect(p.week[2]).toBe('t7');
    expect(p.routines[0]!.exercises[0]!.note).toBe('Escápulas atrás');
    expect(p.newExercises[0]!.name).toBe('Remo en anillas');
    const mine = fileToProposal(file, { knows: (id) => knows(id) || id === 'custom-xyz', ownByName: (n) => (n === 'Remo en anillas' ? 'custom-xyz' : undefined) });
    expect(mine.routines[0]!.exercises[1]!.exerciseId).toBe('custom-xyz');
    expect(mine.newExercises).toHaveLength(0);
  });

  it('refuses files that are not plans', () => {
    expect(() => fileToProposal({ format: 'other' }, { knows, ownByName: () => undefined })).toThrow();
  });

  it('prints an escaped page', () => {
    const html = printablePlan({ name: '<b>x</b>', summary: '', week: ['a', null, null, null, null, null, null], routines: [{ key: 'a', name: 'A', muscleGroups: [], exercises: [{ exerciseId: 'squat', sets: 3, reps: 5, restSec: 120 }] }], newExercises: [] }, findCatalogExercise);
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).toContain('Sentadilla');
  });
});
