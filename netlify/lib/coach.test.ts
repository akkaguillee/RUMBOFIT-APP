import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A fake Anthropic client: each call to stream() returns the next scripted answer. */
const answers: { text: string; stop?: string }[] = [];
const calls: { messages: unknown[]; model: string }[] = [];

vi.mock('@anthropic-ai/sdk', () => {
  class APIError extends Error {
    status = 500;
    type = 'api_error';
  }
  class Anthropic {
    static APIError = APIError;
    static AuthenticationError = class extends APIError {};
    static PermissionDeniedError = class extends APIError {};
    static NotFoundError = class extends APIError {};
    static RateLimitError = class extends APIError {};
    static APIConnectionError = class extends Error {};
    static APIConnectionTimeoutError = class extends Error {};
    beta = {
      messages: {
        stream: (params: { messages: unknown[]; model: string }) => {
          calls.push({ messages: [...params.messages], model: params.model });
          const next = answers.shift() ?? { text: '{}' };
          return {
            on: () => undefined,
            finalMessage: async () => ({ content: [{ type: 'text', text: next.text }], stop_reason: next.stop ?? 'end_turn' }),
          };
        },
      },
    };
  }
  return { default: Anthropic };
});

const { parseJob, runCoachJob } = await import('./coach');

const week = (k: string | null) => [k, null, k, null, k, null, null];
const goodPlan = {
  reply: 'Aquí tienes tu plan.',
  name: 'Plan de prueba',
  summary: 'Tres días de cuerpo completo.',
  basedOn: 'tus respuestas',
  week: week('a'),
  routines: [
    {
      key: 'a',
      name: 'Cuerpo completo',
      why: 'Todo el cuerpo.',
      muscleGroups: ['quads'],
      exercises: [{ exerciseId: 'goblet-squat', sets: 3, reps: null, repsMin: 8, repsMax: 12, durationSec: null, restSec: 90, kg: null, progression: 'double', why: 'Empiezas a entrenar: sentadilla sencilla.', note: 'Codos entre las rodillas.', subs: ['leg-press'] }],
    },
  ],
  newExercises: [],
};

beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = 'test-key';
  answers.length = 0;
  calls.length = 0;
});
afterEach(() => {
  delete process.env.ANTHROPIC_API_KEY;
});

describe('coach job', () => {
  it('returns a validated plan', async () => {
    answers.push({ text: JSON.stringify(goodPlan) });
    const res = await runCoachJob(parseJob({ task: 'plan', payload: { intake: { equipment: ['dumbbells', 'machines'] } } }), () => undefined);
    expect(res.task).toBe('plan');
    if (res.task === 'plan') expect(res.proposal.routines[0]!.exercises[0]!.exerciseId).toBe('goblet-squat');
  });

  it('hands the errors back once and accepts the repaired answer', async () => {
    const bad = { ...goodPlan, routines: [{ ...goodPlan.routines[0]!, exercises: [{ ...goodPlan.routines[0]!.exercises[0]!, exerciseId: 'invented-press' }] }] };
    answers.push({ text: JSON.stringify(bad) }, { text: JSON.stringify(goodPlan) });
    const res = await runCoachJob(parseJob({ task: 'plan', payload: {} }), () => undefined);
    expect(res.task).toBe('plan');
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls[1]!.messages)).toMatch(/invented-press/);
  });

  it('gives up after one repair', async () => {
    const bad = { ...goodPlan, week: ['zz', null, null, null, null, null, null] };
    answers.push({ text: JSON.stringify(bad) }, { text: JSON.stringify(bad) });
    await expect(runCoachJob(parseJob({ task: 'plan', payload: {} }), () => undefined)).rejects.toThrow(/no era válida/);
  });

  it('turns a refusal into a clear error', async () => {
    answers.push({ text: '', stop: 'refusal' });
    await expect(runCoachJob(parseJob({ task: 'chat', text: 'hola', payload: {} }), () => undefined)).rejects.toThrow(/no puede ayudar/);
  });

  it('checks review changes against the routines it was sent', async () => {
    const payload = { plan: { routines: [{ id: 3, name: 'Torso', exercises: [{ id: 'bench-press', sets: 3, restSec: 90 }] }], week: [3, null, null, null, null, null, null] } };
    answers.push({
      text: JSON.stringify({
        reply: 'Un cambio.',
        changes: [{ type: 'sets', templateId: 3, exerciseId: 'bench-press', to: null, sets: 4, repsMin: null, repsMax: null, durationSec: null, restSec: null, weekday: null, why: 'Completas todas las series con margen.' }],
      }),
    });
    const res = await runCoachJob(parseJob({ task: 'review', payload }), () => undefined);
    expect(res.task === 'review' && res.changes[0]).toMatchObject({ type: 'sets', sets: 4 });
  });

  it('rejects requests without what the task needs', () => {
    expect(() => parseJob({ task: 'delete', payload: {} })).toThrow();
    expect(() => parseJob({ task: 'chat', payload: {} })).toThrow(/mensaje/);
    expect(() => parseJob({ task: 'adapt', payload: {} })).toThrow();
  });

  it('refuses to run without a key', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    await expect(runCoachJob(parseJob({ task: 'plan', payload: {} }), () => undefined)).rejects.toThrow(/no está configurado/);
  });
});

describe('plans: details from the library', () => {
  it('adds the technique cue and backups the person can do, and keeps what the model wrote', async () => {
    const { withLibraryDetails } = await import('./coach');
    const { EXERCISE_CATALOG } = await import('../../src/domain/training/catalog');
    const { canDo } = await import('../../src/domain/plan/equipment');
    const kit = ['dumbbells', 'bench'] as const;
    const ex = EXERCISE_CATALOG.find((e) => canDo(e.id, [...kit]) && e.muscle === 'chest' && e.tip)!;
    const res = withLibraryDetails(
      { task: 'plan', text: '', payload: { intake: { equipment: [...kit] } } },
      {
        task: 'plan',
        reply: 'ok',
        proposal: {
          name: 'P',
          summary: 's',
          basedOn: 'b',
          source: 'coach',
          week: [null, null, null, null, null, null, null],
          newExercises: [],
          routines: [
            {
              key: 'a',
              name: 'A',
              why: 'w',
              muscleGroups: ['chest'],
              exercises: [
                { exerciseId: ex.id, sets: 3, restSec: 90, why: 'base' },
                { exerciseId: ex.id, sets: 3, restSec: 90, why: 'x', note: 'Mía', subs: ['plank'] },
              ],
            },
          ],
        },
      } as never,
    );
    if (res.task !== 'plan') throw new Error('task');
    const [first, second] = res.proposal.routines[0]!.exercises;
    expect(first!.note).toBe(ex.tip!.slice(0, 200));
    expect(first!.subs!.length).toBeGreaterThan(0);
    expect(first!.subs!.length).toBeLessThanOrEqual(3);
    for (const id of first!.subs!) expect(canDo(id, [...kit])).toBe(true);
    expect(second).toMatchObject({ note: 'Mía', subs: ['plank'] });
  });
});
