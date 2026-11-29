import { describe, expect, it } from 'vitest';
import { findCatalogExercise } from '../training/catalog';
import type { Exercise, PlanDay, WorkoutTemplate } from '../types';
import {
  RUMBI_MOTTOS,
  RUMBI_TIPS,
  daysText,
  pdfFileName,
  printableFromProposal,
  printableFromTemplates,
  printableRoutine,
  restText,
  rumbiNote,
  schemeText,
} from './printable';

const resolve = (id: string) => findCatalogExercise(id) as unknown as Exercise | undefined;
const TODAY = '2026-11-29';

const template = (id: number, name: string, exercises: WorkoutTemplate['exercises']): WorkoutTemplate => ({
  id,
  name,
  muscleGroups: ['chest'],
  exercises,
  createdAt: 0,
  updatedAt: 0,
});

describe('printable lines', () => {
  it('writes sets, reps, time and rest the Spanish way', () => {
    expect(schemeText({ sets: 4, repsMin: 6, repsMax: 10 })).toBe('4 × 6–10');
    expect(schemeText({ sets: 3, reps: 12, perSide: true })).toBe('3 × 12 por lado');
    expect(schemeText({ sets: 3, durationSec: 45 })).toBe('3 × 45 s');
    expect(schemeText({ sets: 1, durationSec: 1200 })).toBe('20 min');
    expect(schemeText({ sets: 2 })).toBe('2 series');
    expect(restText(90)).toBe('90 s');
    expect(restText(120)).toBe('2 min');
    expect(restText(150)).toBe('2:30 min');
    expect(restText(0)).toBeUndefined();
    expect(daysText(['lunes'])).toBe('lunes');
    expect(daysText(['lunes', 'miércoles', 'viernes'])).toBe('lunes, miércoles y viernes');
  });

  it('names the file after the plan', () => {
    expect(pdfFileName('Plan de 4 días · Ganar músculo')).toBe('plan-de-4-dias-ganar-musculo-rumbo.pdf');
    expect(pdfFileName('Fuerza 5×5')).toBe('fuerza-5x5-rumbo.pdf');
    expect(pdfFileName('¡¡!!')).toBe('plan-rumbo.pdf');
  });

  it('gives each plan its own tip and motto, and the same ones every time', () => {
    const a = rumbiNote('Plan A');
    expect(RUMBI_TIPS).toContain(a.tip);
    expect(RUMBI_MOTTOS).toContain(a.motto);
    expect(rumbiNote('Plan A')).toEqual(a);
    const seen = new Set(Array.from({ length: 40 }, (_, i) => rumbiNote(`Plan ${i}`).tip));
    expect(seen.size).toBeGreaterThan(2);
  });
});

describe('a proposal on paper', () => {
  const proposal = {
    name: 'Torso y pierna',
    summary: 'Cuatro días.',
    basedOn: 'tus respuestas',
    week: ['b', null, 'a', null, 'b', null, null],
    routines: [
      { key: 'a', name: 'Pierna', muscleGroups: ['quads' as const], exercises: [{ exerciseId: 'squat', sets: 4, repsMin: 6, repsMax: 8, restSec: 150, note: 'Espalda neutra.' }] },
      { key: 'b', name: 'Torso', muscleGroups: ['chest' as const], exercises: [{ exerciseId: 'bench-press', sets: 3, reps: 8, restSec: 120, kg: 62.5 }, { exerciseId: 'new:x', sets: 3, reps: 12, restSec: 60 }] },
    ],
    newExercises: [{ key: 'x', name: 'Remo en anillas', muscle: 'back' as const, measure: 'reps' as const }],
  };

  it('orders routines by the week and keeps only what the plan says', () => {
    const p = printableFromProposal(proposal, resolve, { today: TODAY, owner: 'Alex' });
    expect(p.kind).toBe('plan');
    expect(p.owner).toBe('Alex');
    expect(p.routines.map((r) => `${r.letter} ${r.name}`)).toEqual(['A Torso', 'B Pierna']);
    expect(p.routines[0]!.days).toEqual(['Lunes', 'Viernes']);
    expect(p.week!.map((d) => d.letter ?? '-').join('')).toBe('A-B-A--');
    const [bench, rings] = p.routines[0]!.exercises;
    expect(bench).toMatchObject({ n: 1, scheme: '3 × 8', load: '62,5 kg', rest: '2 min' });
    expect(rings).toMatchObject({ n: 2, name: 'Remo en anillas', load: undefined });
    expect(p.routines[1]!.exercises[0]!.note).toBe('Espalda neutra.');
    expect(p.facts[0]).toBe('3 días por semana');
    expect(p.tip).toBeTruthy();
  });
});

describe('saved routines on paper', () => {
  const push = template(1, 'Empuje', [
    { exerciseId: 'bench-press', sets: 4, reps: 8, restSec: 120, superset: 'g' },
    { exerciseId: 'barbell-row', sets: 4, reps: 8, restSec: 120, superset: 'g' },
  ]);
  const legs = template(2, 'Pierna', [{ exerciseId: 'squat', sets: 5, reps: 5, restSec: 180 }]);
  const empty = template(3, 'Vacía', []);
  const plan: PlanDay[] = [
    { weekday: 0, label: 'Empuje', muscleGroups: [], templateId: 1, rest: false },
    { weekday: 3, label: 'Pierna', muscleGroups: [], templateId: 2, rest: false },
  ];

  it('follows the week and keeps supersets together', () => {
    const p = printableFromTemplates([legs, push, empty], plan, resolve, { today: TODAY, name: 'Mi plan' });
    expect(p.title).toBe('Mi plan');
    expect(p.routines.map((r) => r.name)).toEqual(['Empuje', 'Pierna']);
    expect(p.routines[0]!.exercises.map((e) => e.superset)).toEqual(['g', 'g']);
    expect(p.week![0]).toMatchObject({ short: 'LUN', letter: 'A' });
    expect(p.rotation).toBeUndefined();
  });

  it('shows the order instead of the week when the plan rotates', () => {
    const p = printableFromTemplates([legs, push], plan, resolve, { today: TODAY, rotation: [2, 1] });
    expect(p.week).toBeUndefined();
    expect(p.rotation).toEqual(['A', 'B']);
    expect(p.routines[0]!.name).toBe('Pierna');
    expect(p.facts[0]).toBe('Rotación de 2 rutinas');
  });

  it('prints one routine as the sheet for the gym', () => {
    const p = printableRoutine(legs, resolve, { today: TODAY, days: ['Jueves'] });
    expect(p.kind).toBe('routine');
    expect(p.week).toBeUndefined();
    expect(p.routines).toHaveLength(1);
    expect(p.routines[0]!.days).toEqual(['Jueves']);
    expect(p.facts).toEqual(['Jueves', '1 ejercicio', '5 series', expect.stringMatching(/min$/)]);
  });
});
