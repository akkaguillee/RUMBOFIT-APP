import { describe, expect, it } from 'vitest';
import { findCatalogExercise } from '../training/catalog';
import {
  BLOCK_PROGRAMS,
  blockPrescription,
  blockWeek,
  blockWeekLabel,
  boringButBig,
  deloadSets,
  normalizeBlock,
  suggestedMax,
  trainingMax,
  wendlerSets,
  type ActiveBlock,
} from './blocks';
import { validateProposal } from './proposal';

const block: ActiveBlock = {
  programId: 'wendler',
  name: '5/3/1',
  startedOn: '2026-11-23', // a Monday
  tm: { 'overhead-press': 50, deadlift: 140, 'bench-press': 80, squat: 120 },
  templateIds: [1, 2, 3, 4],
};

describe('block weeks', () => {
  it('counts weeks from the Monday it started, cycling every four', () => {
    expect(blockWeek(block, '2026-11-22')).toBeNull();
    expect(blockWeek(block, '2026-11-23')).toEqual({ index: 0, cycle: 1, deload: false });
    expect(blockWeek(block, '2026-11-29')).toEqual({ index: 0, cycle: 1, deload: false });
    expect(blockWeek(block, '2026-12-01')).toEqual({ index: 1, cycle: 1, deload: false });
    expect(blockWeek(block, '2026-12-14')).toEqual({ index: 3, cycle: 1, deload: true });
    expect(blockWeek(block, '2026-12-21')).toEqual({ index: 0, cycle: 2, deload: false });
    expect(blockWeekLabel(block, blockWeek(block, '2026-12-08')!)).toBe('Ciclo 1 · Semana 3 de 4 · 5/3/1+');
  });
});

describe('5/3/1', () => {
  it('takes the loads from the training max and rounds them to 2.5 kg', () => {
    const w1 = wendlerSets(100, 0);
    expect(w1.sets).toEqual([
      { kg: 65, reps: 5 },
      { kg: 75, reps: 5 },
      { kg: 85, reps: 5 },
    ]);
    expect(w1.reason).toMatch(/mínimo 5/);
    expect(wendlerSets(100, 2).sets.map((s) => s.reps)).toEqual([5, 3, 1]);
    expect(wendlerSets(82.5, 1).sets.map((s) => s.kg)).toEqual([57.5, 65, 75]);
    expect(wendlerSets(100, 3).reason).toMatch(/descarga/);
  });

  it('raises the max each cycle: +2.5 kg pressing, +5 kg squat and deadlift', () => {
    expect(trainingMax(block, 'bench-press', 1)).toBe(80);
    expect(trainingMax(block, 'bench-press', 3)).toBe(85);
    expect(trainingMax(block, 'squat', 2)).toBe(125);
    expect(trainingMax(block, 'lunge', 1)).toBeUndefined();
    expect(suggestedMax(111)).toBe(97.5);
  });

  it('drops «Aburrido pero grande» in the deload week', () => {
    expect(boringButBig(100, 0)!.sets).toHaveLength(5);
    expect(boringButBig(100, 0)!.sets[0]).toEqual({ kg: 50, reps: 10 });
    expect(boringButBig(100, 3)).toBeNull();
    const deload = blockWeek(block, '2026-12-14')!;
    expect(blockPrescription(block, deload, { exerciseId: 'squat', block: 'bbb' }, [])).toBe('skip');
  });

  it('leaves the other exercises alone except in the deload week', () => {
    const usual = [{ kg: 20, reps: 10 }, { kg: 20, reps: 10 }, { kg: 20, reps: 10 }];
    expect(blockPrescription(block, blockWeek(block, '2026-11-24')!, { exerciseId: 'lunge' }, usual)).toBeNull();
    const d = blockPrescription(block, blockWeek(block, '2026-12-15')!, { exerciseId: 'lunge' }, usual);
    expect(d).not.toBe('skip');
    expect(d && d !== 'skip' ? d.sets : []).toEqual([{ kg: 17.5, reps: 10 }, { kg: 17.5, reps: 10 }]);
    expect(deloadSets([{ reps: 12 }]).sets).toEqual([{ reps: 12, kg: undefined }]);
  });
});

describe('programmes', () => {
  it('build valid plans with catalog exercises and mark the 5/3/1 lifts', () => {
    for (const p of BLOCK_PROGRAMS) {
      const { proposal, roles } = p.build();
      const check = validateProposal(proposal, { knows: (id) => !!findCatalogExercise(id) });
      expect(check.ok, check.ok ? '' : check.errors.join(' ')).toBe(true);
      expect(proposal.week.filter(Boolean)).toHaveLength(p.days);
      if (p.id === 'wendler') {
        expect(Object.values(roles).every((r) => r[0] === 'tm' && r[1] === 'bbb')).toBe(true);
      } else expect(roles).toEqual({});
    }
  });

  it('reads a stored block defensively', () => {
    expect(normalizeBlock(null)).toBeNull();
    expect(normalizeBlock({ programId: 'otro', startedOn: '2026-11-23', templateIds: [] })).toBeNull();
    expect(normalizeBlock({ ...block, tm: { squat: 120, x: -1, y: 'a' }, templateIds: [1, 'b'] })).toMatchObject({ tm: { squat: 120 }, templateIds: [1] });
  });
});
