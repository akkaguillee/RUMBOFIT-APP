import { EXERCISE_CATALOG } from '../training/catalog';
import type { Exercise, ExerciseMeasure, MuscleGroup } from '../types';
import { NEW_PREFIX, type PlanProposal, type ProposalExercise, type ProposalNewExercise, type ProposalRoutine } from './proposal';

/**
 * Reads a plan someone already has — pasted from a note, a PDF, a spreadsheet
 * or a message from their trainer — into a proposal. Exercise names are
 * matched against the library (Spanish and common English names); anything
 * unknown becomes a new exercise of their own, flagged for review.
 */

/** Other names people use for catalog exercises. */
const ALIASES: Record<string, string[]> = {
  'bench-press': ['press de banca', 'press banca plano', 'banca', 'bench press', 'barbell bench press', 'press plano con barra'],
  'incline-db-press': ['press inclinado', 'incline dumbbell press', 'press inclinado mancuernas', 'incline press'],
  'db-bench-press': ['press mancuernas', 'dumbbell bench press', 'press plano mancuernas'],
  'cable-fly': ['cruces en polea', 'cable crossover', 'cable fly', 'aperturas cable', 'cruce de poleas'],
  'pec-deck': ['peck deck', 'pec deck', 'contractora', 'mariposa', 'butterfly', 'aperturas maquina'],
  'push-up': ['flexiones de brazos', 'push ups', 'pushups', 'push up', 'pushup', 'lagartijas', 'fondos de pecho en suelo'],
  'dips-chest': ['fondos', 'dips', 'fondos paralelas', 'chest dips'],
  'machine-chest-press': ['press pecho maquina', 'chest press', 'machine chest press'],
  'diamond-push-up': ['flexiones cerradas', 'diamond push ups'],
  'lat-pulldown': ['jalon', 'jalon al pecho', 'jalon polea', 'lat pulldown', 'pulldown', 'polea al pecho'],
  'seated-cable-row': ['remo en polea', 'remo sentado', 'remo polea baja', 'seated row', 'cable row'],
  'db-row': ['remo mancuerna', 'remo con mancuerna a una mano', 'dumbbell row', 'one arm row'],
  'pull-up': ['dominada', 'pull ups', 'pullups', 'pull up', 'pullup', 'dominadas pronas'],
  'chin-up': ['chin ups', 'chin up', 'chinup', 'dominadas supinas', 'dominada supina'],
  'inverted-row': ['remo invertido', 'australian pull up', 'inverted row', 'remo australiano'],
  'band-row': ['remo con banda', 'band row'],
  'barbell-row': ['remo con barra', 'remo barra', 'barbell row', 'bent over row', 'remo inclinado'],
  deadlift: ['peso muerto convencional', 'deadlift', 'peso muerto con barra'],
  't-bar-row': ['remo t', 'remo en t', 't bar row', 'remo landmine'],
  'straight-arm-pulldown': ['pullover polea', 'straight arm pulldown', 'jalon brazos rectos'],
  'back-extension': ['hiperextensiones', 'extensiones lumbares', 'back extension', 'hyperextension'],
  'overhead-press': ['press militar', 'press militar con barra', 'overhead press', 'ohp', 'military press', 'press de hombros con barra'],
  'db-shoulder-press': ['press hombro mancuernas', 'press arnold', 'dumbbell shoulder press', 'press de hombros'],
  'lateral-raise': ['elevaciones laterales', 'lateral raises', 'lateral raise', 'dumbbell lateral raise', 'vuelos laterales', 'laterales con mancuernas'],
  'rear-delt-fly': ['pajaros', 'pajaro', 'reverse fly', 'rear delt fly', 'aperturas posteriores'],
  'face-pull': ['face pulls', 'tiron a la cara', 'jalon a la cara'],
  'cable-lateral-raise': ['laterales en polea', 'cable lateral raise'],
  'pike-push-up': ['pike push ups', 'flexiones en pica'],
  'band-pull-apart': ['band pull apart', 'separaciones con banda'],
  'biceps-curl': ['curl biceps', 'curl con mancuernas', 'dumbbell curl', 'curl alterno', 'bicep curl'],
  'hammer-curl': ['curl martillo', 'hammer curls', 'martillo'],
  'barbell-curl': ['curl barra', 'barbell curl', 'curl con barra z'],
  'preacher-curl': ['curl scott', 'preacher curl', 'curl en banco scott'],
  'cable-curl': ['curl polea', 'cable curl'],
  'triceps-pushdown': ['extension triceps polea', 'pushdown', 'triceps pushdown', 'jalon de triceps', 'triceps en polea', 'extensiones de triceps en polea'],
  'overhead-triceps': ['extension triceps sobre la cabeza', 'overhead triceps extension', 'triceps tras nuca', 'copa'],
  'skull-crusher': ['press frances', 'rompecraneos', 'skull crushers', 'french press'],
  'close-grip-bench': ['press cerrado', 'close grip bench press', 'press banca cerrado'],
  'bench-dips': ['fondos en banco', 'bench dips', 'fondos de triceps'],
  'wrist-curl': ['curl muneca', 'wrist curl'],
  'farmer-walk': ['paseo granjero', 'farmer walk', 'farmers carry', 'farmer carry'],
  'dead-hang': ['colgarse', 'dead hang', 'colgado en barra'],
  plank: ['plancha abdominal', 'plank', 'plancha frontal'],
  crunch: ['crunch abdominal', 'abdominales', 'encogimientos', 'sit up', 'crunches'],
  'leg-raise': ['elevacion de piernas', 'leg raises', 'elevaciones de piernas colgado', 'hanging leg raise'],
  'dead-bug': ['bicho muerto', 'dead bug'],
  'pallof-press': ['pallof', 'press pallof'],
  'side-plank': ['plancha lateral', 'side plank'],
  'cable-crunch': ['crunch polea', 'cable crunch', 'encogimiento en polea'],
  'ab-wheel': ['rueda', 'ab wheel', 'rueda abdominal'],
  'mountain-climber': ['mountain climbers', 'escaladores'],
  squat: ['sentadillas', 'sentadilla con barra', 'back squat', 'squat', 'sentadilla trasera', 'barbell squat'],
  'leg-press': ['prensa de piernas', 'leg press', 'prensa inclinada'],
  'leg-extension': ['extension de cuadriceps', 'extensiones de cuadriceps', 'leg extension', 'extension de piernas', 'sillon de cuadriceps'],
  lunge: ['zancada', 'lunges', 'estocadas', 'zancadas con mancuernas', 'walking lunges'],
  'bulgarian-split-squat': ['bulgara', 'bulgarian split squat', 'sentadilla bulgara', 'split squat'],
  'goblet-squat': ['sentadilla copa', 'goblet squat'],
  'hack-squat': ['hack', 'hack squat', 'sentadilla jaca'],
  'bodyweight-squat': ['sentadilla libre', 'air squat', 'sentadillas sin peso', 'sentadilla al aire'],
  'reverse-lunge': ['zancadas atras', 'reverse lunge', 'zancada inversa'],
  'leg-curl': ['curl femoral tumbado', 'curl femoral sentado', 'leg curl', 'curl de isquios', 'femoral'],
  'romanian-deadlift': ['peso muerto rumano', 'rdl', 'romanian deadlift', 'peso muerto piernas rigidas', 'stiff leg deadlift'],
  'good-morning': ['buenos dias', 'good morning', 'good mornings'],
  'nordic-curl': ['nordico', 'nordic curl', 'nordic hamstring curl'],
  'single-leg-rdl': ['peso muerto unilateral', 'single leg deadlift', 'single leg rdl'],
  'hip-thrust': ['empuje de cadera', 'hip thrusts', 'elevacion de cadera con barra'],
  'glute-bridge': ['puente de gluteos', 'glute bridge', 'puente'],
  'cable-kickback': ['patada de gluteo', 'kickback', 'patada trasera polea'],
  'step-up': ['step up', 'step ups', 'subida al cajon', 'subidas al banco'],
  'standing-calf-raise': ['gemelos de pie', 'calf raise', 'elevacion de talones', 'gemelos', 'pantorrillas'],
  'seated-calf-raise': ['gemelo sentado', 'seated calf raise', 'soleo'],
  'hip-adduction': ['aductores', 'adductor', 'maquina de aductores', 'aduccion'],
  'hip-abduction': ['abductores', 'abductor', 'maquina de abductores', 'abduccion'],
  'copenhagen-plank': ['copenhague', 'copenhagen plank'],
  'kettlebell-swing': ['swing', 'kettlebell swing', 'swings con pesa rusa'],
  burpee: ['burpee', 'burpees'],
  thruster: ['thrusters'],
  'clean-press': ['clean and press', 'cargada'],
  treadmill: ['cinta de correr', 'treadmill', 'cinta caminar'],
  bike: ['bici estatica', 'bicicleta estatica', 'spinning', 'bike', 'cycling'],
  elliptical: ['eliptica', 'elliptical'],
  rowing: ['remo ergometro', 'rowing machine', 'remoergometro'],
  walk: ['caminar', 'andar', 'walking', 'paseo'],
  run: ['correr', 'running', 'carrera continua', 'trote'],
  'stair-climber': ['escaladora', 'escaleras', 'stair climber', 'stairmaster'],
  'jump-rope': ['saltar a la comba', 'jump rope', 'cuerda', 'saltar la cuerda'],
  swim: ['nadar', 'swimming', 'natacion'],
  stretching: ['estirar', 'estiramientos', 'stretching'],
  'yoga-flow': ['yoga'],
  'foam-roll': ['foam roller', 'rodillo'],
};

export const normalizeName = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(de|del|la|las|el|los|en|con|a|al|un|una|the|with|on)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Light plural folding so "sentadillas" and "sentadilla" meet. */
const stem = (w: string) => (w.length > 4 && w.endsWith('es') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
const tokens = (t: string) => normalizeName(t).split(' ').filter(Boolean).map(stem);

interface Entry {
  id: string;
  name: string;
  names: string[];
}

function buildIndex(extra: readonly Pick<Exercise, 'id' | 'name'>[] = []): Entry[] {
  const base: Entry[] = EXERCISE_CATALOG.map((e) => ({ id: e.id, name: e.name, names: [e.name, ...(ALIASES[e.id] ?? [])] }));
  return [...base, ...extra.map((e) => ({ id: e.id, name: e.name, names: [e.name] }))];
}

const CATALOG_INDEX = buildIndex();

function similarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  if (ta.join(' ') === tb.join(' ')) return 1;
  const setB = new Set(tb);
  const common = ta.filter((t) => setB.has(t)).length;
  // Dice coefficient on words, with a nudge when one contains the other entirely.
  const dice = (2 * common) / (ta.length + tb.length);
  const contains = common === Math.min(ta.length, tb.length) ? 0.12 : 0;
  return Math.min(0.99, dice + contains);
}

export interface Match {
  id: string;
  name: string;
  score: number;
}

/** Best library match for a written exercise name, or null when nothing is close enough. */
export function matchExercise(text: string, opts: { minScore?: number; extra?: readonly Pick<Exercise, 'id' | 'name'>[] } = {}): Match | null {
  const index = opts.extra?.length ? buildIndex(opts.extra) : CATALOG_INDEX;
  let best: Match | null = null;
  for (const entry of index) {
    for (const n of entry.names) {
      const score = similarity(text, n);
      if (!best || score > best.score) best = { id: entry.id, name: entry.name, score };
    }
  }
  return best && best.score >= (opts.minScore ?? 0.6) ? best : null;
}

const WEEKDAYS: [RegExp, number][] = [
  [/^lunes\b|^monday\b|^lun\b|^mon\b/, 0],
  [/^martes\b|^tuesday\b|^mar\b|^tue\b/, 1],
  [/^miercoles\b|^wednesday\b|^mie\b|^wed\b/, 2],
  [/^jueves\b|^thursday\b|^jue\b|^thu\b/, 3],
  [/^viernes\b|^friday\b|^vie\b|^fri\b/, 4],
  [/^sabado\b|^saturday\b|^sab\b|^sat\b/, 5],
  [/^domingo\b|^sunday\b|^dom\b|^sun\b/, 6],
];

export interface ParsedLine {
  name: string;
  sets?: number;
  reps?: number;
  repsMax?: number;
  kg?: number;
  durationSec?: number;
  restSec?: number;
}

const toNum = (v: string) => Number(v.replace(',', '.'));

/**
 * One exercise line: "Press banca 4x8 60kg", "Sentadilla - 3 series de 10",
 * "Dominadas 3x6-8", "Plancha 3 x 45 s", "Remo con barra: 4 × 10 @ 50 kg, descanso 90 s".
 */
export function parseExerciseLine(line: string): ParsedLine | null {
  let t = line
    .replace(/^[\s>*\-•·–—\d]+[.)]\s+/, (m) => (/\d/.test(m) ? '' : m))
    .replace(/^[\s>*\-•·–—]+/, '')
    .trim();
  if (!t) return null;
  const out: ParsedLine = { name: '' };
  const rest = t.match(/(?:descanso|rest|desc\.?)\s*:?\s*(\d+(?:[.,]\d+)?)\s*(min|m|'|s|seg|segundos|")?/i);
  if (rest) {
    const n = toNum(rest[1]!);
    out.restSec = Math.round(/^(min|m|')$/i.test(rest[2] ?? '') ? n * 60 : n);
    t = t.replace(rest[0], ' ');
  }
  const kg = t.match(/(\d+(?:[.,]\d+)?)\s*(kg|kgs|kilos?|lb|lbs)\b/i);
  if (kg) {
    const n = toNum(kg[1]!);
    out.kg = /lb/i.test(kg[2]!) ? Math.round(n * 0.4536 * 2) / 2 : n;
    t = t.replace(kg[0], ' ');
  }
  // 4x8, 4 x 8-10, 4×45s, 3x30"
  const nx = t.match(/(\d{1,2})\s*[x×*]\s*(\d{1,3})(?:\s*[-–a]\s*(\d{1,3}))?\s*(s|seg|segundos|"|min|m|')?(?![a-z])/i);
  const series = t.match(/(\d{1,2})\s*(?:series|sets|rondas)\s*(?:de|x|×|of)?\s*(\d{1,3})(?:\s*[-–a]\s*(\d{1,3}))?\s*(repeticiones|reps?|rep|s|seg|segundos|min|")?/i);
  const m = nx ?? series;
  if (m) {
    out.sets = Number(m[1]);
    const unit = (m[4] ?? '').toLowerCase();
    const a = Number(m[2]);
    const b = m[3] ? Number(m[3]) : undefined;
    if (/^(s|seg|segundos|")$/.test(unit)) out.durationSec = a;
    else if (/^(min|m|')$/.test(unit)) out.durationSec = a * 60;
    else {
      out.reps = a;
      if (b && b > a) out.repsMax = b;
    }
    t = t.replace(m[0], ' ');
  } else {
    const time = t.match(/(\d+)\s*(min|minutos|')\b/i);
    if (time) {
      out.durationSec = Number(time[1]) * 60;
      out.sets = 1;
      t = t.replace(time[0], ' ');
    }
  }
  out.name = t
    .replace(/[@:|;,–—-]+/g, ' ')
    .replace(/\b(series|serie|reps?|repeticiones|al fallo|rpe\s*\d+(?:[.,]\d)?|rir\s*\d+)\b/gi, ' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!out.name || !/[a-záéíóúñ]/i.test(out.name)) return null;
  if (out.sets === undefined && out.reps === undefined && out.durationSec === undefined && out.kg === undefined) {
    // A bare name is still an exercise when it matches the library well.
    return matchExercise(out.name, { minScore: 0.8 }) ? out : null;
  }
  return out;
}

function headerOf(line: string): { title: string; weekday?: number } | null {
  const raw = line.replace(/^[#*\s>-]+|[*:\s]+$/g, '').trim();
  if (!raw || raw.length > 60) return null;
  const n = normalizeName(raw);
  for (const [re, idx] of WEEKDAYS) {
    if (re.test(n)) {
      const title = raw.replace(/^[^\s:–—-]+\s*[:–—-]?\s*/, '').trim();
      return { title: title.length >= 3 ? title : raw, weekday: idx };
    }
  }
  if (/^(dia|day|rutina|routine|sesion|session|entreno|workout|semana)\b/.test(n)) {
    const title = raw.replace(/^(d[ií]a|day|rutina|routine|sesi[oó]n|session|entreno|workout)\s*\d*\s*[:–—.-]?\s*/i, '').trim();
    return { title: title.length >= 3 ? title : raw };
  }
  if (/[a-z]/i.test(raw) && !/\d\s*[x×]/.test(raw) && /:$/.test(line.trim())) return { title: raw };
  return null;
}

/** Rough muscle group for an unknown exercise, from words in its name. */
function guessMuscle(name: string): MuscleGroup {
  const n = normalizeName(name);
  const rules: [RegExp, MuscleGroup][] = [
    [/pecho|chest|pec|press banca|bench/, 'chest'],
    [/espalda|dorsal|remo|row|jalon|pull|lat/, 'back'],
    [/hombro|shoulder|deltoid|militar|lateral/, 'shoulders'],
    [/bicep|curl/, 'biceps'],
    [/tricep|frances|extension de codo/, 'triceps'],
    [/abdominal|core|plancha|abs|crunch/, 'core'],
    [/cuadricep|sentadilla|squat|prensa|zancada|lunge/, 'quads'],
    [/femoral|isquio|hamstring/, 'hamstrings'],
    [/gluteo|glute|cadera|hip/, 'glutes'],
    [/gemelo|calf|pantorrilla/, 'calves'],
    [/correr|cinta|bici|cardio|run|elipt|remo ergometro|hiit/, 'cardio'],
    [/estiramiento|movilidad|stretch|yoga/, 'mobility'],
  ];
  return rules.find(([re]) => re.test(n))?.[1] ?? 'full_body';
}

export interface TextImportResult {
  proposal: PlanProposal | null;
  /** Lines that looked like exercises but were matched with low confidence or not at all. */
  review: { line: string; matched?: string }[];
  ignored: number;
}

/**
 * Reads pasted text (or a CSV) into a proposal. Day headers start routines;
 * weekday names put them on that day; otherwise routines fill the week in order.
 */
export function parsePlanText(input: string, opts: { library?: readonly Pick<Exercise, 'id' | 'name'>[] } = {}): TextImportResult {
  const text = input.replace(/\r\n?/g, '\n').slice(0, 20_000);
  const lines = isCsv(text) ? csvToLines(text) : text.split('\n');
  const routines: { name: string; weekday?: number; exercises: ProposalExercise[] }[] = [];
  const newExercises: ProposalNewExercise[] = [];
  const review: TextImportResult['review'] = [];
  let ignored = 0;
  let current: (typeof routines)[number] | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const header = headerOf(line);
    const ex = header ? null : parseExerciseLine(line);
    if (header && !ex) {
      current = { name: header.title, weekday: header.weekday, exercises: [] };
      routines.push(current);
      continue;
    }
    if (!ex) {
      ignored++;
      continue;
    }
    if (!current) {
      current = { name: '', exercises: [] };
      routines.push(current);
    }
    const match = matchExercise(ex.name, { extra: opts.library, minScore: 0.55 });
    let exerciseId: string;
    if (match && match.score >= 0.55) {
      exerciseId = match.id;
      if (match.score < 0.8) review.push({ line, matched: match.name });
    } else {
      const key = `x${newExercises.length + 1}`;
      const measure: ExerciseMeasure = ex.durationSec ? 'time' : ex.kg ? 'weight_reps' : 'reps';
      newExercises.push({ key, name: capitalize(ex.name).slice(0, 60), muscle: guessMuscle(ex.name), measure });
      exerciseId = `${NEW_PREFIX}${key}`;
      review.push({ line });
    }
    current.exercises.push({
      exerciseId,
      sets: Math.min(10, Math.max(1, ex.sets ?? 3)),
      reps: ex.reps,
      repsMin: ex.repsMax ? ex.reps : undefined,
      repsMax: ex.repsMax,
      durationSec: ex.durationSec,
      kg: ex.kg,
      restSec: ex.restSec ?? 90,
      progression: ex.repsMax ? 'double' : undefined,
    });
  }

  const filled = routines.filter((r) => r.exercises.length > 0);
  if (!filled.length) return { proposal: null, review, ignored };
  const proposalRoutines: ProposalRoutine[] = filled.slice(0, 7).map((r, i) => ({
    key: `r${i + 1}`,
    name: (r.name || `Rutina ${String.fromCharCode(65 + i)}`).slice(0, 60),
    muscleGroups: [],
    exercises: r.exercises.slice(0, 14),
  }));
  const week: (string | null)[] = Array.from({ length: 7 }, () => null);
  const dated = filled.slice(0, 7).every((r) => r.weekday !== undefined);
  if (dated) filled.slice(0, 7).forEach((r, i) => (week[r.weekday!] = proposalRoutines[i]!.key));
  else spreadInWeek(proposalRoutines.length).forEach((d, i) => (week[d] = proposalRoutines[i]!.key));
  return {
    proposal: {
      source: 'import',
      name: 'Plan importado',
      summary: `${proposalRoutines.length === 1 ? 'Una rutina leída' : `${proposalRoutines.length} rutinas leídas`} de tu texto.${review.length ? ' Revisa los ejercicios marcados antes de guardarlo.' : ''}`,
      basedOn: 'el plan que has pegado',
      week,
      routines: proposalRoutines,
      newExercises,
      createdAt: Date.now(),
    },
    review,
    ignored,
  };
}

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function spreadInWeek(n: number): number[] {
  const spreads: Record<number, number[]> = {
    1: [2],
    2: [1, 4],
    3: [0, 2, 4],
    4: [0, 1, 3, 4],
    5: [0, 1, 2, 4, 5],
    6: [0, 1, 2, 3, 4, 5],
    7: [0, 1, 2, 3, 4, 5, 6],
  };
  return spreads[Math.min(7, Math.max(1, n))]!;
}

// ── CSV (spreadsheets) ───────────────────────────────────────────────────

function isCsv(text: string): boolean {
  const first = text.split('\n').find((l) => l.trim());
  if (!first) return false;
  const n = normalizeName(first);
  return /[;,\t]/.test(first) && /(ejercicio|exercise)/.test(n) && /(serie|set|rep|dia|day|rutina|routine)/.test(n);
}

function splitCsv(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === sep && !quoted) {
      out.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

/** Turns a spreadsheet with a header row into the line format the text reader understands. */
function csvToLines(text: string): string[] {
  const rows = text.split('\n').filter((l) => l.trim());
  const header = rows[0]!;
  const sep = (header.match(/\t/g)?.length ?? 0) > 0 ? '\t' : (header.match(/;/g)?.length ?? 0) >= (header.match(/,/g)?.length ?? 0) ? ';' : ',';
  const cols = splitCsv(header, sep).map(normalizeName);
  const find = (...names: string[]) => cols.findIndex((c) => names.some((n) => c.includes(n)));
  const iDay = find('dia', 'day', 'rutina', 'routine', 'sesion', 'session', 'workout');
  const iEx = find('ejercicio', 'exercise');
  const iSets = find('serie', 'set');
  const iReps = find('rep');
  const iKg = find('peso', 'kg', 'weight', 'carga');
  const iRest = find('descanso', 'rest');
  const iTime = find('tiempo', 'duracion', 'time', 'seconds', 'segundos');
  const out: string[] = [];
  let lastDay = '';
  for (const row of rows.slice(1)) {
    const c = splitCsv(row, sep);
    const day = iDay >= 0 ? (c[iDay] ?? '') : '';
    if (day && day !== lastDay) {
      out.push(`${day}:`);
      lastDay = day;
    }
    const name = iEx >= 0 ? c[iEx] : '';
    if (!name) continue;
    const sets = iSets >= 0 ? c[iSets] : '';
    const reps = iReps >= 0 ? c[iReps] : '';
    const time = iTime >= 0 ? c[iTime] : '';
    const kg = iKg >= 0 ? c[iKg] : '';
    const rest = iRest >= 0 ? c[iRest] : '';
    let line = name;
    if (time && Number(time.replace(',', '.')) > 0) line += ` ${sets || 1}x${time}s`;
    else if (sets || reps) line += ` ${sets || 3}x${reps || 10}`;
    if (kg && Number(kg.replace(',', '.')) > 0) line += ` ${kg}kg`;
    if (rest && Number(rest.replace(',', '.')) > 0) line += ` descanso ${rest}s`;
    out.push(line);
  }
  return out;
}

export const MATCHABLE_IDS = Object.keys(ALIASES);
