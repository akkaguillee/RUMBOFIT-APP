import { startOfWeek, todayKey } from '@/domain/dates';
import { BLOCK_KEY, BLOCK_PROGRAMS, WENDLER_LIFTS, normalizeBlock, type ActiveBlock, type BlockProgramId } from '@/domain/plan/blocks';
import type { TemplateExercise } from '@/domain/types';
import { ValidationError } from '@/domain/validation';
import { db } from '../db';
import { scheduleSync } from '../sync';
import { applyProposal } from './plan';

/**
 * Starting and ending a block programme. Starting saves its routines and
 * week like any plan (with «Deshacer»), marks the 5/3/1 lifts and keeps the
 * block's start date and training maxes in settings.
 */

export async function startBlock(programId: BlockProgramId, opts: { tm: Record<string, number>; replacePrevious: boolean }): Promise<ActiveBlock> {
  const program = BLOCK_PROGRAMS.find((p) => p.id === programId);
  if (!program) throw new ValidationError('Programa no encontrado.');
  if (programId === 'wendler') {
    const missing = ['overhead-press', 'deadlift', 'bench-press', 'squat'].filter((id) => !(opts.tm[id]! > 0));
    if (missing.length) throw new ValidationError('Indica tu máximo de trabajo en los cuatro levantamientos.');
  }
  const { proposal, roles } = program.build();
  const { templateIds } = await applyProposal(proposal, { schedule: true, replacePrevious: opts.replacePrevious });
  // Mark the block exercises of each routine (same order as the proposal).
  await db.transaction('rw', db.templates, async () => {
    for (const [i, r] of proposal.routines.entries()) {
      const id = templateIds[i];
      const marks = roles[r.key];
      if (id === undefined || !marks?.some(Boolean)) continue;
      const t = await db.templates.get(id);
      if (!t) continue;
      await db.templates.put({ ...t, folder: program.title, exercises: t.exercises.map((e, j) => (marks[j] ? { ...e, block: marks[j] } : e)), updatedAt: Date.now() });
    }
    if (!Object.keys(roles).length) {
      for (const id of templateIds) await db.templates.update(id, { folder: program.title });
    }
  });
  const block: ActiveBlock = {
    programId,
    name: program.title,
    startedOn: startOfWeek(todayKey()),
    tm: programId === 'wendler' ? opts.tm : {},
    templateIds,
  };
  await db.settings.put({ key: BLOCK_KEY, value: block });
  scheduleSync();
  return block;
}

/** New training maxes from now on (5/3/1). The cycle count keeps going. */
export async function setTrainingMaxes(tm: Record<string, number>, cycle: number): Promise<void> {
  const block = normalizeBlock((await db.settings.get(BLOCK_KEY))?.value);
  if (!block) return;
  // Stored as cycle-1 values, so the automatic increase per cycle still applies.
  const base: Record<string, number> = {};
  for (const l of WENDLER_LIFTS) if (tm[l.exerciseId]! > 0) base[l.exerciseId] = tm[l.exerciseId]! - (cycle - 1) * l.step;
  await db.settings.put({ key: BLOCK_KEY, value: { ...block, tm: base } });
  scheduleSync();
}

/** A 5/3/1 lift back to a plain 3 × 5 with linear progression. */
function unblocked(e: TemplateExercise): TemplateExercise {
  if (!e.block) return e;
  const plain: TemplateExercise = { ...e, progression: e.progression === 'none' ? 'linear' : e.progression };
  delete plain.block;
  return plain;
}

/** Ends the block: its routines stay as ordinary routines with the usual progression. */
export async function endBlock(): Promise<void> {
  const block = normalizeBlock((await db.settings.get(BLOCK_KEY))?.value);
  await db.transaction('rw', db.templates, db.settings, async () => {
    if (block) {
      for (const id of block.templateIds) {
        const t = await db.templates.get(id);
        if (t?.exercises.some((e) => e.block)) {
          // The 5 × 10 at 50 % has no meaning without the block.
          await db.templates.put({ ...t, exercises: t.exercises.filter((e) => e.block !== 'bbb').map(unblocked), updatedAt: Date.now() });
        }
      }
    }
    await db.settings.delete(BLOCK_KEY);
  });
  scheduleSync();
}
