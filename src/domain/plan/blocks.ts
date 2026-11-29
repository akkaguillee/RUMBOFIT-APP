import { diffDays, startOfWeek, type DateKey } from '../dates';
import { formatNumber } from '../units';
import type { TemplateExercise } from '../types';
import type { PlanProposal, ProposalExercise } from './proposal';

/**
 * Programmes in blocks: four-week cycles where the load or the volume
 * changes by week, ending in a lighter week to recover.
 *
 *   5/3/1     the main lift of each day follows the week (5s, 3s, 5/3/1,
 *             deload) as percentages of a training max (90 % of the
 *             1RM); the max goes up after each cycle (+2.5 kg upper body,
 *             +5 kg lower body). «Aburrido pero grande»: 5 × 10 at 50 %.
 *   PPL       push/pull/legs twice a week with the usual progression for
 *             three weeks; the fourth is a deload week.
 *
 * The week is worked out from the date the block started, so nothing has to
 * be ticked off by hand; skipped sessions don't hold the block back.
 */

export const BLOCK_KEY = 'activeBlock';
export const BLOCK_WEEKS = 4;

export type BlockProgramId = 'wendler' | 'ppl';
/** How a routine exercise follows the block: the 5/3/1 lift of the day, or its 5 × 10 at 50 %. */
export type BlockRole = 'tm' | 'bbb';

export interface ActiveBlock {
  programId: BlockProgramId;
  name: string;
  /** Monday of the first week. */
  startedOn: DateKey;
  /** 5/3/1: training max of each main lift in the first cycle (kg). */
  tm: Record<string, number>;
  /** The routines the block created. */
  templateIds: number[];
}

export interface BlockWeek {
  /** 0–3 inside the cycle. */
  index: number;
  cycle: number;
  deload: boolean;
}

/** Where the block is on a day; null before it starts. */
export function blockWeek(b: Pick<ActiveBlock, 'startedOn'>, day: DateKey): BlockWeek | null {
  const days = diffDays(b.startedOn, startOfWeek(day));
  if (days < 0) return null;
  const week = Math.floor(days / 7);
  const index = week % BLOCK_WEEKS;
  return { index, cycle: Math.floor(week / BLOCK_WEEKS) + 1, deload: index === BLOCK_WEEKS - 1 };
}

// ── 5/3/1 ────────────────────────────────────────────────────────────────

export const WENDLER_WEEKS: { label: string; sets: [pct: number, reps: number][]; plus: boolean }[] = [
  { label: '5/5/5+', sets: [[0.65, 5], [0.75, 5], [0.85, 5]], plus: true },
  { label: '3/3/3+', sets: [[0.7, 3], [0.8, 3], [0.9, 3]], plus: true },
  { label: '5/3/1+', sets: [[0.75, 5], [0.85, 3], [0.95, 1]], plus: true },
  { label: 'Descarga', sets: [[0.4, 5], [0.5, 5], [0.6, 5]], plus: false },
];

export const WENDLER_LIFTS: { exerciseId: string; name: string; step: number }[] = [
  { exerciseId: 'overhead-press', name: 'Press militar', step: 2.5 },
  { exerciseId: 'deadlift', name: 'Peso muerto', step: 5 },
  { exerciseId: 'bench-press', name: 'Press banca', step: 2.5 },
  { exerciseId: 'squat', name: 'Sentadilla', step: 5 },
];

const roundDown = (kg: number, step = 2.5) => Math.max(0, Math.floor(kg / step + 1e-9) * step);
const roundNear = (kg: number, step = 2.5) => Math.max(0, Math.round(kg / step) * step);
const kgText = (kg: number) => `${formatNumber(kg, kg % 1 ? 1 : 0)} kg`;

/** A training max to start with: 90 % of the estimated 1RM, rounded down. */
export const suggestedMax = (oneRepMax: number) => roundDown(oneRepMax * 0.9);

/** The training max in a given cycle. */
export function trainingMax(b: Pick<ActiveBlock, 'tm'>, exerciseId: string, cycle: number): number | undefined {
  const base = b.tm[exerciseId];
  if (!base) return undefined;
  const step = WENDLER_LIFTS.find((l) => l.exerciseId === exerciseId)?.step ?? 2.5;
  return base + (cycle - 1) * step;
}

export interface BlockSets {
  sets: { kg?: number; reps?: number }[];
  reason: string;
}

/** The main lift of a 5/3/1 day in a given week. */
export function wendlerSets(tm: number, week: number): BlockSets {
  const w = WENDLER_WEEKS[week] ?? WENDLER_WEEKS[0]!;
  const sets = w.sets.map(([pct, reps]) => ({ kg: roundNear(tm * pct), reps }));
  const pcts = w.sets.map(([p]) => Math.round(p * 100)).join('/');
  const last = w.sets[w.sets.length - 1]!;
  const reason = w.plus
    ? `Semana ${w.label}: ${pcts} % de tu máximo de trabajo (${kgText(tm)}). En la última serie, todas las repeticiones que puedas con buena técnica (mínimo ${last[1]}).`
    : `Semana de descarga: ${pcts} % de tu máximo de trabajo, sin apurar. Recuperas para el próximo ciclo.`;
  return { sets, reason };
}

/** «Aburrido pero grande»: 5 × 10 at 50 % of the training max. None in the deload week. */
export function boringButBig(tm: number, week: number): BlockSets | null {
  if (week === BLOCK_WEEKS - 1) return null;
  const kg = roundNear(tm * 0.5);
  return { sets: Array.from({ length: 5 }, () => ({ kg, reps: 10 })), reason: `Aburrido pero grande: 5 × 10 con ${kgText(kg)} (50 % de tu máximo). Descansos cortos.` };
}

/** A lighter week: fewer sets and a little less load. */
export function deloadSets(sets: { kg?: number; reps?: number; durationSec?: number }[]): BlockSets {
  const keep = Math.max(1, Math.round(sets.length * 0.6));
  return {
    sets: sets.slice(0, keep).map((s) => ({ ...s, kg: s.kg ? roundNear(s.kg * 0.9) : s.kg })),
    reason: 'Semana de descarga: menos series y un 10 % menos de carga. Recuperas y la semana que viene vuelves a subir.',
  };
}

// ── Programmes ───────────────────────────────────────────────────────────

export interface BlockProgram {
  id: BlockProgramId;
  title: string;
  sub: string;
  detail: string;
  days: number;
  /** The routines and the week, as a plan to save; `roles` marks the block exercises by routine and position. */
  build: () => { proposal: PlanProposal; roles: Record<string, (BlockRole | undefined)[]> };
}

const ex = (exerciseId: string, sets: number, repsMin: number, repsMax: number, restSec: number, why: string, note?: string): ProposalExercise => ({
  exerciseId,
  sets,
  repsMin,
  repsMax,
  restSec,
  progression: 'double',
  why,
  note,
});
const main = (exerciseId: string, why: string, note: string): ProposalExercise => ({ exerciseId, sets: 3, reps: 5, restSec: 180, progression: 'none', why, note });
const bbb = (exerciseId: string): ProposalExercise => ({ exerciseId, sets: 5, reps: 10, restSec: 90, progression: 'none', why: 'Volumen extra del mismo movimiento al 50 % de tu máximo.' });

function wendler(): ReturnType<BlockProgram['build']> {
  const day = (key: string, name: string, lift: string, liftWhy: string, liftNote: string, extra: ProposalExercise[]) => ({
    key,
    name,
    muscleGroups: [],
    why: `Día de ${name.split(' · ')[1]!.toLowerCase()}: el levantamiento principal sigue la semana del bloque.`,
    exercises: [main(lift, liftWhy, liftNote), bbb(lift), ...extra],
  });
  const proposal: PlanProposal = {
    source: 'starter',
    name: '5/3/1 · Bloques de 4 semanas',
    summary:
      'Cuatro días, un levantamiento principal por día. Cada semana cambia: 5/5/5+, 3/3/3+, 5/3/1+ y una semana de descarga. Las cargas salen de tu máximo de trabajo y suben solas en cada ciclo (+2,5 kg en press, +5 kg en sentadilla y peso muerto).',
    basedOn: 'el programa 5/3/1 de Jim Wendler',
    week: ['a', 'b', null, 'c', 'd', null, null],
    routines: [
      day('a', '5/3/1 · Press militar', 'overhead-press', 'El levantamiento del día, con la carga de la semana.', 'Glúteos y abdomen apretados; la barra sube en línea recta.', [
        ex('chin-up', 3, 6, 10, 90, 'Tirón vertical para equilibrar el press.'),
        ex('face-pull', 3, 12, 15, 60, 'Hombros sanos y espalda alta.'),
      ]),
      day('b', '5/3/1 · Peso muerto', 'deadlift', 'El levantamiento del día, con la carga de la semana.', 'Barra pegada a las piernas; espalda neutra.', [
        ex('leg-curl', 3, 10, 12, 60, 'Isquiotibiales sin cargar la espalda.'),
        ex('leg-raise', 3, 10, 15, 60, 'Core para proteger la espalda.'),
      ]),
      day('c', '5/3/1 · Press banca', 'bench-press', 'El levantamiento del día, con la carga de la semana.', 'Escápulas juntas y pies firmes en el suelo.', [
        ex('db-row', 3, 8, 12, 90, 'Remo para equilibrar el empuje.'),
        ex('triceps-pushdown', 3, 10, 15, 60, 'Tríceps para el bloqueo del press.'),
      ]),
      day('d', '5/3/1 · Sentadilla', 'squat', 'El levantamiento del día, con la carga de la semana.', 'Topes de seguridad en el rack; rodillas en la línea de los pies.', [
        ex('lunge', 3, 8, 12, 90, 'Trabajo a una pierna para equilibrar ambos lados.'),
        ex('ab-wheel', 3, 8, 12, 60, 'Core fuerte para la sentadilla.'),
      ]),
    ],
    newExercises: [],
    createdAt: Date.now(),
  };
  const roles = Object.fromEntries(proposal.routines.map((r) => [r.key, r.exercises.map((_, i) => (i === 0 ? 'tm' : i === 1 ? 'bbb' : undefined))])) as Record<string, (BlockRole | undefined)[]>;
  return { proposal, roles };
}

function ppl(): ReturnType<BlockProgram['build']> {
  const proposal: PlanProposal = {
    source: 'starter',
    name: 'Empuje, tirón y pierna · con descarga',
    summary:
      'Seis días: empuje, tirón y pierna dos veces por semana. Tres semanas subiendo con la progresión de siempre y la cuarta de descarga (menos series y un 10 % menos de carga), que se aplica sola. Después, vuelta a empezar más fuerte.',
    basedOn: 'una rutina empuje/tirón/pierna por bloques',
    week: ['push', 'pull', 'legs', 'push', 'pull', 'legs', null],
    routines: [
      {
        key: 'push',
        name: 'Empuje',
        muscleGroups: [],
        why: 'Pecho, hombros y tríceps.',
        exercises: [
          ex('bench-press', 4, 6, 10, 150, 'El empuje principal del día.', 'Escápulas juntas y pies firmes.'),
          ex('overhead-press', 3, 6, 10, 120, 'Empuje vertical.'),
          ex('incline-db-press', 3, 8, 12, 90, 'La parte alta del pecho.'),
          ex('lateral-raise', 3, 12, 15, 60, 'Hombro lateral.'),
          ex('triceps-pushdown', 3, 10, 15, 60, 'Tríceps.'),
        ],
      },
      {
        key: 'pull',
        name: 'Tirón',
        muscleGroups: [],
        why: 'Espalda y bíceps.',
        exercises: [
          ex('barbell-row', 4, 6, 10, 150, 'El tirón principal del día.', 'Espalda neutra; la barra al ombligo.'),
          ex('pull-up', 3, 6, 10, 120, 'Tirón vertical.'),
          ex('seated-cable-row', 3, 8, 12, 90, 'Grosor de la espalda.'),
          ex('face-pull', 3, 12, 15, 60, 'Espalda alta y hombros sanos.'),
          ex('barbell-curl', 3, 8, 12, 60, 'Bíceps.'),
        ],
      },
      {
        key: 'legs',
        name: 'Pierna',
        muscleGroups: [],
        why: 'Cuádriceps, isquios, glúteos y gemelos.',
        exercises: [
          ex('squat', 4, 6, 10, 150, 'El básico de pierna.', 'Topes de seguridad en el rack.'),
          ex('romanian-deadlift', 3, 8, 12, 120, 'Cadena posterior.'),
          ex('leg-press', 3, 10, 15, 90, 'Más volumen de cuádriceps sin cargar la espalda.'),
          ex('leg-curl', 3, 10, 15, 60, 'Isquiotibiales.'),
          ex('standing-calf-raise', 4, 10, 15, 60, 'Gemelos.'),
        ],
      },
    ],
    newExercises: [],
    createdAt: Date.now(),
  };
  return { proposal, roles: {} };
}

export const BLOCK_PROGRAMS: BlockProgram[] = [
  {
    id: 'wendler',
    title: '5/3/1',
    sub: '4 días · fuerza · ciclos de 4 semanas',
    detail: 'Cada semana cambia: 5/5/5+, 3/3/3+, 5/3/1+ y descarga. Las cargas salen de tu máximo de trabajo y suben en cada ciclo.',
    days: 4,
    build: wendler,
  },
  {
    id: 'ppl',
    title: 'Empuje, tirón y pierna con descarga',
    sub: '6 días · músculo · 3 semanas + descarga',
    detail: 'Tres semanas progresando como siempre y una cuarta más ligera que se aplica sola.',
    days: 6,
    build: ppl,
  },
];

/**
 * What a routine exercise of the block does on a day: its own sets and
 * reason, `skip` to leave it out (no «Aburrido pero grande» in the deload
 * week), or null to keep the usual targets.
 */
export function blockPrescription(
  block: ActiveBlock,
  week: BlockWeek,
  t: Pick<TemplateExercise, 'exerciseId' | 'block'>,
  usual: { kg?: number; reps?: number; durationSec?: number }[],
): BlockSets | 'skip' | null {
  if (t.block === 'tm' || t.block === 'bbb') {
    const tm = trainingMax(block, t.exerciseId, week.cycle);
    if (!tm) return null;
    if (t.block === 'tm') return wendlerSets(tm, week.index);
    return boringButBig(tm, week.index) ?? 'skip';
  }
  return week.deload ? deloadSets(usual) : null;
}

/** "Ciclo 1 · Semana 2 de 4 · 3/3/3+". */
export function blockWeekLabel(b: ActiveBlock, w: BlockWeek): string {
  const week = `Ciclo ${w.cycle} · Semana ${w.index + 1} de ${BLOCK_WEEKS}`;
  if (b.programId === 'wendler') return `${week} · ${WENDLER_WEEKS[w.index]!.label}`;
  return w.deload ? `${week} · Descarga` : week;
}

export function normalizeBlock(raw: unknown): ActiveBlock | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Partial<ActiveBlock>;
  if ((b.programId !== 'wendler' && b.programId !== 'ppl') || typeof b.startedOn !== 'string' || !Array.isArray(b.templateIds)) return null;
  const tm: Record<string, number> = {};
  for (const [k, v] of Object.entries(b.tm ?? {})) if (typeof v === 'number' && v > 0 && v < 1000) tm[k] = v;
  return {
    programId: b.programId,
    name: typeof b.name === 'string' ? b.name : '',
    startedOn: b.startedOn,
    tm,
    templateIds: b.templateIds.filter((n): n is number => Number.isSafeInteger(n)),
  };
}
