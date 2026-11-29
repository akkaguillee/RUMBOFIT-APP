import { formatDate, todayKey } from '../dates';
import { muscleLabel } from '../training/catalog';
import type { Exercise, PlanDay, TemplateExercise, WorkoutTemplate } from '../types';
import { NEW_PREFIX, routineMinutes, type PlanProposal, type ProposalExercise, type ProposalRoutine } from './proposal';

/**
 * A plan or a single routine laid out as what goes on paper: every line is
 * already written in Spanish, so the PDF only has to place it. Nothing here
 * invents data: a load only appears when the plan has one, a day only when
 * the week has it.
 */

export interface PrintExercise {
  n: number;
  name: string;
  muscle?: string;
  /** "4 × 6–8", "3 × 45 s", "3 × 10 por lado". */
  scheme: string;
  /** "60 kg", when the plan sets a load. */
  load?: string;
  rest?: string;
  /** Technique cue. */
  note?: string;
  /** Why it is in the plan. */
  why?: string;
  sets: number;
  /** Superset group: consecutive exercises sharing it go together. */
  superset?: string;
}

export interface PrintRoutine {
  letter: string;
  name: string;
  why?: string;
  muscles: string[];
  /** Weekdays it is on ("Lunes", "Jueves"). */
  days: string[];
  minutes: number;
  exercises: PrintExercise[];
}

export interface PrintDay {
  short: string;
  routine?: string;
  letter?: string;
}

export interface PrintablePlan {
  kind: 'plan' | 'routine';
  kicker: string;
  title: string;
  owner?: string;
  date: string;
  summary?: string;
  basedOn?: string;
  facts: string[];
  week?: PrintDay[];
  /** Routine letters in order, when the plan rotates instead of following the week. */
  rotation?: string[];
  routines: PrintRoutine[];
  /** Rumbi's handwritten tip and closing line for the notes. */
  tip: string;
  motto: string;
}

/**
 * Rumbi's tips for the notes page: general, safe training habits, in its
 * voice. Never a diagnosis, a diet or a promise.
 */
export const RUMBI_TIPS = [
  'Apunta aquí cómo te sientes en cada sesión. Cuando todo te salga fácil, toca subir un poquito el peso.',
  'Calienta 5–10 minutos y haz un par de series suaves del primer ejercicio. ¡Tus articulaciones te lo agradecerán!',
  'La técnica primero y el peso después: mejor una repetición bonita que tres feas.',
  'Duerme bien: el músculo se recupera mientras descansas. Yo me echo mis siestas, y mira qué bien.',
  'Un sorbito de agua en cada descanso y listo. Hidratarse también es entrenar.',
  'Si algo te duele (dolor, no agujetas), cámbialo por una alternativa y coméntalo con un profesional.',
] as const;

export const RUMBI_MOTTOS = [
  'No tiene que ser perfecto, tiene que ser constante.',
  'Poco a poco se llega lejísimos. ¡Vamos!',
  'Tu único rival es quien eras la semana pasada.',
  'Hoy cuenta. Mañana, también.',
  'Lo difícil era empezar, y ya has empezado.',
] as const;

/** A tip and a motto picked from the plan itself, so each plan gets its own and the same plan keeps them. */
export function rumbiNote(seed: string): { tip: string; motto: string } {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619) >>> 0;
  return { tip: RUMBI_TIPS[h % RUMBI_TIPS.length]!, motto: RUMBI_MOTTOS[(h >>> 8) % RUMBI_MOTTOS.length]! };
}

const WEEKDAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const SHORT = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const decimal = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

export function restText(sec: number): string | undefined {
  if (!sec || sec <= 0) return undefined;
  if (sec < 120) return `${sec} s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m}:${String(s).padStart(2, '0')} min` : `${m} min`;
}

type Prescribed = Pick<ProposalExercise, 'sets' | 'reps' | 'repsMin' | 'repsMax' | 'durationSec'> & { perSide?: boolean };

export function schemeText(e: Prescribed): string {
  const sets = Math.max(1, e.sets);
  if (e.durationSec) {
    const dur = e.durationSec >= 120 ? `${Math.round(e.durationSec / 60)} min` : `${e.durationSec} s`;
    return sets > 1 ? `${sets} × ${dur}` : dur;
  }
  const reps = e.repsMax ? `${e.repsMin ?? e.reps ?? e.repsMax}–${e.repsMax}` : e.reps ? `${e.reps}` : '';
  if (!reps) return `${sets} ${sets === 1 ? 'serie' : 'series'}`;
  return `${sets} × ${reps}${e.perSide ? ' por lado' : ''}`;
}

const capitalized = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "lunes y jueves", "lunes, miércoles y viernes". */
export function daysText(days: readonly string[]): string {
  if (days.length <= 1) return days[0] ?? '';
  return `${days.slice(0, -1).join(', ')} y ${days[days.length - 1]}`;
}

interface Source {
  name: string;
  why?: string;
  muscleGroups: ProposalRoutine['muscleGroups'];
  exercises: (ProposalExercise & Partial<Pick<TemplateExercise, 'superset' | 'perSide' | 'block'>>)[];
}

function routineOf(r: Source, index: number, days: string[], nameOf: (id: string) => { name: string; muscle?: string }): PrintRoutine {
  return {
    letter: LETTERS[index] ?? String(index + 1),
    name: r.name,
    why: r.why || undefined,
    muscles: r.muscleGroups.map(muscleLabel),
    days,
    minutes: routineMinutes(r as ProposalRoutine),
    exercises: r.exercises.map((e, i) => {
      const who = nameOf(e.exerciseId);
      return {
        n: i + 1,
        name: who.name,
        muscle: who.muscle,
        scheme: e.block === 'tm' ? '3 series 5/3/1' : e.block === 'bbb' ? '5 × 10' : schemeText(e),
        load: e.block === 'tm' ? 'según la semana' : e.block === 'bbb' ? '50 % del máximo' : e.kg ? `${decimal(e.kg)} kg` : undefined,
        rest: restText(e.restSec),
        note: e.note || undefined,
        why: e.why || undefined,
        sets: Math.max(1, e.sets),
        superset: e.superset,
      };
    }),
  };
}

function namer(resolve: (id: string) => Exercise | undefined, extra: PlanProposal['newExercises'] = []) {
  return (id: string) => {
    if (id.startsWith(NEW_PREFIX)) {
      const n = extra.find((x) => x.key === id.slice(NEW_PREFIX.length));
      return { name: n?.name ?? 'Ejercicio', muscle: n ? muscleLabel(n.muscle) : undefined };
    }
    const ex = resolve(id);
    return { name: ex?.name ?? 'Ejercicio', muscle: ex ? muscleLabel(ex.muscle) : undefined };
  };
}

interface Common {
  owner?: string;
  today?: string;
}

function planFacts(routines: PrintRoutine[], trainingDays: number, rotation: boolean): string[] {
  const facts: string[] = [];
  if (rotation) facts.push(`Rotación de ${routines.length} ${routines.length === 1 ? 'rutina' : 'rutinas'}`);
  else if (trainingDays) facts.push(`${trainingDays} ${trainingDays === 1 ? 'día' : 'días'} por semana`);
  if (!rotation) facts.push(`${routines.length} ${routines.length === 1 ? 'rutina' : 'rutinas'}`);
  const exercises = routines.reduce((n, r) => n + r.exercises.length, 0);
  facts.push(`${exercises} ${exercises === 1 ? 'ejercicio' : 'ejercicios'}`);
  if (routines.length) facts.push(`${Math.round(routines.reduce((n, r) => n + r.minutes, 0) / routines.length)} min por sesión`);
  return facts;
}

function weekOf(week: readonly (string | null)[], letterOf: (key: string) => { letter: string; name: string } | undefined): PrintDay[] {
  return SHORT.map((short, i) => {
    const key = week[i];
    const r = key ? letterOf(key) : undefined;
    return r ? { short, routine: r.name, letter: r.letter } : { short };
  });
}

/** A plan the coach proposed (or the builder made), before or after saving it. */
export function printableFromProposal(
  p: Pick<PlanProposal, 'name' | 'summary' | 'basedOn' | 'week' | 'routines' | 'newExercises'>,
  resolve: (id: string) => Exercise | undefined,
  opts: Common = {},
): PrintablePlan {
  const nameOf = namer(resolve, p.newExercises);
  // Routines in the order they first appear in the week, then the rest.
  const order = [...new Set(p.week.filter((k): k is string => !!k))];
  const sorted = [...p.routines].sort((a, b) => rank(order, a.key) - rank(order, b.key));
  const routines = sorted.map((r, i) =>
    routineOf(
      r,
      i,
      p.week.flatMap((k, d) => (k === r.key ? [WEEKDAYS[d]!] : [])),
      nameOf,
    ),
  );
  const byKey = new Map(sorted.map((r, i) => [r.key, routines[i]!]));
  return {
    kind: 'plan',
    kicker: 'PLAN DE ENTRENAMIENTO',
    title: p.name,
    owner: opts.owner,
    date: formatDate.long(opts.today ?? todayKey()),
    summary: p.summary || undefined,
    basedOn: p.basedOn || undefined,
    facts: planFacts(routines, p.week.filter(Boolean).length, false),
    week: weekOf(p.week, (k) => byKey.get(k)),
    routines,
    ...rumbiNote(p.name + routines.map((r) => r.name).join()),
  };
}

const rank = (order: string[], key: string) => {
  const i = order.indexOf(key);
  return i < 0 ? order.length : i;
};

/** The saved routines and the weekly plan (or the rotation, when the plan rotates). */
export function printableFromTemplates(
  templates: readonly WorkoutTemplate[],
  plan: readonly PlanDay[],
  resolve: (id: string) => Exercise | undefined,
  opts: Common & { name?: string; rotation?: readonly number[] } = {},
): PrintablePlan {
  const nameOf = namer(resolve);
  const rotating = !!opts.rotation?.length;
  const week = Array.from({ length: 7 }, (_, d) => {
    const day = plan.find((x) => x.weekday === d);
    return day && !day.rest && day.templateId !== undefined && templates.some((t) => t.id === day.templateId) ? day.templateId : null;
  });
  const order = rotating ? [...opts.rotation!] : [...new Set(week.filter((x): x is number => x !== null))];
  // Routines that are on the plan first, in plan order; the others after.
  const used = order.map((id) => templates.find((t) => t.id === id)).filter((t): t is WorkoutTemplate => !!t);
  const rest = templates.filter((t) => !used.includes(t) && t.exercises.length);
  const sorted = [...used, ...rest];
  const routines = sorted.map((t, i) =>
    routineOf(
      { ...t, exercises: t.exercises.map((e) => ({ ...e })) },
      i,
      rotating ? [] : week.flatMap((id, d) => (id === t.id ? [WEEKDAYS[d]!] : [])),
      nameOf,
    ),
  );
  const byId = new Map(sorted.map((t, i) => [t.id, routines[i]!]));
  return {
    kind: 'plan',
    kicker: 'PLAN DE ENTRENAMIENTO',
    title: opts.name || 'Mi plan de RUMBO',
    owner: opts.owner,
    date: formatDate.long(opts.today ?? todayKey()),
    facts: planFacts(routines, week.filter((x) => x !== null).length, rotating),
    week: rotating ? undefined : weekOf(week.map((id) => (id === null ? null : String(id))), (k) => byId.get(Number(k))),
    rotation: rotating ? used.map((t) => byId.get(t.id)!.letter) : undefined,
    routines,
    ...rumbiNote((opts.name ?? '') + routines.map((r) => r.name).join()),
  };
}

/** One routine on its own: the sheet you take to the gym. */
export function printableRoutine(t: WorkoutTemplate, resolve: (id: string) => Exercise | undefined, opts: Common & { days?: string[] } = {}): PrintablePlan {
  const r = routineOf({ ...t, exercises: t.exercises.map((e) => ({ ...e })) }, 0, opts.days ?? [], namer(resolve));
  const sets = r.exercises.reduce((n, e) => n + e.sets, 0);
  return {
    kind: 'routine',
    kicker: 'RUTINA',
    title: t.name,
    owner: opts.owner,
    date: formatDate.long(opts.today ?? todayKey()),
    summary: t.why || undefined,
    facts: [
      ...(r.days.length ? [capitalized(daysText(r.days.map((d) => d.toLowerCase())))] : []),
      `${r.exercises.length} ${r.exercises.length === 1 ? 'ejercicio' : 'ejercicios'}`,
      `${sets} series`,
      `${r.minutes} min`,
    ],
    routines: [{ ...r, why: undefined }],
    ...rumbiNote(t.name + r.exercises.map((e) => e.name).join()),
  };
}

/** "plan-de-4-dias.pdf". */
export function pdfFileName(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/×/g, 'x')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return `${slug || 'plan'}-rumbo.pdf`;
}
